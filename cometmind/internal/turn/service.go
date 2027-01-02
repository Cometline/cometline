// Package turn runs agent turns for the in-process hosts of one runtime.
//
// A Service owns the whole lifecycle of a turn: it claims the session lease,
// builds the runner, persists the input and first-turn title, keeps the job
// heartbeat alive, publishes run events, records failures in the transcript,
// and releases the lease before the final done event. It also owns the
// per-session queue of input that arrived while a turn was running, and
// starts follow-up turns until that queue is empty.
package turn

import (
	"context"
	"errors"
	"fmt"
	"sync"
	"time"

	"github.com/Cometline/cometline/cometmind/internal/agent"
	"github.com/Cometline/cometline/cometmind/internal/config"
	"github.com/Cometline/cometline/cometmind/internal/event"
	"github.com/Cometline/cometline/cometmind/internal/jobs"
	"github.com/Cometline/cometline/cometmind/internal/runstate"
	"github.com/Cometline/cometline/cometmind/internal/session"
)

var (
	// ErrCompacting means a manual context compaction holds the session.
	ErrCompacting = errors.New("session is compacting context")
	// ErrIdle means input could not be queued because no turn is running.
	ErrIdle = errors.New("session is not running")
	// ErrDuplicate means the same message is already queued.
	ErrDuplicate = errors.New("message is already queued")
	// ErrBusy means another run holds the session.
	ErrBusy = runstate.ErrAlreadyRunning
)

// Stage names the step at which a turn failed to start.
type Stage string

const (
	StageLease   Stage = "lease"
	StagePrepare Stage = "prepare"
	StageRunner  Stage = "runner"
	StageAppend  Stage = "append"
)

// StartError reports that a turn never started. Its message is the cause's.
type StartError struct {
	Stage Stage
	Err   error
}

func (e *StartError) Error() string { return e.Err.Error() }
func (e *StartError) Unwrap() error { return e.Err }

// StageOf returns the stage of a start failure, or "" for any other error.
func StageOf(err error) Stage {
	var startErr *StartError
	if errors.As(err, &startErr) {
		return startErr.Stage
	}
	return ""
}

func startError(stage Stage, err error) error { return &StartError{Stage: stage, Err: err} }

// Kind selects the policy a turn runs under.
type Kind int

const (
	// Chat is a turn the user sent. Its first-turn title is refined by a model.
	Chat Kind = iota
	// Delegated is a turn started on the user's behalf, such as a handoff or a
	// queued follow-up. Its progress is mirrored on the runtime event stream.
	Delegated
	// Autonomy is an unattended job run in a throwaway session. It sets no
	// title and leaves the outcome of the job to the host.
	Autonomy
	// Inbox is an unattended run in a hidden session. It publishes no events.
	Inbox
)

func (k Kind) interactive() bool { return k == Chat || k == Delegated }

// RunnerSpec describes the runner a turn needs.
type RunnerSpec struct {
	Session       session.Session
	WorkspacePath string
	Mode          session.AgentMode
	MaxSteps      int
	Kind          Kind
}

// RunnerFactory builds the runner for one turn.
type RunnerFactory func(RunnerSpec) (agent.TurnExecutor, error)

// Deps are the collaborators of a Service.
type Deps struct {
	Sessions  *session.Service
	Leases    *runstate.Service
	NewRunner RunnerFactory
	// Jobs enables the job heartbeat. Optional.
	Jobs *jobs.Service
	// Events receives run lifecycle and queue events. Optional.
	Events *event.Hub
	// Config selects the model that refines titles. Nil keeps plain titles.
	Config *config.Config
	// Supervisor tracks follow-up turns so shutdown can wait for them. It
	// returns false once stopped. Optional.
	Supervisor Supervisor
}

// Supervisor runs fn in the background and cancels its context on shutdown.
type Supervisor interface {
	Go(parent context.Context, fn func(context.Context)) bool
}

// Service runs at most one turn per session.
type Service struct {
	base      context.Context
	sessions  *session.Service
	leases    *runstate.Service
	newRunner RunnerFactory
	jobs      *jobs.Service
	events    *event.Hub
	stream    *event.SessionHub
	titler    func(ctx context.Context, message string) (string, error)
	spawn     func(parent context.Context, fn func(context.Context)) bool

	// mu makes admission, queueing and release one decision per process.
	mu       sync.Mutex
	active   map[string]*hold
	queues   map[string][]queued
	draining map[string]bool
}

// hold is a lease owned by this process.
type hold struct {
	lease      *runstate.Lease
	released   chan struct{}
	compacting bool
	// opening is the nudge of the notice that started this follow-up turn.
	// Its marker is already persisted; the runner takes it first.
	opening string
}

// New returns a Service. Follow-up turns and compactions live until ctx ends.
func New(ctx context.Context, deps Deps) *Service {
	if ctx == nil {
		ctx = context.Background()
	}
	s := &Service{
		base:      ctx,
		sessions:  deps.Sessions,
		leases:    deps.Leases,
		newRunner: deps.NewRunner,
		jobs:      deps.Jobs,
		events:    deps.Events,
		stream:    event.NewSessionHub(),
		active:    make(map[string]*hold),
		queues:    make(map[string][]queued),
		draining:  make(map[string]bool),
		spawn: func(parent context.Context, fn func(context.Context)) bool {
			go fn(parent)
			return true
		},
	}
	if deps.Supervisor != nil {
		s.spawn = deps.Supervisor.Go
	}
	if deps.Config != nil {
		s.titler = modelTitler(deps.Config)
	}
	return s
}

// Context returns the context that bounds work outliving a single request.
func (s *Service) Context() context.Context { return s.base }

// Running reports whether any process holds the session.
func (s *Service) Running(sessionID string) bool {
	running, err := s.leases.Running(context.Background(), sessionID)
	return err == nil && running
}

// Compacting reports whether a manual context compaction holds the session.
func (s *Service) Compacting(sessionID string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.compactingLocked(sessionID)
}

func (s *Service) compactingLocked(sessionID string) bool {
	h := s.active[sessionID]
	return h != nil && h.compacting
}

// Cancel asks the session's run to stop and reports whether one was found.
func (s *Service) Cancel(sessionID string) bool {
	requested, _ := s.leases.RequestAbort(context.Background(), sessionID)
	s.mu.Lock()
	h := s.active[sessionID]
	s.mu.Unlock()
	if h != nil {
		h.lease.Cancel()
	}
	return requested || h != nil
}

// StartCompaction claims the session for a manual context compaction. It
// blocks turns and publishes no run events.
func (s *Service) StartCompaction(sessionID string) (context.Context, func(), error) {
	s.mu.Lock()
	h, err := s.acquireLocked(s.base, sessionID)
	if err != nil {
		s.mu.Unlock()
		return nil, nil, err
	}
	h.compacting = true
	s.mu.Unlock()
	var once sync.Once
	return h.lease.Context(), func() {
		once.Do(func() {
			s.release(sessionID, h)
			s.drain(sessionID)
		})
	}, nil
}

func (s *Service) acquireLocked(ctx context.Context, sessionID string) (*hold, error) {
	if s.active[sessionID] != nil {
		return nil, fmt.Errorf("%w: %s", ErrBusy, sessionID)
	}
	lease, err := s.leases.Acquire(ctx, sessionID, runstate.OwnerHTTP)
	if err != nil {
		return nil, err
	}
	h := &hold{lease: lease, released: make(chan struct{})}
	s.active[sessionID] = h
	return h, nil
}

func (s *Service) acquire(ctx context.Context, sessionID string) (*hold, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.acquireLocked(ctx, sessionID)
}

// release frees the lease and reports whether its row was still there.
func (s *Service) release(sessionID string, h *hold) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.active[sessionID] == h {
		delete(s.active, sessionID)
	}
	defer close(h.released)
	return h.lease.Finish()
}

// remotePollInterval paces checks on a run held by another process, which
// may end without telling this one.
const remotePollInterval = 20 * time.Millisecond

// WaitIdle blocks until no run holds the session or ctx ends.
func (s *Service) WaitIdle(ctx context.Context, sessionID string) error {
	for {
		if err := ctx.Err(); err != nil {
			return err
		}
		s.mu.Lock()
		h := s.active[sessionID]
		s.mu.Unlock()
		var released <-chan struct{}
		var poll <-chan time.Time
		switch {
		case h != nil:
			released = h.released
		case s.Running(sessionID):
			poll = time.After(remotePollInterval)
		default:
			return ctx.Err()
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-released:
		case <-poll:
		}
	}
}
