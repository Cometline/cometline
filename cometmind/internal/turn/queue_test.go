package turn

import (
	"context"
	"errors"
	"fmt"
	"sync"
	"sync/atomic"
	"testing"

	"github.com/Cometline/cometline/cometmind/internal/event"
	"github.com/Cometline/cometline/cometmind/internal/runstate"
	"github.com/Cometline/cometline/cometmind/internal/session"
)

func TestFinishedTurnDrainsQueueInOrder(t *testing.T) {
	t.Parallel()
	f := newFixture(t)
	var mu sync.Mutex
	var runs []string
	f.setRunner(func(ctx context.Context, in session.AgentTurn, _ chan<- event.Event) error {
		items := f.transcript()
		last := items[len(items)-1]
		if in.OpensWithSteer {
			if !f.svc.HasQueued(in.ID) {
				t.Error("opening nudge is not reported as queued")
			}
			got, _ := f.svc.Take(ctx, in.ID)
			if !got.Applied || got.Event.Kind != "" {
				t.Errorf("opening Take() = %+v", got)
			}
			last += " +" + got.Nudge
		}
		mu.Lock()
		runs = append(runs, last)
		mu.Unlock()
		return nil
	})
	admitted := f.admit(f.request("first"))
	f.queue("second")
	f.svc.Notify(f.sess.ID, Notice{Marker: "marker", Nudge: "nudge", Reply: event.HandoffReply{HandoffID: "h1"}})
	if _, err := f.svc.Enqueue(f.sess.ID, Message{Text: "third", Mode: session.AgentModeCstack}); err != nil {
		t.Fatal(err)
	}
	assertEqual(t, "transcript while busy", f.transcript(), []string{"user: first"})

	if err := admitted.Run(nil); err != nil {
		t.Fatal(err)
	}
	eventually(t, "four runs", func() bool {
		mu.Lock()
		defer mu.Unlock()
		return len(runs) == 4
	})
	f.waitIdle()
	assertEqual(t, "runs", runs, []string{"user: first", "user: second", "system: marker +nudge", "user: third"})
	assertEqual(t, "saved mode", f.session().AgentMode, string(session.AgentModeCstack))

	want := []event.Kind{event.KindRunStarted, event.KindRunFinished}
	for range 3 {
		want = append(want, event.KindQueuePopped, event.KindRunStarted, event.KindRunFinished)
	}
	assertEqual(t, "events", f.lifecycle(), want)
}

func TestQueueAdmission(t *testing.T) {
	t.Parallel()
	f := newFixture(t)
	if _, err := f.svc.Enqueue(f.sess.ID, Message{Text: "x"}); !errors.Is(err, ErrIdle) {
		t.Fatalf("Enqueue() on idle session error = %v", err)
	}
	admitted := f.admit(f.request("first"))
	defer admitted.Close()

	one := f.queue("one")
	if _, err := f.svc.Submit(t.Context(), f.request("one")); !errors.Is(err, ErrDuplicate) {
		t.Fatalf("duplicate Submit() error = %v", err)
	}
	if _, err := f.svc.Enqueue(f.sess.ID, Message{Text: "one", DisplayText: "one"}); !errors.Is(err, ErrDuplicate) {
		t.Fatalf("duplicate Enqueue() error = %v", err)
	}
	err := f.svc.Run(t.Context(), f.request("other"))
	if StageOf(err) != StageLease || !errors.Is(err, ErrBusy) {
		t.Fatalf("Run() on busy session error = %v", err)
	}

	if !f.svc.Remove(f.sess.ID, one) || f.svc.Remove(f.sess.ID, one) {
		t.Fatal("Remove() should succeed exactly once")
	}
	if f.svc.HasQueued(f.sess.ID) {
		t.Fatal("removed message is still queued")
	}
	f.svc.Notify(f.sess.ID, Notice{Marker: "m"})
	f.svc.mu.Lock()
	noticeID := f.svc.queues[f.sess.ID][0].id
	f.svc.mu.Unlock()
	if f.svc.Remove(f.sess.ID, noticeID) {
		t.Fatal("Remove() dropped a notice")
	}
	f.svc.ClearQueue(f.sess.ID)
	if f.svc.HasQueued(f.sess.ID) {
		t.Fatal("queue not cleared")
	}
}

func TestTakeDuringTurn(t *testing.T) {
	t.Parallel()
	f := newFixture(t)
	admitted := f.admit(f.request("first"))
	defer admitted.Close()

	id := f.queue("next")
	var taken []string
	for range 2 {
		if _, err := f.svc.Enqueue(f.sess.ID, Message{Text: "same", OnTaken: func(m string) { taken = append(taken, m) }}); err != nil {
			t.Fatalf("message with a waiter was refused: %v", err)
		}
	}
	f.svc.Notify(f.sess.ID, Notice{Marker: "m", Nudge: "n", Reply: event.HandoffReply{HandoffID: "h1"}})

	got, _ := f.svc.Take(t.Context(), f.sess.ID)
	if !got.Applied || got.Event.ID != id || got.Event.Text != "next" || got.Event.SessionID != f.sess.ID {
		t.Fatalf("Take() = %+v", got)
	}
	for range 2 {
		_, _ = f.svc.Take(t.Context(), f.sess.ID)
	}
	if len(taken) != 2 || taken[0] == taken[1] {
		t.Fatalf("waiters got %v", taken)
	}
	got, _ = f.svc.Take(t.Context(), f.sess.ID)
	if got.Nudge != "n" || got.Event.Handoff == nil || got.Event.Handoff.HandoffID != "h1" {
		t.Fatalf("notice Take() = %+v", got)
	}
	if got, _ = f.svc.Take(t.Context(), f.sess.ID); got.Applied {
		t.Fatal("Take() on empty queue applied something")
	}
}

type carryKey struct{}

func TestNoticeStartsFollowUpWithCarriedContext(t *testing.T) {
	t.Parallel()
	f := newFixture(t)
	got := make(chan any, 1)
	f.setRunner(func(ctx context.Context, _ session.AgentTurn, _ chan<- event.Event) error {
		got <- ctx.Value(carryKey{})
		return nil
	})
	f.svc.Notify(f.sess.ID, Notice{Marker: "m", Carry: func(ctx context.Context) context.Context {
		return context.WithValue(ctx, carryKey{}, "carried")
	}})
	assertEqual(t, "carried", <-got, any("carried"))
	f.waitIdle()
	assertEqual(t, "kind", f.built()[0].Kind, Delegated)
}

func TestUntakenOpeningNudgeEndsWithItsTurn(t *testing.T) {
	t.Parallel()
	f := newFixture(t)
	f.svc.Notify(f.sess.ID, Notice{Marker: "m", Nudge: "n"})
	eventually(t, "follow-up", func() bool { return len(f.built()) == 1 })
	f.waitIdle()
	if f.svc.HasQueued(f.sess.ID) {
		t.Fatal("untaken nudge outlived its turn")
	}
	assertEqual(t, "runs", len(f.built()), 1)
}

func TestFailedFollowUpKeepsQueue(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		name  string
		setup func(f *fixture)
	}{
		{"runner", func(f *fixture) { f.failBuild(errors.New("boom")) }},
		{"append", func(f *fixture) {
			f.exec(`CREATE TRIGGER no_insert BEFORE INSERT ON messages BEGIN SELECT RAISE(ABORT, 'boom'); END`)
		}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f := newFixture(t)
			admitted := f.admit(f.request("first"))
			f.queue("second")
			f.lifecycle()
			tc.setup(f)
			admitted.Close()
			f.waitIdle()
			if !f.svc.HasQueued(f.sess.ID) {
				t.Fatal("queued message was lost")
			}
			assertEqual(t, "build attempts", len(f.built()), 2)
			assertEqual(t, "events", f.lifecycle(), []event.Kind{event.KindRunFinished})
		})
	}
}

func TestFollowUpFailureIsRecorded(t *testing.T) {
	t.Parallel()
	f := newFixture(t)
	admitted := f.admit(f.request("first"))
	f.queue("second")
	f.setRunner(func(context.Context, session.AgentTurn, chan<- event.Event) error { return errors.New("boom") })
	admitted.Close()
	f.waitIdle()
	assertEqual(t, "transcript", f.transcript(), []string{"user: first", "user: second", "error: boom"})
}

func TestRemoteRunFinishDrainsQueue(t *testing.T) {
	t.Parallel()
	f := newFixture(t)
	ctx := t.Context()
	if _, err := f.svc.Watch(ctx, f.sess.ID); !errors.Is(err, ErrNotRunning) {
		t.Fatalf("Watch() error = %v", err)
	}
	lease, err := f.leases.Acquire(ctx, f.sess.ID, runstate.OwnerGateway)
	if err != nil {
		t.Fatal(err)
	}
	defer lease.Finish()
	delta := event.TextDelta("x")
	apply := func(u RemoteUpdate) error {
		u.RunID = lease.RunID()
		return f.svc.ApplyRemote(ctx, f.sess.ID, u)
	}
	if err := apply(RemoteUpdate{Sequence: 1, Event: &delta}); !errors.Is(err, ErrNoStream) {
		t.Fatalf("early event error = %v", err)
	}
	if err := f.svc.ApplyRemote(ctx, f.sess.ID, RemoteUpdate{RunID: "other", Start: true}); !errors.Is(err, ErrStaleRun) {
		t.Fatalf("stale start error = %v", err)
	}
	for _, u := range []RemoteUpdate{{Start: true}, {Start: true}, {Sequence: 1, Event: &delta}} {
		if err := apply(u); err != nil {
			t.Fatal(err)
		}
	}
	f.queue("after gateway")
	for range 2 {
		if err := apply(RemoteUpdate{Finish: true}); err != nil {
			t.Fatal(err)
		}
	}
	f.waitIdle()
	assertEqual(t, "transcript", f.transcript(), []string{"user: after gateway"})
	assertEqual(t, "events", f.lifecycle(), []event.Kind{
		event.KindRunStarted, event.KindRunFinished, event.KindQueuePopped, event.KindRunStarted, event.KindRunFinished,
	})
}

func TestConcurrentSubmitsNeverStrandInput(t *testing.T) {
	t.Parallel()
	f := newFixture(t)
	var active, overlaps atomic.Int32
	f.setRunner(func(context.Context, session.AgentTurn, chan<- event.Event) error {
		if active.Add(1) > 1 {
			overlaps.Add(1)
		}
		active.Add(-1)
		return nil
	})
	const n = 12
	var wg sync.WaitGroup
	for i := range n {
		wg.Go(func() {
			sub, err := f.svc.Submit(context.Background(), f.request(fmt.Sprintf("m%d", i)))
			if err != nil {
				t.Error(err)
				return
			}
			if sub.Turn != nil {
				_ = sub.Turn.Run(nil)
			}
		})
	}
	wg.Wait()
	eventually(t, "every message", func() bool { return len(f.transcript()) == n })
	f.waitIdle()
	assertEqual(t, "overlapping runs", overlaps.Load(), int32(0))
}
