package runtime

import (
	"context"
	"strings"
	"sync"
	"time"

	cometsdk "github.com/Cometline/cometline/comet-sdk"
	"github.com/Cometline/cometline/cometmind/internal/jobs"
	"github.com/Cometline/cometline/cometmind/internal/logging"
	"github.com/Cometline/cometline/cometmind/internal/memory"
	"github.com/Cometline/cometline/cometmind/internal/session"
	"github.com/Cometline/cometline/cometmind/internal/skills"
	"github.com/Cometline/cometline/cometmind/internal/usage"
	"go.uber.org/zap"
)

const skillSynthesisTimeout = 90 * time.Second

type skillSynthesisNotifier struct {
	provider cometsdk.Provider
	model    string
	memory   *memory.Service
	usage    usage.Recorder
	sessions *session.Service
	workers  *supervisor
	sem      chan struct{}
	once     sync.Once
}

func (n *skillSynthesisNotifier) init() {
	n.once.Do(func() {
		if n.sem == nil {
			n.sem = make(chan struct{}, 1)
		}
	})
}

func (n *skillSynthesisNotifier) OnJobEvent(ctx context.Context, job jobs.Job, action, detail string) {
	if n == nil || action != jobs.EventCompleted || n.provider == nil || strings.TrimSpace(n.model) == "" {
		return
	}
	n.init()
	select {
	case n.sem <- struct{}{}:
	default:
		logging.L().Info("skills.synthesis.skipped", zap.String("job_id", job.ID), zap.String("reason", "busy"))
		return
	}
	// Skill synthesis should survive the completion request/turn ending.
	// Keep request-scoped values via WithoutCancel, but decouple from the
	// caller's cancellation and give the background LLM task its own bound.
	started := n.workers.Go(context.WithoutCancel(ctx), func(synthCtx context.Context) {
		defer func() { <-n.sem }()
		synthCtx, cancel := context.WithTimeout(synthCtx, skillSynthesisTimeout)
		defer cancel()
		var outcomes []memory.ScoredMemory
		if n.memory != nil {
			var err error
			outcomes, err = n.memory.RecentTaskOutcomes(memory.WithPersona(synthCtx, job.PersonaID), 0)
			if err != nil {
				logging.L().Warn("skills.synthesis.outcomes_failed", zap.String("job_id", job.ID), zap.Error(err))
			}
		}
		input := skills.SynthesisJob{
			ID:               job.ID,
			Description:      job.Description,
			DefinitionOfDone: job.DefinitionOfDone,
			Progress:         job.Progress,
			WorkspacePath:    job.WorkspacePath,
		}
		workspaceID := ""
		if n.sessions != nil && strings.TrimSpace(input.WorkspacePath) != "" {
			if ws, lookupErr := n.sessions.LookupWorkspaceByPath(synthCtx, input.WorkspacePath); lookupErr == nil {
				workspaceID = ws.ID
			}
		}
		if err := skills.ProposeSkillFromJobRecorded(synthCtx, n.provider, n.model, input, outcomes, n.usage, workspaceID); err != nil {
			logging.L().Warn("skills.synthesis.failed", zap.String("job_id", job.ID), zap.Error(err))
		}
	})
	if !started {
		<-n.sem
	}
}
