// Package turnreview decides when a finished user turn warrants a background
// skill or wiki review and runs at most one such review at a time.
package turnreview

import (
	"context"
	"fmt"
	"strings"
	"sync"
	"time"

	"github.com/Cometline/cometline/cometmind/internal/config"
	"github.com/Cometline/cometline/cometmind/internal/event"
	"github.com/Cometline/cometline/cometmind/internal/hiddenchild"
	"github.com/Cometline/cometline/cometmind/internal/logging"
	"github.com/Cometline/cometline/cometmind/internal/session"
	"github.com/Cometline/cometline/cometmind/internal/skills"
	"github.com/Cometline/cometline/cometmind/internal/tools"
	"go.uber.org/zap"
)

const (
	// threshold is both the tool-calling steps that start a skill review and
	// the user turns that start a wiki review.
	threshold = 10
	maxSteps  = 30
	childKind = "skill_review"
)

// Supervisor runs fn in the background and cancels its context on shutdown.
type Supervisor interface {
	Go(parent context.Context, fn func(context.Context)) bool
}

// Publisher receives the result events of a finished review.
type Publisher interface {
	Publish(event.Event)
}

// Deps are the collaborators of a Service. Events and SkillUsed are optional.
type Deps struct {
	// Config is read on every turn so reloaded settings apply.
	Config     *config.Config
	Sessions   *session.Service
	Children   *hiddenchild.Host
	Supervisor Supervisor
	Events     Publisher
	// SkillUsed records a successful load_skill inside a review.
	SkillUsed func(name string)
}

// Service counts finished turns per session and runs reviews. Build one per
// process: its queue is what keeps reviews from overlapping.
type Service struct {
	cfg        *config.Config
	sessions   *session.Service
	children   *hiddenchild.Host
	supervisor Supervisor
	events     Publisher
	skillUsed  func(string)
	now        func() time.Time

	// mu guards the single-flight queue. A later eligible turn replaces the
	// one pending job. A replaced job keeps its counters, so that session is
	// eligible again on its next turn.
	mu      sync.Mutex
	running bool
	pending *job
}

type job struct {
	parent       session.Session
	workspace    string
	transcript   string
	catalog      skills.Registry
	reviewSkills bool
	reviewWiki   bool
}

// New returns a Service. It starts no goroutines until a turn finishes.
func New(d Deps) *Service {
	return &Service{
		cfg:        d.Config,
		sessions:   d.Sessions,
		children:   d.Children,
		supervisor: d.Supervisor,
		events:     d.Events,
		skillUsed:  d.SkillUsed,
		now:        time.Now,
	}
}

// TurnFinished records a successfully finished turn and returns immediately.
func (s *Service) TurnFinished(sessionID string) {
	if s == nil || strings.TrimSpace(sessionID) == "" {
		return
	}
	s.supervisor.Go(context.Background(), func(ctx context.Context) {
		if j, ok := s.count(ctx, sessionID); ok {
			s.enqueue(ctx, j)
		}
	})
}

// count advances the session's counters and builds a job when one is due.
func (s *Service) count(ctx context.Context, sessionID string) (job, bool) {
	log := zap.String("session", sessionID)
	sess, err := s.sessions.GetSession(ctx, sessionID)
	if err != nil {
		logging.L().Warn("review.session_failed", log, zap.Error(err))
		return job{}, false
	}
	if sess.ParentSessionID != "" || sess.Origin != "user" {
		return job{}, false
	}
	rows, err := s.sessions.ListMessageRows(ctx, sessionID)
	if err != nil {
		logging.L().Warn("review.messages_failed", log, zap.Error(err))
		return job{}, false
	}
	calls, err := s.sessions.ListToolCallsForSession(ctx, sessionID)
	if err != nil {
		logging.L().Warn("review.tools_failed", log, zap.Error(err))
		return job{}, false
	}
	turnRows := rowsSinceLastUser(rows)
	turns, err := s.sessions.AddSkillReviewMutatingCount(ctx, sessionID, 1)
	if err != nil {
		logging.L().Warn("review.count_failed", log, zap.Error(err))
		turns = sess.SkillReviewMutatingCount + 1
	}
	added := int64(toolCallingIterations(callsInRows(calls, turnRows), turnRows))
	iterations, err := s.sessions.AddSkillReviewToolIterations(ctx, sessionID, added)
	if err != nil {
		logging.L().Warn("review.iterations_failed", log, zap.Error(err))
		iterations = sess.SkillReviewToolIterations + added
	}

	_, _, hasModel := s.model()
	reviewSkills := due(iterations, hasModel, "skills.review.skipped_no_model", sessionID)
	reviewWiki := due(turns, hasModel, "wiki.review.skipped_no_model", sessionID)
	if !reviewSkills && !reviewWiki {
		return job{}, false
	}
	workspace, err := s.sessions.WorkspacePath(ctx, sess.WorkspaceID)
	if err != nil {
		logging.L().Warn("review.workspace_failed", log, zap.Error(err))
		return job{}, false
	}
	var transcript string
	if reviewSkills {
		transcript = formatTranscriptSince(rows, calls, sess.SkillReviewCountResetAt)
	} else {
		transcript = formatTurnTranscript(rows, calls)
	}
	return job{
		parent:       sess,
		workspace:    workspace,
		transcript:   transcript,
		catalog:      skills.Discover(workspace, s.cfg.SkillSettings()),
		reviewSkills: reviewSkills,
		reviewWiki:   reviewWiki,
	}, true
}

func due(count int64, hasModel bool, skipLog, sessionID string) bool {
	if count < threshold {
		return false
	}
	if !hasModel {
		logging.L().Warn(skipLog, zap.String("session", sessionID))
		return false
	}
	return true
}

// model resolves the review model. An explicit extraction pin wins;
// otherwise the Default model pair is used, matching memory extraction.
func (s *Service) model() (providerID, modelID string, ok bool) {
	providerID, modelID = s.cfg.ExtractionLLM()
	return providerID, modelID, providerID != "" && modelID != ""
}

func (s *Service) enqueue(ctx context.Context, j job) {
	s.mu.Lock()
	if s.running {
		s.pending = &j
		s.mu.Unlock()
		return
	}
	s.running = true
	s.mu.Unlock()

	for {
		if ctx.Err() == nil {
			s.review(ctx, j)
		}
		s.mu.Lock()
		next := s.pending
		s.pending = nil
		if next == nil {
			s.running = false
			s.mu.Unlock()
			return
		}
		s.mu.Unlock()
		j = *next
	}
}

func (s *Service) review(ctx context.Context, j job) {
	providerID, modelID, ok := s.model()
	if !ok {
		return
	}
	log := zap.String("session", j.parent.ID)
	result, err := s.children.Run(ctx, hiddenchild.Spec{
		Parent:       j.parent,
		Purpose:      "turn review",
		Kind:         childKind,
		ProviderID:   providerID,
		ModelID:      modelID,
		Prompt:       userPrompt(j.transcript, j.catalog),
		SystemPrompt: systemPrompt(j.reviewSkills, j.reviewWiki),
		Registry:     tools.NewTurnReviewRegistry(j.workspace, &j.catalog, s.skillUsed),
		MaxSteps:     maxSteps,
		BeforeRun:    func(ctx context.Context) error { return s.resetCounters(ctx, j) },
	})
	if err != nil {
		logging.L().Warn("review.child_failed", log, zap.Error(err))
		return
	}
	if result.RunErr != nil {
		logging.L().Warn("review.child_run_failed", log, zap.String("child", result.ID), zap.Error(result.RunErr))
	}
	if s.events == nil {
		return
	}
	if j.reviewSkills {
		if written := skillWrites(result.Calls); len(written) > 0 {
			s.events.Publish(event.SkillReviewUpdated(j.parent.ID, written))
		}
	}
	if j.reviewWiki {
		if paths := wikiPaths(result.Calls); len(paths) > 0 {
			s.events.Publish(event.WikiReviewUpdated(j.parent.ID, paths))
		}
	}
}

func (s *Service) resetCounters(ctx context.Context, j job) error {
	if j.reviewSkills {
		if err := s.sessions.ResetSkillReviewAfterStart(ctx, j.parent.ID, s.now().UnixMilli()); err != nil {
			return fmt.Errorf("reset skill review counter: %w", err)
		}
	}
	if j.reviewWiki {
		if err := s.sessions.ResetWikiReviewAfterStart(ctx, j.parent.ID); err != nil {
			logging.L().Warn("wiki.review.reset_failed", zap.String("session", j.parent.ID), zap.Error(err))
		}
	}
	return nil
}
