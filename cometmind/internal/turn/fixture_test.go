package turn

import (
	"context"
	"database/sql"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"github.com/Cometline/cometline/cometmind/internal/agent"
	"github.com/Cometline/cometline/cometmind/internal/event"
	"github.com/Cometline/cometline/cometmind/internal/jobs"
	"github.com/Cometline/cometline/cometmind/internal/runstate"
	"github.com/Cometline/cometline/cometmind/internal/session"
	"github.com/Cometline/cometline/cometmind/internal/sqlite"
)

type runnerFunc func(ctx context.Context, in session.AgentTurn, ch chan<- event.Event) error

func (f runnerFunc) Run(ctx context.Context, in session.AgentTurn, ch chan<- event.Event) error {
	return f(ctx, in, ch)
}

type fixture struct {
	t        *testing.T
	db       *sql.DB
	svc      *Service
	sessions *session.Service
	leases   *runstate.Service
	jobs     *jobs.Service
	events   *event.Subscription
	sess     session.Session

	mu       sync.Mutex
	specs    []RunnerSpec
	run      runnerFunc
	buildErr error
}

func newFixture(t *testing.T) *fixture {
	t.Helper()
	ctx, cancel := context.WithCancel(context.Background())
	db, err := sqlite.Open(ctx, filepath.Join(t.TempDir(), "turn.db"))
	if err != nil {
		t.Fatal(err)
	}
	f := &fixture{
		t:        t,
		db:       db,
		sessions: session.New(db),
		leases:   runstate.New(db),
		jobs:     jobs.NewService(db, nil, nil),
		run:      func(context.Context, session.AgentTurn, chan<- event.Event) error { return nil },
	}
	hub := event.NewHub()
	f.events = hub.Subscribe()
	f.svc = New(ctx, Deps{
		Sessions: f.sessions,
		Leases:   f.leases,
		Jobs:     f.jobs,
		Events:   hub,
		NewRunner: func(spec RunnerSpec) (agent.TurnExecutor, error) {
			f.mu.Lock()
			defer f.mu.Unlock()
			f.specs = append(f.specs, spec)
			if f.buildErr != nil {
				return nil, f.buildErr
			}
			return f.run, nil
		},
	})
	t.Cleanup(func() {
		cancel()
		f.waitIdle()
		f.events.Close()
		_ = db.Close()
	})
	ws, err := f.sessions.EnsureWorkspace(ctx, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	if f.sess, err = f.sessions.NewSession(ctx, ws.ID, "model", "provider"); err != nil {
		t.Fatal(err)
	}
	return f
}

func (f *fixture) setRunner(run runnerFunc) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.run = run
}

func (f *fixture) failBuild(err error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.buildErr = err
}

func (f *fixture) built() []RunnerSpec {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]RunnerSpec(nil), f.specs...)
}

func (f *fixture) request(text string) Request {
	return Request{Session: f.sess, Message: Message{Text: text}}
}

func (f *fixture) admit(req Request) *Turn {
	f.t.Helper()
	sub, err := f.svc.Submit(context.Background(), req)
	if err != nil || sub.Turn == nil {
		f.t.Fatalf("Submit() = %+v, %v; want an admitted turn", sub, err)
	}
	return sub.Turn
}

func (f *fixture) queue(text string) string {
	f.t.Helper()
	sub, err := f.svc.Submit(context.Background(), f.request(text))
	if err != nil || sub.Turn != nil || sub.QueuedID == "" {
		f.t.Fatalf("Submit(%q) = %+v, %v; want a queued message", text, sub, err)
	}
	return sub.QueuedID
}

func (f *fixture) transcript() []string {
	f.t.Helper()
	items, err := f.sessions.LoadTranscript(context.Background(), f.sess.ID)
	if err != nil {
		f.t.Fatal(err)
	}
	out := []string{}
	for _, item := range items {
		out = append(out, string(item.Kind)+": "+item.Text)
	}
	return out
}

func (f *fixture) session() session.Session {
	f.t.Helper()
	sess, err := f.sessions.GetSession(context.Background(), f.sess.ID)
	if err != nil {
		f.t.Fatal(err)
	}
	return sess
}

// lifecycle drains the runtime events published so far.
func (f *fixture) lifecycle() []event.Kind {
	var kinds []event.Kind
	for {
		select {
		case ev := <-f.events.Events:
			kinds = append(kinds, ev.Kind)
		default:
			return kinds
		}
	}
}

func (f *fixture) exec(query string, args ...any) {
	f.t.Helper()
	if _, err := f.db.Exec(query, args...); err != nil {
		f.t.Fatal(err)
	}
}

func (f *fixture) claimJob() string {
	f.t.Helper()
	ctx := context.Background()
	job, err := f.jobs.Create(ctx, jobs.CreateInput{Description: "work"})
	if err != nil {
		f.t.Fatal(err)
	}
	if _, err := f.jobs.Claim(ctx, job.ID, f.sess.ID); err != nil {
		f.t.Fatal(err)
	}
	return job.ID
}

func (f *fixture) job(id string) jobs.Job {
	f.t.Helper()
	job, err := f.jobs.Get(context.Background(), id)
	if err != nil {
		f.t.Fatal(err)
	}
	return job
}

func (f *fixture) waitIdle() {
	f.t.Helper()
	eventually(f.t, "turns to settle", func() bool {
		f.svc.mu.Lock()
		defer f.svc.mu.Unlock()
		return len(f.svc.active) == 0 && len(f.svc.draining) == 0
	})
}

func eventually(t *testing.T, what string, ok func() bool) {
	t.Helper()
	deadline := time.Now().Add(10 * time.Second)
	for !ok() {
		if time.Now().After(deadline) {
			t.Fatalf("timed out waiting for %s", what)
		}
		time.Sleep(5 * time.Millisecond)
	}
}

func collect(t *Turn) ([]event.Event, error) {
	var got []event.Event
	err := t.Run(func(ev event.Event) { got = append(got, ev) })
	return got, err
}
