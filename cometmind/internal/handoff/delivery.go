package handoff

import (
	"context"
	"encoding/json"
	"errors"
	"strings"

	"github.com/Cometline/cometline/cometmind/internal/config"
	"github.com/Cometline/cometline/cometmind/internal/event"
	"github.com/Cometline/cometline/cometmind/internal/session"
	"github.com/Cometline/cometline/cometmind/internal/turn"
)

const (
	statusPending   = "pending"
	statusCompleted = "completed"
	statusFailed    = "failed"
	statusCancelled = "cancelled"
	// replyBoundary is a transcript-only split. The desktop starts a
	// reply bubble here. It is not model history and not a user message.
	// Must match cometline handoffReplyBoundary.
	replyBoundary  = "cometmind:handoff-reply:v1"
	resultPreamble = "A persona handoff finished. This is not a user message. Accept it or continue. " +
		"Do not poll, do not repeat this block, and do not treat the earlier pending result as the answer.\n\n"
)

var errNoReply = errors.New("handoff returned no reply")

type result struct {
	status string
	reply  string
	err    string
}

var cancelled = result{status: statusCancelled, err: "handoff cancelled"}

func outcome(reply string, err error) result {
	if err != nil {
		return result{status: statusFailed, err: err.Error()}
	}
	return result{status: statusCompleted, reply: reply}
}

func question(from session.Session, req Request, d *dialogue) turn.Message {
	name := config.PersonName(from.Persona())
	text := name + " asks: " + req.Text
	if len(req.FileIDs) > 0 {
		text += "\n\nAttached file IDs: " + strings.Join(req.FileIDs, ", ")
	}
	return turn.Message{
		Text:        text,
		DisplayText: name + ": " + req.Text,
		Title:       req.Text,
		Carry:       d.carry,
	}
}

// submit admits or queues the question and returns a function that waits for
// its result.
func (s *Service) submit(p *pending, target session.Session, msg turn.Message) (func() result, error) {
	taken := make(chan string, 1)
	msg.OnTaken = func(messageID string) { taken <- messageID }

	var reply string
	sub, err := s.turns.Submit(p.ctx, turn.Request{
		Session: target,
		Kind:    turn.Delegated,
		Message: msg,
		Settle: func(ctx context.Context, out turn.Outcome) error {
			if out.Err != nil {
				return out.Err
			}
			var err error
			reply, err = s.collect(ctx, p.targetID, out)
			return err
		},
	})
	if err != nil {
		return nil, err
	}
	if sub.Turn == nil {
		return func() result { return s.awaitQueued(p, taken) }, nil
	}
	return func() result {
		err := sub.Turn.Run(nil)
		if p.ctx.Err() != nil {
			return cancelled
		}
		return outcome(reply, err)
	}, nil
}

func (s *Service) collect(ctx context.Context, targetID string, out turn.Outcome) (string, error) {
	reply, err := s.sessions.ReplyTo(ctx, targetID, out.MessageID)
	if err != nil {
		return "", err
	}
	if reply.Text != "" {
		return reply.Text, nil
	}
	// A stream-only runner leaves persistence to the host.
	if reply.Followed || strings.TrimSpace(out.Streamed) == "" {
		return "", errNoReply
	}
	_, _, err = s.sessions.AppendAssistantStep(ctx, targetID, out.Streamed, nil, nil, nil)
	return out.Streamed, err
}

func (s *Service) awaitQueued(p *pending, taken <-chan string) result {
	var questionID string
	select {
	case questionID = <-taken:
	case <-p.ctx.Done():
		return cancelled
	}
	if err := s.turns.WaitIdle(p.ctx, p.targetID); err != nil {
		return cancelled
	}
	reply, err := s.sessions.ReplyTo(s.turns.Context(), p.targetID, questionID)
	if err == nil && reply.Text == "" {
		err = errNoReply
	}
	return outcome(reply.Text, err)
}

// deliver queues the result for the caller. The turn queue decides whether a
// running turn takes it or a follow-up turn starts.
func (s *Service) deliver(p *pending, r result) {
	s.forget(p)
	meta := event.HandoffReply{HandoffID: p.id, PersonaID: p.personaID, SessionID: p.targetID, Status: r.status}
	// Marshalling a struct of strings cannot fail.
	data, _ := json.Marshal(meta)
	s.turns.Notify(p.callerID, turn.Notice{
		Marker: replyBoundary + " " + string(data),
		Reply:  meta,
		Nudge:  r.nudge(p.targetID),
		Carry:  p.dialogue.carry,
	})
}

func (r result) nudge(targetID string) string {
	var b strings.Builder
	b.WriteString(resultPreamble)
	b.WriteString("session_id: " + targetID + "\nstatus: " + r.status)
	if r.reply != "" {
		b.WriteString("\nreply: " + r.reply)
	}
	if r.err != "" {
		b.WriteString("\nerror: " + r.err)
	}
	return strings.TrimSpace(b.String())
}
