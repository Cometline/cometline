package handoff

import (
	"context"
	"database/sql"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"github.com/Cometline/cometline/cometmind/internal/agent"
	"github.com/Cometline/cometline/cometmind/internal/event"
	"github.com/Cometline/cometline/cometmind/internal/runstate"
	"github.com/Cometline/cometline/cometmind/internal/session"
	"github.com/Cometline/cometline/cometmind/internal/sqlite"
	"github.com/Cometline/cometline/cometmind/internal/turn"
)

const preamble = "A persona handoff finished. This is not a user message. Accept it or continue. Do not poll, do not repeat this block, and do not treat the earlier pending result as the answer.\n\n"

// supervisor runs background work and lets a test wait for all of it.
type supervisor struct {
	ctx     context.Context
	cancel  context.CancelFunc
	mu      sync.Mutex
	stopped bool
	active  int
	idle    chan struct{}
}

func newSupervisor() *supervisor {
	ctx, cancel := context.WithCancel(context.Background())
	return &supervisor{ctx: ctx, cancel: cancel}
}

func (s *supervisor) Go(parent context.Context, fn func(context.Context)) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.stopped {
		return false
	}
	ctx, cancel := context.WithCancel(parent)
	unlink := context.AfterFunc(s.ctx, cancel)
	if s.active == 0 {
		s.idle = make(chan struct{})
	}
	s.active++
	go func() {
		defer func() {
			unlink()
			cancel()
			s.mu.Lock()
			defer s.mu.Unlock()
			if s.active--; s.active == 0 {
				close(s.idle)
			}
		}()
		fn(ctx)
	}()
	return true
}

func (s *supervisor) busy() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.active > 0
}

func (s *supervisor) wait() {
	s.mu.Lock()
	idle, busy := s.idle, s.active > 0
	s.mu.Unlock()
	if busy {
		<-idle
	}
}

func (s *supervisor) stop() {
	s.mu.Lock()
	s.stopped = true
	s.mu.Unlock()
	s.cancel()
	s.wait()
}

// run is what one fake turn saw.
type run struct {
	ctx      context.Context
	id       string
	persona  string
	question string // last user message
	nudge    string // nudge that opened the turn
}

type script func(r run) (string, error)

type runnerFunc func(ctx context.Context, in session.AgentTurn, ch chan<- event.Event) error

func (f runnerFunc) Run(ctx context.Context, in session.AgentTurn, ch chan<- event.Event) error {
	return f(ctx, in, ch)
}

type fixture struct {
	t          *testing.T
	db         *sql.DB
	svc        *Service
	turns      *turn.Service
	sessions   *session.Service
	deliveries *supervisor
	followUps  *supervisor
	workspace  string
	minako     session.Session

	mu       sync.Mutex
	script   script
	raw      runnerFunc
	onBuild  func(turn.RunnerSpec) error
	followUp chan run
}

func newFixture(t *testing.T) *fixture {
	t.Helper()
	dir := t.TempDir()
	t.Setenv("COMETMIND_DATA_DIR", dir)
	people := `{"app":{"personas":{"custom":[{"id":"minako","name":"Minako"},{"id":"souma","name":"Souma"}]}}}`
	if err := os.WriteFile(filepath.Join(dir, "cometline-desktop.json"), []byte(people), 0o600); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	db, err := sqlite.Open(ctx, filepath.Join(t.TempDir(), "handoff.db"))
	if err != nil {
		t.Fatal(err)
	}
	f := &fixture{
		t: t, db: db, sessions: session.New(db),
		deliveries: newSupervisor(), followUps: newSupervisor(),
		script:   func(run) (string, error) { return "4", nil },
		followUp: make(chan run, 64),
	}
	f.turns = turn.New(ctx, turn.Deps{
		Sessions: f.sessions, Leases: runstate.New(db), Supervisor: f.followUps,
		NewRunner: func(spec turn.RunnerSpec) (agent.TurnExecutor, error) {
			f.mu.Lock()
			onBuild, raw, play := f.onBuild, f.raw, f.script
			f.mu.Unlock()
			if onBuild != nil {
				if err := onBuild(spec); err != nil {
					return nil, err
				}
			}
			if raw != nil {
				return raw, nil
			}
			return runnerFunc(func(ctx context.Context, in session.AgentTurn, ch chan<- event.Event) error {
				r := run{ctx: ctx, id: in.ID, persona: in.PersonaID, question: f.lastUser(in.ID)}
				if in.OpensWithSteer {
					got, _ := f.turns.Take(ctx, in.ID)
					r.nudge = got.Nudge
					f.followUp <- r
				}
				reply, err := play(r)
				if err != nil || reply == "" {
					return err
				}
				ch <- event.TextDelta(reply)
				_, _, err = f.sessions.AppendAssistantStep(ctx, in.ID, reply, nil, nil, nil)
				return err
			}), nil
		},
	})
	f.svc = f.newService()
	t.Cleanup(func() {
		cancel()
		f.deliveries.stop()
		f.followUps.stop()
		_ = db.Close()
	})
	ws, err := f.sessions.EnsureWorkspace(ctx, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	f.workspace = ws.ID
	f.minako = f.chat("minako")
	return f
}

func (f *fixture) newService() *Service {
	return New(Deps{Sessions: f.sessions, Turns: f.turns, Supervisor: f.deliveries})
}

func (f *fixture) play(s script) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.script = s
}

func (f *fixture) chat(persona string) session.Session {
	f.t.Helper()
	sess, err := f.sessions.NewSessionInSpace(f.t.Context(), f.workspace, "model", "provider", "user", persona)
	if err != nil {
		f.t.Fatal(err)
	}
	return sess
}

func (f *fixture) ask(from session.Session, req Request) Card {
	f.t.Helper()
	card, err := f.svc.Ask(f.t.Context(), from.ID, req)
	if err != nil {
		f.t.Fatalf("Ask(%+v) error = %v", req, err)
	}
	if card.HandoffID == "" || card.SessionID == "" || card.Status != "pending" {
		f.t.Fatalf("card = %+v, want a pending card", card)
	}
	return card
}

func (f *fixture) askSouma(text string) Card {
	f.t.Helper()
	return f.ask(f.minako, Request{ToPersonaID: "souma", Text: text})
}

// settle waits for every delivery and follow-up started so far.
func (f *fixture) settle() {
	f.t.Helper()
	done := make(chan struct{})
	go func() {
		for f.deliveries.busy() || f.followUps.busy() {
			f.deliveries.wait()
			f.followUps.wait()
		}
		close(done)
	}()
	recv(f.t, done)
}

func (f *fixture) nextFollowUp() run {
	f.t.Helper()
	return recv(f.t, f.followUp)
}

// hold occupies a session with a turn that never consumes its queue.
func (f *fixture) hold(sess session.Session) func() {
	f.t.Helper()
	sub, err := f.turns.Submit(f.t.Context(), turn.Request{Session: sess, Message: turn.Message{Text: "hold"}})
	if err != nil || sub.Turn == nil {
		f.t.Fatalf("Submit() = %+v, %v", sub, err)
	}
	f.t.Cleanup(sub.Turn.Close)
	return sub.Turn.Close
}

func (f *fixture) take(sessionID string) agent.SteerConsumption {
	f.t.Helper()
	got, err := f.turns.Take(f.t.Context(), sessionID)
	if err != nil || !got.Applied {
		f.t.Fatalf("Take() = %+v, %v", got, err)
	}
	return got
}

func (f *fixture) answer(sessionID, text string) {
	f.t.Helper()
	if _, _, err := f.sessions.AppendAssistantStep(f.t.Context(), sessionID, text, nil, nil, nil); err != nil {
		f.t.Fatal(err)
	}
}

func (f *fixture) rows(sessionID, role string) []string {
	f.t.Helper()
	rows, err := f.sessions.ListMessageRows(context.Background(), sessionID)
	if err != nil {
		f.t.Fatal(err)
	}
	var out []string
	for _, row := range rows {
		if row.Role == role {
			out = append(out, session.DisplayTextFromStoredContent(row.Content))
		}
	}
	return out
}

func (f *fixture) lastUser(sessionID string) string {
	rows, _ := f.sessions.ListMessageRows(context.Background(), sessionID)
	for i := len(rows) - 1; i >= 0; i-- {
		if rows[i].Role == "user" {
			return session.DisplayTextFromStoredContent(rows[i].Content)
		}
	}
	return ""
}

func (f *fixture) session(id string) session.Session {
	f.t.Helper()
	sess, err := f.sessions.GetSession(f.t.Context(), id)
	if err != nil {
		f.t.Fatal(err)
	}
	return sess
}

func (f *fixture) wantMarker(sessionID, marker string) {
	f.t.Helper()
	rows := f.rows(sessionID, "system")
	for _, row := range rows {
		if row == marker {
			return
		}
	}
	f.t.Fatalf("system rows = %q, want %q", rows, marker)
}

func replyMarker(card Card, persona, status string) string {
	return `cometmind:handoff-reply:v1 {"handoff_id":"` + card.HandoffID + `","persona_id":"` + persona +
		`","session_id":"` + card.SessionID + `","status":"` + status + `"}`
}

func wantNudge(t *testing.T, got, targetID, status, detail string) {
	t.Helper()
	want := preamble + "session_id: " + targetID + "\nstatus: " + status + "\n" + detail
	if got != want {
		t.Fatalf("nudge = %q, want %q", got, want)
	}
}

func recv[T any](t *testing.T, ch <-chan T) T {
	t.Helper()
	select {
	case v := <-ch:
		return v
	case <-time.After(10 * time.Second):
		t.Fatal("timed out")
		panic("unreachable")
	}
}
