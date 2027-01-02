package handoff

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"testing"

	"github.com/Cometline/cometline/cometmind/internal/agent"
	"github.com/Cometline/cometline/cometmind/internal/event"
	"github.com/Cometline/cometline/cometmind/internal/session"
	"github.com/Cometline/cometline/cometmind/internal/turn"
)

func TestResultReachesARunningCallerMidTurn(t *testing.T) {
	f := newFixture(t)
	var card Card
	var got agent.SteerConsumption
	f.play(func(r run) (string, error) {
		if r.persona == "souma" {
			return "4", nil
		}
		var err error
		if card, err = f.svc.Ask(r.ctx, r.id, Request{ToPersonaID: "souma", Text: "2+2"}); err != nil {
			return "", err
		}
		f.deliveries.wait()
		if !f.turns.HasQueued(r.id) {
			return "", errors.New("result is not queued for the running caller")
		}
		got, err = f.turns.Take(r.ctx, r.id)
		return "done", err
	})
	if err := f.turns.Run(t.Context(), turn.Request{Session: f.minako, Message: turn.Message{Text: "ask"}}); err != nil {
		t.Fatal(err)
	}
	f.settle()
	wantNudge(t, got.Nudge, card.SessionID, "completed", "reply: 4")
	want := event.HandoffReply{HandoffID: card.HandoffID, PersonaID: "souma", SessionID: card.SessionID, Status: "completed"}
	if got.Event.Handoff == nil || *got.Event.Handoff != want {
		t.Fatalf("event = %+v", got.Event)
	}
	f.wantMarker(f.minako.ID, replyMarker(card, "souma", "completed"))
	if len(f.followUp) != 0 {
		t.Fatal("a result taken mid-turn also started a follow-up")
	}
}

func TestResultLeftByAFollowUpStartsAnother(t *testing.T) {
	f := newFixture(t)
	second := make(chan Card, 1)
	other := f.chat("souma")
	f.play(func(r run) (string, error) {
		if strings.HasSuffix(r.nudge, "reply: one") {
			card, err := f.svc.Ask(context.Background(), r.id, Request{ToPersonaID: "souma", TargetSessionID: other.ID, Text: "two"})
			if err != nil {
				return "", err
			}
			second <- card
			// The second result queues behind this turn, which ends without
			// taking it.
			f.deliveries.wait()
		}
		if r.persona == "souma" {
			return strings.TrimPrefix(r.question, "Minako: "), nil
		}
		return "seen", nil
	})
	first := f.askSouma("one")
	f.nextFollowUp()
	card := recv(t, second)
	wantNudge(t, f.nextFollowUp().nudge, other.ID, "completed", "reply: two")
	f.settle()
	f.wantMarker(f.minako.ID, replyMarker(first, "souma", "completed"))
	f.wantMarker(f.minako.ID, replyMarker(card, "souma", "completed"))
}

func TestOutcomes(t *testing.T) {
	f := newFixture(t)
	f.hold(f.minako)
	souma := f.chat("souma")
	ask := func() Card {
		return f.ask(f.minako, Request{ToPersonaID: "souma", TargetSessionID: souma.ID, Text: "q"})
	}
	expect := func(card Card, status, detail string) {
		t.Helper()
		f.settle()
		got := f.take(f.minako.ID)
		wantNudge(t, got.Nudge, souma.ID, status, detail)
		f.wantMarker(f.minako.ID, replyMarker(card, "souma", status))
	}
	use := func(raw runnerFunc) {
		f.mu.Lock()
		f.raw = raw
		f.mu.Unlock()
	}

	f.play(func(run) (string, error) { return "", errors.New("provider down") })
	expect(ask(), "failed", "error: provider down")

	f.answer(souma.ID, "older answer")
	if _, err := f.sessions.AppendUserMessage(t.Context(), souma.ID, "x"); err != nil {
		t.Fatal(err)
	}
	f.play(func(run) (string, error) { return "", nil })
	expect(ask(), "failed", "error: handoff returned no reply")

	use(func(ctx context.Context, in session.AgentTurn, ch chan<- event.Event) error {
		ch <- event.TextDelta("working...")
		ch <- event.TextDelta("4")
		if _, _, err := f.sessions.AppendAssistantStep(ctx, in.ID, "working...", nil, nil, nil); err != nil {
			return err
		}
		_, _, err := f.sessions.AppendAssistantStep(ctx, in.ID, "4", nil, nil, nil)
		return err
	})
	expect(ask(), "completed", "reply: 4")

	use(func(_ context.Context, _ session.AgentTurn, ch chan<- event.Event) error {
		ch <- event.TextDelta("streamed")
		return nil
	})
	expect(ask(), "completed", "reply: streamed")
	if answers := f.rows(souma.ID, "assistant"); answers[len(answers)-1] != "streamed" {
		t.Fatalf("streamed reply was not stored: %q", answers)
	}

	use(func(ctx context.Context, in session.AgentTurn, ch chan<- event.Event) error {
		ch <- event.TextDelta("mixed")
		_, err := f.sessions.AppendUserMessage(ctx, in.ID, "interruption")
		return err
	})
	expect(ask(), "failed", "error: handoff returned no reply")

	f.mu.Lock()
	f.onBuild = func(turn.RunnerSpec) error { return errors.New("no provider") }
	f.mu.Unlock()
	expect(ask(), "failed", "error: no provider")
}

func TestBusyTargetCorrelatesIdenticalQuestions(t *testing.T) {
	f := newFixture(t)
	souma := f.chat("souma")
	f.hold(f.minako)
	release := f.hold(souma)
	req := Request{ToPersonaID: "souma", TargetSessionID: souma.ID, Text: "same"}
	first, second := f.ask(f.minako, req), f.ask(f.minako, req)
	if first.HandoffID == second.HandoffID || first.SessionID != souma.ID {
		t.Fatalf("cards = %+v, %+v", first, second)
	}
	if users := f.rows(souma.ID, "user"); len(users) != 1 {
		t.Fatalf("question was written before the running turn took it: %q", users)
	}
	if got := f.take(souma.ID); got.Event.Handoff != nil {
		t.Fatalf("question pop = %+v", got)
	}
	f.answer(souma.ID, "private answer")
	f.take(souma.ID)
	if f.turns.HasQueued(f.minako.ID) {
		t.Fatal("result arrived before the target finished")
	}
	release()
	f.settle()

	statuses := map[string]string{first.HandoffID: "completed", second.HandoffID: "failed"}
	for range 2 {
		got := f.take(f.minako.ID)
		h := got.Event.Handoff
		if h == nil || h.Status != statuses[h.HandoffID] || h.SessionID != souma.ID || h.PersonaID != "souma" {
			t.Fatalf("wrong correlation: %+v", h)
		}
		delete(statuses, h.HandoffID)
		wire, err := json.Marshal(got.Event)
		if err != nil {
			t.Fatal(err)
		}
		var payload struct {
			Handoff json.RawMessage `json:"handoff"`
			Source  string          `json:"source"`
		}
		if err := json.Unmarshal(wire, &payload); err != nil {
			t.Fatal(err)
		}
		if payload.Source != "handoff" || strings.Contains(string(wire), "private answer") || strings.Contains(string(wire), "no reply") {
			t.Fatalf("wire = %s", wire)
		}
		f.wantMarker(f.minako.ID, "cometmind:handoff-reply:v1 "+string(payload.Handoff))
		detail := "reply: private answer"
		if h.Status == "failed" {
			detail = "error: handoff returned no reply"
		}
		wantNudge(t, got.Nudge, souma.ID, h.Status, detail)
	}
}

func TestQueuedQuestionAnsweredInAFollowUp(t *testing.T) {
	f := newFixture(t)
	souma := f.chat("souma")
	release := f.hold(souma)
	back := make(chan Card, 1)
	f.play(func(r run) (string, error) {
		if r.persona == "souma" && r.nudge == "" {
			card, err := f.svc.Ask(r.ctx, r.id, Request{ToPersonaID: "minako", Text: "why"})
			back <- card
			return "4", err
		}
		return "ok", nil
	})
	f.ask(f.minako, Request{ToPersonaID: "souma", TargetSessionID: souma.ID, Text: "q"})
	release()
	if got := recv(t, back); got.SessionID != f.minako.ID {
		t.Fatalf("follow-up lost the dialogue: asked back in %s", got.SessionID)
	}
	f.settle()
}

// blockUntilCancelled makes souma's turns wait for cancellation.
func (f *fixture) blockUntilCancelled() <-chan string {
	started := make(chan string, 8)
	f.play(func(r run) (string, error) {
		if r.persona != "souma" {
			return "ok", nil
		}
		started <- r.id
		<-r.ctx.Done()
		return "", r.ctx.Err()
	})
	return started
}

func TestCancelStopsOnlyThatSessionsHandoffs(t *testing.T) {
	f := newFixture(t)
	started := f.blockUntilCancelled()
	orb := f.chat("orb")
	f.hold(f.minako)
	f.hold(orb)

	a := f.askSouma("one")
	recv(t, started)
	b := f.ask(f.minako, Request{ToPersonaID: "souma", Text: "two", NewSession: true})
	recv(t, started)
	other := f.ask(orb, Request{ToPersonaID: "souma", Text: "three"})
	recv(t, started)

	f.svc.Cancel(f.minako.ID)
	for _, card := range []Card{a, b} {
		idle := make(chan error, 1)
		go func() { idle <- f.turns.WaitIdle(t.Context(), card.SessionID) }()
		if err := recv(t, idle); err != nil {
			t.Fatal(err)
		}
	}
	if !f.turns.Running(other.SessionID) {
		t.Fatal("Cancel() stopped another session's handoff")
	}
	f.svc.Cancel(orb.ID)
	f.settle()

	seen := map[string]bool{}
	for range 2 {
		got := f.take(f.minako.ID)
		h := got.Event.Handoff
		seen[h.HandoffID] = true
		wantNudge(t, got.Nudge, h.SessionID, "cancelled", "error: handoff cancelled")
	}
	if !seen[a.HandoffID] || !seen[b.HandoffID] {
		t.Fatalf("cancelled = %v", seen)
	}
	f.wantMarker(f.minako.ID, replyMarker(a, "souma", "cancelled"))
	if len(f.svc.pending) != 0 {
		t.Fatalf("pending = %v", f.svc.pending)
	}
	f.svc.Cancel(f.minako.ID) // nothing left to cancel
}

func TestCancelQueuedHandoff(t *testing.T) {
	for _, taken := range []bool{false, true} {
		f := newFixture(t)
		souma := f.chat("souma")
		f.hold(souma)
		card := f.ask(f.minako, Request{ToPersonaID: "souma", TargetSessionID: souma.ID, Text: "q"})
		if taken {
			f.take(souma.ID)
		}
		f.svc.Cancel(f.minako.ID)
		wantNudge(t, f.nextFollowUp().nudge, souma.ID, "cancelled", "error: handoff cancelled")
		f.settle()
		f.wantMarker(f.minako.ID, replyMarker(card, "souma", "cancelled"))
		if !f.turns.Running(souma.ID) {
			t.Fatal("cancelling a queued handoff stopped the target's own turn")
		}
	}
}

func TestCancelDuringAdmissionIsACancelledResult(t *testing.T) {
	f := newFixture(t)
	f.hold(f.minako)
	f.blockUntilCancelled()
	f.mu.Lock()
	f.onBuild = func(turn.RunnerSpec) error {
		f.svc.Cancel(f.minako.ID)
		return nil
	}
	f.mu.Unlock()
	card := f.askSouma("q")
	f.settle()
	wantNudge(t, f.take(f.minako.ID).Nudge, card.SessionID, "cancelled", "error: handoff cancelled")
}

func TestShutdownStopsDeliveries(t *testing.T) {
	f := newFixture(t)
	started := f.blockUntilCancelled()
	f.hold(f.minako)
	card := f.askSouma("q")
	recv(t, started)
	f.deliveries.stop()
	if f.turns.Running(card.SessionID) {
		t.Fatal("delivery outlived the supervisor")
	}
	wantNudge(t, f.take(f.minako.ID).Nudge, card.SessionID, "cancelled", "error: handoff cancelled")

	late := f.askSouma("too late")
	if f.turns.Running(late.SessionID) {
		t.Fatal("turn admitted after shutdown kept its lease")
	}
	wantNudge(t, f.take(f.minako.ID).Nudge, late.SessionID, "cancelled", "error: handoff cancelled")
}
