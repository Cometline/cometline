package turn

import (
	"context"
	"errors"
	"slices"
	"strings"

	"github.com/Cometline/cometline/cometmind/internal/agent"
	"github.com/Cometline/cometline/cometmind/internal/event"
	"github.com/Cometline/cometline/cometmind/internal/id"
	"github.com/Cometline/cometline/cometmind/internal/jobs"
	"github.com/Cometline/cometline/cometmind/internal/logging"
	"github.com/Cometline/cometline/cometmind/internal/session"
	"go.uber.org/zap"
)

// Notice is input from another agent. Only Marker reaches the transcript;
// Nudge is context for the model.
type Notice struct {
	Marker string
	Reply  event.HandoffReply
	// Nudge is the complete text the model reads on its next step.
	Nudge string
	// Carry adds values to the context of a follow-up turn for this notice.
	Carry func(context.Context) context.Context
}

// queued is one entry on a session's queue. Messages and notices share
// arrival order.
type queued struct {
	id        string
	msg       Message
	signature string
	notice    *Notice
}

func (q queued) carry() func(context.Context) context.Context {
	if q.notice != nil {
		return q.notice.Carry
	}
	return q.msg.Carry
}

// Enqueue adds msg behind the running turn and returns its queue ID. It fails
// with ErrIdle when no turn is running.
func (s *Service) Enqueue(sessionID string, msg Message) (string, error) {
	s.mu.Lock()
	if s.compactingLocked(sessionID) {
		s.mu.Unlock()
		return "", ErrCompacting
	}
	if s.active[sessionID] == nil && !s.Running(sessionID) {
		s.mu.Unlock()
		return "", ErrIdle
	}
	queuedID, err := s.enqueueLocked(sessionID, msg)
	s.mu.Unlock()
	if err != nil {
		return "", err
	}
	s.drain(sessionID)
	return queuedID, nil
}

// Notify queues a notice and starts a follow-up turn when the session is idle.
func (s *Service) Notify(sessionID string, n Notice) {
	s.mu.Lock()
	s.queues[sessionID] = append(s.queues[sessionID], queued{id: id.New(), notice: &n})
	s.drainLocked(sessionID)
	s.mu.Unlock()
}

// Remove drops a queued message that has not been taken.
func (s *Service) Remove(sessionID, queuedID string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	items := s.queues[sessionID]
	i := slices.IndexFunc(items, func(q queued) bool { return q.id == queuedID && q.notice == nil })
	if i < 0 {
		return false
	}
	s.setQueueLocked(sessionID, slices.Delete(items, i, i+1))
	return true
}

// ClearQueue drops everything queued for the session.
func (s *Service) ClearQueue(sessionID string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.queues, sessionID)
}

// HasQueued reports whether input is waiting for the session's running turn.
func (s *Service) HasQueued(sessionID string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	h := s.active[sessionID]
	return len(s.queues[sessionID]) > 0 || (h != nil && h.opening != "")
}

// Take pops one queued entry for a running turn and persists it. An entry
// that cannot be persisted stays queued.
func (s *Service) Take(ctx context.Context, sessionID string) (agent.SteerConsumption, error) {
	s.mu.Lock()
	if h := s.active[sessionID]; h != nil && h.opening != "" {
		nudge := h.opening
		h.opening = ""
		s.mu.Unlock()
		return agent.SteerConsumption{Applied: true, Nudge: nudge}, nil
	}
	s.mu.Unlock()
	taken, _, _ := s.take(ctx, sessionID)
	return taken, nil
}

func (s *Service) enqueueLocked(sessionID string, msg Message) (string, error) {
	if msg.DisplayText == "" {
		msg.DisplayText = msg.Text
	}
	msg.Blocks = msg.blocks()
	q := queued{id: id.New(), msg: msg, signature: signature(msg)}
	// Each entry with its own waiter must be delivered, even with identical text.
	if msg.OnTaken == nil && slices.ContainsFunc(s.queues[sessionID], func(o queued) bool {
		return o.notice == nil && o.signature == q.signature
	}) {
		return "", ErrDuplicate
	}
	s.queues[sessionID] = append(s.queues[sessionID], q)
	return q.id, nil
}

func (s *Service) setQueueLocked(sessionID string, items []queued) {
	if len(items) == 0 {
		delete(s.queues, sessionID)
		return
	}
	s.queues[sessionID] = items
}

func signature(msg Message) string {
	parts := []string{msg.Text, msg.DisplayText, string(msg.Mode)}
	for _, b := range msg.Blocks {
		parts = append(parts, b.Type, b.Text, b.Data)
	}
	for _, ref := range msg.Contexts {
		parts = append(parts, ref.Kind, ref.Source)
	}
	return strings.Join(parts, "\x00")
}

func (s *Service) take(ctx context.Context, sessionID string) (agent.SteerConsumption, queued, error) {
	s.mu.Lock()
	items := s.queues[sessionID]
	if len(items) == 0 {
		s.mu.Unlock()
		return agent.SteerConsumption{}, queued{}, nil
	}
	q := items[0]
	s.setQueueLocked(sessionID, items[1:])
	s.mu.Unlock()

	taken, err := s.persistQueued(ctx, sessionID, q)
	if err != nil {
		s.mu.Lock()
		s.queues[sessionID] = append([]queued{q}, s.queues[sessionID]...)
		s.mu.Unlock()
		return agent.SteerConsumption{}, queued{}, err
	}
	taken.Applied = true
	taken.Event.SessionID = sessionID
	s.events.Publish(taken.Event)
	return taken, q, nil
}

func (s *Service) persistQueued(ctx context.Context, sessionID string, q queued) (agent.SteerConsumption, error) {
	if n := q.notice; n != nil {
		if _, err := s.sessions.AppendSystemMessage(ctx, sessionID, n.Marker); err != nil {
			return agent.SteerConsumption{}, err
		}
		return agent.SteerConsumption{Event: event.QueuePoppedHandoff(q.id, n.Reply), Nudge: n.Nudge}, nil
	}
	msg := q.msg
	saved, err := s.sessions.AppendUserMessageContent(ctx, sessionID, msg.Blocks, msg.DisplayText, msg.Contexts)
	if err != nil {
		return agent.SteerConsumption{}, err
	}
	if msg.Mode != "" {
		_, _ = s.sessions.UpdateSessionAgentMode(ctx, sessionID, msg.Mode)
	}
	source := msg.Title
	if source == "" {
		source = msg.Text
	}
	if title := session.TitleFromText(source); title != "" {
		_ = s.sessions.SetTitleIfEmpty(ctx, sessionID, title)
	}
	if msg.OnTaken != nil {
		msg.OnTaken(saved.ID)
	}
	return agent.SteerConsumption{Event: event.QueuePoppedUser(q.id, msg.Text, msg.DisplayText)}, nil
}

// drain starts a follow-up turn when input is waiting on an idle session.
func (s *Service) drain(sessionID string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.drainLocked(sessionID)
}

func (s *Service) drainLocked(sessionID string) {
	if len(s.queues[sessionID]) == 0 || s.draining[sessionID] || s.active[sessionID] != nil {
		return
	}
	if s.base.Err() != nil || s.Running(sessionID) {
		return
	}
	s.draining[sessionID] = true
	if !s.spawn(s.base, func(ctx context.Context) { s.followUp(ctx, sessionID) }) {
		delete(s.draining, sessionID)
	}
}

func (s *Service) followUp(ctx context.Context, sessionID string) {
	t, err := s.prepareFollowUp(ctx, sessionID)
	s.mu.Lock()
	delete(s.draining, sessionID)
	if t == nil && (err == nil || errors.Is(err, ErrBusy)) {
		// Input may have arrived, or the winning run may have ended, while
		// this attempt was still marked as draining.
		s.drainLocked(sessionID)
	}
	s.mu.Unlock()
	if errors.Is(err, ErrBusy) {
		return
	}
	if err != nil {
		logging.L().Warn("turn.follow_up_failed", zap.String("session", sessionID), zap.Error(err))
		return
	}
	if t == nil {
		return
	}
	if err := t.Run(nil); err != nil {
		logging.L().Warn("turn.follow_up_failed", zap.String("session", sessionID), zap.Error(err))
	}
}

// prepareFollowUp admits a turn for the next queued entry. It returns nil
// when the queue emptied in the meantime.
func (s *Service) prepareFollowUp(ctx context.Context, sessionID string) (*Turn, error) {
	sess, err := s.sessions.GetSession(ctx, sessionID)
	if err != nil {
		return nil, err
	}
	h, err := s.acquire(ctx, sessionID)
	if err != nil {
		return nil, err
	}
	req := Request{Session: sess, Kind: Delegated}
	t := s.newTurn(h, req)
	admitted := false
	defer func() {
		if !admitted {
			t.Close()
		}
	}()
	if err := t.build(ctx, req, ""); err != nil {
		return nil, err
	}
	// Open the stream first so a watcher sees the entry being taken.
	s.stream.Start(sessionID, h.lease.RunID())
	taken, q, err := s.take(ctx, sessionID)
	if err != nil || !taken.Applied {
		return nil, err
	}
	carry := q.carry()
	if carry == nil {
		carry = s.queuedCarry(sessionID)
	}
	t.carry(carry)
	if taken.Nudge != "" {
		s.mu.Lock()
		h.opening = taken.Nudge
		s.mu.Unlock()
		t.input.OpensWithSteer = true
	}
	s.stream.Publish(sessionID, h.lease.RunID(), taken.Event)
	t.heartbeat = jobs.StartHeartbeatDuringTurn(t.ctx, s.jobs, sessionID)
	t.announce()
	admitted = true
	return t, nil
}

func (s *Service) queuedCarry(sessionID string) func(context.Context) context.Context {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, q := range s.queues[sessionID] {
		if carry := q.carry(); carry != nil {
			return carry
		}
	}
	return nil
}
