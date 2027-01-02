package turn

import (
	"context"
	"errors"
	"strings"
	"sync"

	"github.com/Cometline/cometline/cometmind/internal/agent"
	"github.com/Cometline/cometline/cometmind/internal/event"
	"github.com/Cometline/cometline/cometmind/internal/jobs"
	"github.com/Cometline/cometline/cometmind/internal/session"
)

// Message is one user message for a turn.
type Message struct {
	// Text is the message as written. It labels the message while queued.
	Text string
	// DisplayText replaces Text in the transcript when set.
	DisplayText string
	// Blocks is the content the model reads. Empty means Text alone.
	Blocks   []session.ContentBlock
	Contexts []session.MessageContextRef
	// Mode selects the agent mode. Empty uses the session's mode. A queued
	// message saves its mode on the session when it is taken.
	Mode session.AgentMode
	// Title overrides the text a first-turn title is derived from.
	Title string
	// Carry adds values to the context of the turn that runs this message,
	// including a later follow-up turn when the message was queued.
	Carry func(context.Context) context.Context
	// OnTaken receives the persisted message ID when a queued message is
	// taken. A message with OnTaken has its own waiter and is never dropped
	// as a duplicate.
	OnTaken func(messageID string)
}

func (m Message) blocks() []session.ContentBlock {
	if len(m.Blocks) == 0 {
		return []session.ContentBlock{{Type: "text", Text: m.Text}}
	}
	return m.Blocks
}

// Request asks for one turn in a session.
type Request struct {
	Session session.Session
	// WorkspacePath is resolved from the session when empty.
	WorkspacePath   string
	Kind            Kind
	Message         Message
	MaxSteps        int
	ReasoningEffort string
	// Prepare runs once the lease is held and before anything is built or
	// written. The message it returns replaces Message. An error abandons
	// the turn.
	Prepare func(ctx context.Context) (Message, error)
	// Settle runs after the runner returns and before the lease is released.
	// The error it returns becomes the result of the turn.
	Settle func(ctx context.Context, out Outcome) error
}

// Outcome is what a finished runner left for its host.
type Outcome struct {
	// MessageID is the persisted user message that opened the turn.
	MessageID string
	// Streamed is the text the runner streamed.
	Streamed string
	Err      error
}

// Submission is the result of Submit: either an admitted Turn or the ID of
// the queued message.
type Submission struct {
	Turn     *Turn
	QueuedID string
}

// Turn is an admitted turn. The caller must call Run or Close.
type Turn struct {
	svc       *Service
	kind      Kind
	sessionID string
	messageID string
	hold      *hold
	ctx       context.Context
	runner    agent.TurnExecutor
	// buildErr is a runner failure that a delegated turn reports from Run.
	buildErr  error
	input     session.AgentTurn
	settle    func(context.Context, Outcome) error
	heartbeat func()
	announced bool
	once      sync.Once
}

// Submit starts a turn when the session is idle and queues the message when
// it is busy. Cancelling ctx cancels an admitted turn. Failures to start are
// ErrCompacting, ErrDuplicate or a *StartError. Delegated input waits out a
// compaction in the queue.
func (s *Service) Submit(ctx context.Context, req Request) (Submission, error) {
	id := req.Session.ID
	s.mu.Lock()
	if req.Kind != Delegated && s.compactingLocked(id) {
		s.mu.Unlock()
		return Submission{}, ErrCompacting
	}
	h, err := s.acquireLocked(ctx, id)
	if errors.Is(err, ErrBusy) {
		queuedID, qerr := s.enqueueLocked(id, req.Message)
		s.mu.Unlock()
		if qerr != nil {
			return Submission{}, qerr
		}
		s.drain(id)
		return Submission{QueuedID: queuedID}, nil
	}
	s.mu.Unlock()
	if err != nil {
		return Submission{}, startError(StageLease, err)
	}
	t, err := s.prepare(ctx, h, req)
	if err != nil {
		return Submission{}, err
	}
	return Submission{Turn: t}, nil
}

// Run executes a turn and blocks until it ends. It never queues: a busy
// session fails with a *StartError wrapping ErrBusy.
func (s *Service) Run(ctx context.Context, req Request) error {
	h, err := s.acquire(ctx, req.Session.ID)
	if err != nil {
		return startError(StageLease, err)
	}
	t, err := s.prepare(ctx, h, req)
	if err != nil {
		return err
	}
	return t.Run(nil)
}

func (s *Service) prepare(ctx context.Context, h *hold, req Request) (*Turn, error) {
	t := s.newTurn(h, req)
	admitted := false
	defer func() {
		if !admitted {
			t.Close()
		}
	}()
	if err := t.load(ctx, req); err != nil {
		return nil, err
	}
	if t.buildErr == nil {
		t.announce()
	}
	admitted = true
	return t, nil
}

// load builds the runner and persists the input. It writes under the caller's
// context, so an abort during preparation reaches the runner as a cancelled turn.
func (t *Turn) load(ctx context.Context, req Request) error {
	msg := req.Message
	if req.Prepare != nil {
		var err error
		if msg, err = req.Prepare(ctx); err != nil {
			return startError(StagePrepare, err)
		}
	}
	if req.Kind != Delegated {
		if err := t.build(ctx, req, msg.Mode); err != nil {
			return startError(StageRunner, err)
		}
	}
	t.carry(msg.Carry)
	t.heartbeat = jobs.StartHeartbeatDuringTurn(t.ctx, t.svc.jobs, t.sessionID)

	display := strings.TrimSpace(msg.DisplayText)
	saved, err := t.svc.sessions.AppendUserMessageContent(ctx, t.sessionID, msg.blocks(), display, msg.Contexts)
	if err != nil {
		return startError(StageAppend, err)
	}
	t.messageID = saved.ID
	t.svc.title(ctx, req.Session, req.Kind, msg, display)
	if req.Kind == Delegated {
		// A delegated turn is accepted before it runs, so a runner failure is
		// the outcome of the turn and the accepted input stays in the transcript.
		// No run starts, so the turn publishes no run events.
		t.buildErr = t.build(ctx, req, msg.Mode)
	}
	return nil
}

func (s *Service) newTurn(h *hold, req Request) *Turn {
	input := session.AgentTurnFromSession(req.Session)
	input.ReasoningEffort = strings.TrimSpace(req.ReasoningEffort)
	return &Turn{
		svc:       s,
		kind:      req.Kind,
		sessionID: req.Session.ID,
		hold:      h,
		ctx:       h.lease.Context(),
		input:     input,
		settle:    req.Settle,
		heartbeat: func() {},
	}
}

func (t *Turn) build(ctx context.Context, req Request, mode session.AgentMode) error {
	path := req.WorkspacePath
	var err error
	if path == "" {
		if path, err = t.svc.sessions.WorkspacePath(ctx, req.Session.WorkspaceID); err != nil {
			return err
		}
	}
	if mode == "" {
		if mode, err = session.ParseAgentMode(req.Session.AgentMode); err != nil {
			return err
		}
	}
	t.runner, err = t.svc.newRunner(RunnerSpec{
		Session:       req.Session,
		WorkspacePath: path,
		Mode:          mode,
		MaxSteps:      req.MaxSteps,
		Kind:          req.Kind,
	})
	return err
}

func (t *Turn) carry(fn func(context.Context) context.Context) {
	if fn != nil {
		t.ctx = fn(t.ctx)
	}
}

// announce opens the event stream and publishes run_started. It runs after
// the input is persisted, because clients reload the transcript on that event.
func (t *Turn) announce() {
	if t.kind == Inbox {
		return
	}
	t.svc.stream.Start(t.sessionID, t.hold.lease.RunID())
	t.svc.events.Publish(event.RunStarted(t.sessionID))
	t.announced = true
}

// Run executes the turn and blocks until it ends. onEvent, when set, sees
// every event in order. The final done event arrives after the lease is
// released. The returned error is the runner's, or Settle's when set.
func (t *Turn) Run(onEvent func(event.Event)) error {
	defer t.Close()
	emit := func(ev event.Event) {
		if t.kind != Inbox {
			t.svc.stream.Publish(t.sessionID, t.hold.lease.RunID(), ev)
		}
		if onEvent != nil {
			onEvent(ev)
		}
	}
	if t.buildErr != nil {
		return t.end(Outcome{MessageID: t.messageID, Err: t.buildErr}, onEvent)
	}
	var streamed strings.Builder
	recorded := false
	runErr := agent.RunHostedTurn(t.ctx, t.runner, t.input, func(ev event.Event) {
		switch ev.Kind {
		case event.KindDone:
			return
		case event.KindTextDelta:
			if t.settle != nil {
				streamed.WriteString(ev.Delta)
			}
		case event.KindError:
			if strings.TrimSpace(ev.Message) != "" {
				ev.Message = userFacingError(ev.Message)
				if !recorded {
					recorded = t.recordError(ev.Message)
				}
			}
		}
		emit(ev)
		if t.kind == Delegated {
			t.mirrorPhase(ev)
		}
	})
	if runErr != nil {
		t.recordFailure(runErr, recorded, emit)
	}
	return t.end(Outcome{MessageID: t.messageID, Streamed: streamed.String(), Err: runErr}, onEvent)
}

func (t *Turn) end(out Outcome, onEvent func(event.Event)) error {
	result := out.Err
	if t.settle != nil {
		result = t.settle(t.ctx, out)
	}
	t.finish(func() {
		if onEvent != nil {
			onEvent(event.Done())
		}
	})
	return result
}

// Close abandons an admitted turn without running it.
func (t *Turn) Close() { t.finish(nil) }

func (t *Turn) finish(done func()) {
	t.once.Do(func() {
		t.heartbeat()
		released := t.svc.release(t.sessionID, t.hold)
		// The stream ends even when deleting the session already dropped the
		// lease row.
		t.svc.stream.Finish(t.sessionID, t.hold.lease.RunID())
		if t.announced && (released || !t.deletedChat()) {
			t.svc.events.Publish(event.RunFinished(t.sessionID))
		}
		if done != nil {
			done()
		}
		t.svc.drain(t.sessionID)
	})
}

// deletedChat reports whether a chat was deleted while its turn ran. Clients
// announce a finished chat on run_finished, so that event is withheld. An
// autonomy run discards its own session and still finishes publicly.
func (t *Turn) deletedChat() bool {
	if !t.kind.interactive() {
		return false
	}
	ctx, cancel := persistenceContext(t.ctx)
	defer cancel()
	_, err := t.svc.sessions.GetSession(ctx, t.sessionID)
	return errors.Is(err, session.ErrSessionNotFound)
}

func (t *Turn) mirrorPhase(ev event.Event) {
	switch ev.Kind {
	case event.KindTurnStatus:
		ev.SessionID = t.sessionID
		t.svc.events.Publish(ev)
	case event.KindReasoningDelta:
		t.svc.events.Publish(event.Event{Kind: event.KindTurnStatus, SessionID: t.sessionID, Phase: "thinking"})
	case event.KindTextDelta:
		t.svc.events.Publish(event.Event{Kind: event.KindTurnStatus, SessionID: t.sessionID, Phase: event.PhaseComposingResponse})
	}
}
