package turn

import (
	"context"
	"errors"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/Cometline/cometline/cometmind/internal/agent"
	"github.com/Cometline/cometline/cometmind/internal/event"
	"github.com/Cometline/cometline/cometmind/internal/jobs"
	"github.com/Cometline/cometline/cometmind/internal/session"
)

func assertEqual(t *testing.T, what string, got, want any) {
	t.Helper()
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("%s = %#v, want %#v", what, got, want)
	}
}

var runPair = []event.Kind{event.KindRunStarted, event.KindRunFinished}

func TestTurnOrdersEveryStep(t *testing.T) {
	t.Parallel()
	f := newFixture(t)
	var steps []string
	observe := func(step string) {
		state := "idle"
		if f.svc.Running(f.sess.ID) {
			state = "held"
		}
		steps = append(steps, step+" "+state+" ["+strings.Join(f.transcript(), ",")+"]")
	}
	build := f.svc.newRunner
	f.svc.newRunner = func(spec RunnerSpec) (agent.TurnExecutor, error) {
		observe("build")
		return build(spec)
	}
	var effort string
	f.setRunner(func(_ context.Context, in session.AgentTurn, ch chan<- event.Event) error {
		observe("run")
		effort = in.ReasoningEffort
		ch <- event.TextDelta("hi")
		ch <- event.Done()
		return nil
	})
	var out Outcome
	admitted := f.admit(Request{
		Session:         f.sess,
		MaxSteps:        7,
		ReasoningEffort: " high ",
		Prepare: func(context.Context) (Message, error) {
			observe("prepare")
			return Message{Text: "hello", Mode: session.AgentModeCstack}, nil
		},
		Settle: func(_ context.Context, o Outcome) error {
			observe("settle")
			out = o
			return o.Err
		},
	})
	assertEqual(t, "events after admission", f.lifecycle(), []event.Kind{event.KindRunStarted})

	watch, err := f.svc.Watch(t.Context(), f.sess.ID)
	if err != nil {
		t.Fatal(err)
	}
	defer watch.Close()
	var seen []event.Kind
	if err := admitted.Run(func(ev event.Event) {
		seen = append(seen, ev.Kind)
		if ev.Kind == event.KindDone {
			observe("done")
			assertEqual(t, "events before done", f.lifecycle(), []event.Kind{event.KindRunFinished})
		}
	}); err != nil {
		t.Fatal(err)
	}

	assertEqual(t, "steps", steps, []string{
		"prepare held []",
		"build held []",
		"run held [user: hello]",
		"settle held [user: hello]",
		"done idle [user: hello]",
	})
	assertEqual(t, "observed", seen, []event.Kind{event.KindTextDelta, event.KindDone})
	var watched []event.Kind
	for ev := range watch.Events {
		watched = append(watched, ev.Kind)
	}
	assertEqual(t, "watched", watched, []event.Kind{event.KindTextDelta, event.KindDone})
	assertEqual(t, "effort", effort, "high")
	assertEqual(t, "streamed", out.Streamed, "hi")
	if out.MessageID == "" {
		t.Fatal("outcome has no message id")
	}
	spec := f.built()[0]
	if spec.Mode != session.AgentModeCstack || spec.MaxSteps != 7 || spec.WorkspacePath == "" {
		t.Fatalf("runner spec = %+v", spec)
	}
}

func TestStartFailuresReleaseTheLease(t *testing.T) {
	t.Parallel()
	boom := errors.New("boom")
	for _, tc := range []struct {
		name  string
		stage Stage
		setup func(f *fixture, req *Request)
	}{
		{"prepare", StagePrepare, func(_ *fixture, req *Request) {
			req.Prepare = func(context.Context) (Message, error) { return Message{}, boom }
		}},
		{"runner", StageRunner, func(f *fixture, _ *Request) { f.failBuild(boom) }},
		{"append", StageAppend, func(f *fixture, _ *Request) {
			f.exec(`CREATE TRIGGER no_insert BEFORE INSERT ON messages BEGIN SELECT RAISE(ABORT, 'boom'); END`)
		}},
		{"lease", StageLease, func(_ *fixture, req *Request) { req.Session.ID = "missing" }},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f := newFixture(t)
			req := f.request("hello")
			tc.setup(f, &req)
			sub, err := f.svc.Submit(t.Context(), req)
			if sub.Turn != nil || StageOf(err) != tc.stage {
				t.Fatalf("Submit() = %+v, %v (stage %q); want stage %q", sub, err, StageOf(err), tc.stage)
			}
			if tc.stage != StageLease && !strings.Contains(err.Error(), "boom") {
				t.Fatalf("error = %v, want the cause", err)
			}
			if f.svc.Running(f.sess.ID) {
				t.Fatal("lease still held")
			}
			assertEqual(t, "transcript", f.transcript(), []string{})
			assertEqual(t, "events", f.lifecycle(), []event.Kind(nil))
		})
	}
}

func TestCloseAbandonsAdmittedTurn(t *testing.T) {
	t.Parallel()
	f := newFixture(t)
	admitted := f.admit(f.request("hello"))
	admitted.Close()
	admitted.Close()
	if f.svc.Running(f.sess.ID) {
		t.Fatal("lease still held")
	}
	assertEqual(t, "events", f.lifecycle(), runPair)
}

func TestFailuresAreRecordedOnce(t *testing.T) {
	t.Parallel()
	interrupted := "Response interrupted. Send the message again to continue."
	for _, tc := range []struct {
		name   string
		emit   []event.Event
		err    error
		stored []string
		seen   []string
	}{
		{"returned error", nil, errors.New("provider down"), []string{"error: provider down"}, []string{"provider down"}},
		{"cancellation", nil, context.Canceled, []string{"error: " + interrupted}, []string{interrupted}},
		{"event then error", []event.Event{event.Errorf("context canceled", "llm")}, context.Canceled,
			[]string{"error: " + interrupted}, []string{interrupted}},
		{"two events", []event.Event{event.Errorf("one", "db"), event.Errorf("two", "db")}, nil,
			[]string{"error: one"}, []string{"one", "two"}},
	} {
		for _, kind := range []Kind{Chat, Delegated, Autonomy, Inbox} {
			t.Run(tc.name, func(t *testing.T) {
				f := newFixture(t)
				f.setRunner(func(_ context.Context, _ session.AgentTurn, ch chan<- event.Event) error {
					for _, ev := range tc.emit {
						ch <- ev
					}
					return tc.err
				})
				req := f.request("hello")
				req.Kind = kind
				got, err := collect(f.admit(req))
				if !errors.Is(err, tc.err) {
					t.Fatalf("Run() error = %v, want %v", err, tc.err)
				}
				assertEqual(t, "transcript", f.transcript(), append([]string{"user: hello"}, tc.stored...))
				var seen []string
				for _, ev := range got[:len(got)-1] {
					seen = append(seen, ev.Message)
				}
				assertEqual(t, "error events", seen, tc.seen)
				assertEqual(t, "last event", got[len(got)-1].Kind, event.KindDone)
			})
		}
	}
}

func TestCancelStopsTurnAndRecordsInterruption(t *testing.T) {
	t.Parallel()
	f := newFixture(t)
	if f.svc.Cancel(f.sess.ID) {
		t.Fatal("Cancel() found a run on an idle session")
	}
	started := make(chan struct{})
	f.setRunner(func(ctx context.Context, _ session.AgentTurn, _ chan<- event.Event) error {
		close(started)
		<-ctx.Done()
		return ctx.Err()
	})
	done := make(chan error, 1)
	go func() { done <- f.svc.Run(context.Background(), f.request("hello")) }()
	<-started
	if !f.svc.Cancel(f.sess.ID) {
		t.Fatal("Cancel() = false")
	}
	if err := <-done; !errors.Is(err, context.Canceled) {
		t.Fatalf("Run() error = %v", err)
	}
	assertEqual(t, "transcript", f.transcript(), []string{"user: hello", "error: Response interrupted. Send the message again to continue."})
}

func TestJobHeartbeatAndRelease(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		name string
		kind Kind
		want string
	}{
		{"chat releases", Chat, jobs.StatusTodo},
		{"delegated releases", Delegated, jobs.StatusTodo},
		{"autonomy keeps", Autonomy, jobs.StatusOngoing},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f := newFixture(t)
			id := f.claimJob()
			f.exec(`UPDATE jobs SET lease_expires_at = 1 WHERE id = ?`, id)
			f.setRunner(func(context.Context, session.AgentTurn, chan<- event.Event) error {
				if lease := f.job(id).LeaseExpiresAt; lease == nil || *lease < time.Now().UnixMilli() {
					t.Errorf("job lease = %v, want it extended before the run", lease)
				}
				return errors.New("boom")
			})
			req := f.request("hello")
			req.Kind = tc.kind
			_ = f.svc.Run(t.Context(), req)
			assertEqual(t, "job status", f.job(id).Status, tc.want)
		})
	}
}

func TestInboxTurnIsSilent(t *testing.T) {
	t.Parallel()
	f := newFixture(t)
	f.setRunner(func(_ context.Context, _ session.AgentTurn, ch chan<- event.Event) error {
		ch <- event.TextDelta("quiet")
		return nil
	})
	req := f.request("hello")
	req.Kind = Inbox
	admitted := f.admit(req)
	if f.svc.stream.Current(f.sess.ID, admitted.hold.lease.RunID()) {
		t.Fatal("inbox turn opened an event stream")
	}
	if err := admitted.Run(nil); err != nil {
		t.Fatal(err)
	}
	assertEqual(t, "events", f.lifecycle(), []event.Kind(nil))
	assertEqual(t, "title", f.session().Title, "")
}

func TestRunFinishedSurvivesDeletedSession(t *testing.T) {
	t.Parallel()
	f := newFixture(t)
	req := f.request("hello")
	req.Kind = Autonomy
	req.Settle = func(ctx context.Context, _ Outcome) error { return f.sessions.DeleteSession(ctx, f.sess.ID) }
	if err := f.svc.Run(t.Context(), req); err != nil {
		t.Fatal(err)
	}
	assertEqual(t, "events", f.lifecycle(), runPair)
}

func TestDeletedChatEndsWithoutRunFinished(t *testing.T) {
	t.Parallel()
	for _, kind := range []Kind{Chat, Delegated} {
		f := newFixture(t)
		req := f.request("hello")
		req.Kind = kind
		admitted := f.admit(req)
		watch, err := f.svc.Watch(t.Context(), f.sess.ID)
		if err != nil {
			t.Fatal(err)
		}
		defer watch.Close()
		if err := f.sessions.DeleteSession(t.Context(), f.sess.ID); err != nil {
			t.Fatal(err)
		}
		got, err := collect(admitted)
		if err != nil {
			t.Fatal(err)
		}
		assertEqual(t, "events", f.lifecycle(), []event.Kind{event.KindRunStarted})
		assertEqual(t, "observed", got[len(got)-1].Kind, event.KindDone)
		var last event.Kind
		for ev := range watch.Events {
			last = ev.Kind
		}
		assertEqual(t, "watched", last, event.KindDone)
	}
}

func TestPanicReleasesTheLease(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		name  string
		setup func(req *Request)
	}{
		{"prepare", func(req *Request) {
			req.Prepare = func(context.Context) (Message, error) { panic("boom") }
		}},
		{"settle", func(req *Request) {
			req.Settle = func(context.Context, Outcome) error { panic("boom") }
		}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f := newFixture(t)
			req := f.request("hello")
			tc.setup(&req)
			func() {
				defer func() {
					if recover() == nil {
						t.Error("Run() did not panic")
					}
				}()
				_ = f.svc.Run(t.Context(), req)
			}()
			if f.svc.Running(f.sess.ID) {
				t.Fatal("lease still held after a recovered panic")
			}
			f.admit(f.request("again")).Close()
		})
	}
}

func TestDelegatedTurn(t *testing.T) {
	t.Parallel()
	t.Run("mirrors progress", func(t *testing.T) {
		f := newFixture(t)
		f.setRunner(func(_ context.Context, _ session.AgentTurn, ch chan<- event.Event) error {
			ch <- event.TextDelta("hi")
			return nil
		})
		req := f.request("hello")
		req.Kind = Delegated
		if err := f.svc.Run(t.Context(), req); err != nil {
			t.Fatal(err)
		}
		assertEqual(t, "events", f.lifecycle(), []event.Kind{event.KindRunStarted, event.KindTurnStatus, event.KindRunFinished})
	})
	t.Run("reports runner failure as outcome", func(t *testing.T) {
		f := newFixture(t)
		boom := errors.New("no provider")
		f.failBuild(boom)
		req := f.request("hello")
		req.Kind = Delegated
		var settled error
		req.Settle = func(_ context.Context, o Outcome) error { settled = o.Err; return o.Err }
		if err := f.admit(req).Run(nil); !errors.Is(err, boom) || !errors.Is(settled, boom) {
			t.Fatalf("Run() = %v, settled = %v", err, settled)
		}
		assertEqual(t, "transcript", f.transcript(), []string{"user: hello"})
		assertEqual(t, "events", f.lifecycle(), []event.Kind(nil))
		if f.svc.Running(f.sess.ID) {
			t.Fatal("lease still held")
		}
	})
}

func TestTitles(t *testing.T) {
	t.Parallel()
	long := strings.Repeat("界", 90)
	for _, tc := range []struct {
		name string
		kind Kind
		msg  Message
		want string
	}{
		{"text", Chat, Message{Text: "hello"}, "hello"},
		{"display", Chat, Message{Text: "raw", DisplayText: " shown "}, "shown"},
		{"override", Delegated, Message{Text: "A asks: why", Title: "why"}, "why"},
		{"capped", Chat, Message{Text: long}, strings.Repeat("界", 80) + "…"},
		{"image", Chat, Message{Blocks: []session.ContentBlock{{Type: "image", MediaType: "image/png", Data: "AA=="}}}, "Image"},
		{"autonomy", Autonomy, Message{Text: "hello"}, ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f := newFixture(t)
			if err := f.svc.Run(t.Context(), Request{Session: f.sess, Kind: tc.kind, Message: tc.msg}); err != nil {
				t.Fatal(err)
			}
			assertEqual(t, "title", f.session().Title, tc.want)
		})
	}
	t.Run("model refines chat titles only", func(t *testing.T) {
		f := newFixture(t)
		f.svc.titler = func(context.Context, string) (string, error) { return "\"Refined title\"\n", nil }
		if err := f.svc.Run(t.Context(), f.request("hello")); err != nil {
			t.Fatal(err)
		}
		eventually(t, "refined title", func() bool { return f.session().Title == "Refined title" })

		g := newFixture(t)
		g.svc.titler = func(context.Context, string) (string, error) {
			t.Error("delegated turn asked a model for a title")
			return "", nil
		}
		req := g.request("hello")
		req.Kind = Delegated
		if err := g.svc.Run(t.Context(), req); err != nil {
			t.Fatal(err)
		}
	})
}

func TestCompactionExcludesTurns(t *testing.T) {
	t.Parallel()
	f := newFixture(t)
	admitted := f.admit(f.request("hello"))
	if _, _, err := f.svc.StartCompaction(f.sess.ID); !errors.Is(err, ErrBusy) {
		t.Fatalf("StartCompaction() error = %v, want busy", err)
	}
	admitted.Close()
	f.lifecycle()

	_, finish, err := f.svc.StartCompaction(f.sess.ID)
	if err != nil {
		t.Fatal(err)
	}
	if !f.svc.Compacting(f.sess.ID) {
		t.Fatal("Compacting() = false")
	}
	if _, err := f.svc.Submit(t.Context(), f.request("x")); !errors.Is(err, ErrCompacting) {
		t.Fatalf("Submit() error = %v", err)
	}
	if _, err := f.svc.Enqueue(f.sess.ID, Message{Text: "x"}); !errors.Is(err, ErrCompacting) {
		t.Fatalf("Enqueue() error = %v", err)
	}
	finish()
	finish()
	assertEqual(t, "events", f.lifecycle(), []event.Kind(nil))

	_, finish, err = f.svc.StartCompaction(f.sess.ID)
	if err != nil {
		t.Fatal(err)
	}
	req := f.request("waited")
	req.Kind = Delegated
	if sub, err := f.svc.Submit(t.Context(), req); err != nil || sub.QueuedID == "" {
		t.Fatalf("delegated Submit() = %+v, %v; want queued", sub, err)
	}
	finish()
	eventually(t, "delegated input", func() bool { return len(f.transcript()) == 2 })
}

func TestWaitIdle(t *testing.T) {
	t.Parallel()
	f := newFixture(t)
	if err := f.svc.WaitIdle(t.Context(), f.sess.ID); err != nil {
		t.Fatal(err)
	}
	admitted := f.admit(f.request("hello"))
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if err := f.svc.WaitIdle(ctx, f.sess.ID); !errors.Is(err, context.Canceled) {
		t.Fatalf("WaitIdle() with cancelled context = %v", err)
	}
	done := make(chan error, 1)
	go func() { done <- f.svc.WaitIdle(t.Context(), f.sess.ID) }()
	select {
	case <-done:
		t.Fatal("WaitIdle() returned while the turn ran")
	case <-time.After(20 * time.Millisecond):
	}
	admitted.Close()
	if err := <-done; err != nil {
		t.Fatal(err)
	}
}
