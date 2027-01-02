package turnreview

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"sync"
	"testing"
	"time"

	cometsdk "github.com/Cometline/cometline/comet-sdk"
	"github.com/Cometline/cometline/cometmind/internal/config"
	"github.com/Cometline/cometline/cometmind/internal/db"
	"github.com/Cometline/cometline/cometmind/internal/event"
	"github.com/Cometline/cometline/cometmind/internal/hiddenchild"
	"github.com/Cometline/cometline/cometmind/internal/session"
	"github.com/Cometline/cometline/cometmind/internal/tools"
	_ "modernc.org/sqlite"
)

// inlineSupervisor runs work before Go returns, so a test can assert right
// after TurnFinished.
type inlineSupervisor struct{}

func (inlineSupervisor) Go(parent context.Context, fn func(context.Context)) bool {
	fn(parent)
	return true
}

// firstAsyncSupervisor runs the first call in the background and later calls
// inline, so a test knows a later turn has been queued when TurnFinished returns.
type firstAsyncSupervisor struct {
	ctx     context.Context
	cancel  context.CancelFunc
	wg      sync.WaitGroup
	started bool
}

func (a *firstAsyncSupervisor) Go(_ context.Context, fn func(context.Context)) bool {
	if a.started {
		fn(a.ctx)
		return true
	}
	a.started = true
	a.wg.Go(func() { fn(a.ctx) })
	return true
}

func (a *firstAsyncSupervisor) stop() {
	a.cancel()
	a.wg.Wait()
}

type childRun struct {
	child        session.Session
	registry     *tools.Registry
	maxSteps     int
	systemPrompt string
	prompt       string
}

type fixture struct {
	t        *testing.T
	ctx      context.Context
	sessions *session.Service
	ws       session.Workspace
	svc      *Service
	events   <-chan event.Event
	now      time.Time

	mu   sync.Mutex
	runs []childRun
	// onRun replaces the default no-op child.
	onRun func(context.Context, childRun) error
}

func newFixture(t *testing.T) *fixture {
	t.Helper()
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("COMETMIND_DATA_DIR", home)
	conn, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	conn.SetMaxOpenConns(1)
	t.Cleanup(func() { _ = conn.Close() })
	ctx := context.Background()
	if err := db.EnsureSchema(ctx, conn); err != nil {
		t.Fatal(err)
	}
	f := &fixture{t: t, ctx: ctx, sessions: session.New(conn), now: time.Date(2026, 10, 8, 12, 0, 0, 0, time.UTC)}
	f.ws, err = f.sessions.EnsureWorkspace(ctx, t.TempDir())
	f.must(err)
	hub := event.NewHub()
	sub := hub.Subscribe()
	t.Cleanup(sub.Close)
	f.events = sub.Events
	f.svc = New(Deps{
		Config: &config.Config{Memory: config.MemoryConfig{
			ExtractionProvider: "extract-provider",
			ExtractionModel:    "extract-model",
		}},
		Sessions:   f.sessions,
		Children:   hiddenchild.New(f.sessions, f.run),
		Supervisor: inlineSupervisor{},
		Events:     hub,
	})
	f.svc.now = func() time.Time { return f.now }
	return f
}

func (f *fixture) must(err error) {
	f.t.Helper()
	if err != nil {
		f.t.Fatal(err)
	}
}

func (f *fixture) run(ctx context.Context, child session.Session, registry *tools.Registry, steps int, system string) error {
	rows, err := f.sessions.ListMessageRows(f.ctx, child.ID)
	if err != nil {
		return err
	}
	r := childRun{child: child, registry: registry, maxSteps: steps, systemPrompt: system}
	for _, row := range rows {
		if row.Role == "user" {
			r.prompt = session.DisplayTextFromStoredContent(row.Content)
		}
	}
	f.mu.Lock()
	f.runs = append(f.runs, r)
	f.mu.Unlock()
	if f.onRun != nil {
		return f.onRun(ctx, r)
	}
	return nil
}

func (f *fixture) session(origin string) session.Session {
	f.t.Helper()
	sess, err := f.sessions.NewSessionInSpace(f.ctx, f.ws.ID, "chat-model", "chat-provider", origin, "")
	f.must(err)
	return sess
}

// seeded returns a user session with one tool-calling turn and preset counters.
func (f *fixture) seeded(text string, turns, iterations int64) session.Session {
	f.t.Helper()
	sess := f.session("user")
	f.turn(sess.ID, text, 1)
	f.counters(sess.ID, turns, iterations)
	return sess
}

func (f *fixture) counters(id string, turns, iterations int64) {
	f.t.Helper()
	f.must(f.sessions.SetSkillReviewCounter(f.ctx, id, turns, 1))
	f.must(f.sessions.SetSkillReviewToolIterations(f.ctx, id, iterations))
}

func (f *fixture) get(id string) session.Session {
	f.t.Helper()
	sess, err := f.sessions.GetSession(f.ctx, id)
	f.must(err)
	return sess
}

// turn appends a user message and one assistant step with n tool calls.
func (f *fixture) turn(id, text string, n int) {
	f.t.Helper()
	_, err := f.sessions.AppendUserMessage(f.ctx, id, text)
	f.must(err)
	calls := make([]cometsdk.ToolCallBlock, n)
	for i := range calls {
		calls[i] = cometsdk.ToolCallBlock{ID: fmt.Sprintf("%s-%d", text, i), Name: "edit_file", Input: json.RawMessage(`{"path":"src/main.go"}`)}
	}
	f.must(f.step(id, false, calls...))
}

func (f *fixture) step(id string, failed bool, calls ...cometsdk.ToolCallBlock) error {
	_, ids, err := f.sessions.AppendAssistantStep(f.ctx, id, "noted", nil, calls, nil)
	if err != nil {
		return err
	}
	for _, callID := range ids {
		if _, err := f.sessions.AppendToolResultMessage(f.ctx, id, callID, "ok", failed); err != nil {
			return err
		}
	}
	return nil
}

func (f *fixture) event() event.Event {
	f.t.Helper()
	select {
	case ev := <-f.events:
		return ev
	case <-time.After(2 * time.Second):
		f.t.Fatal("missing review event")
		return event.Event{}
	}
}

func (f *fixture) assertDeleted(id string) {
	f.t.Helper()
	if _, err := f.sessions.GetSession(f.ctx, id); !errors.Is(err, session.ErrSessionNotFound) {
		f.t.Fatalf("child still exists: %v", err)
	}
}

func call(tool, args string) cometsdk.ToolCallBlock {
	return cometsdk.ToolCallBlock{ID: "c1", Name: tool, Input: json.RawMessage(args)}
}

func waitFor(t *testing.T, ch <-chan struct{}, what string) {
	t.Helper()
	select {
	case <-ch:
	case <-time.After(5 * time.Second):
		t.Fatalf("timed out waiting for %s", what)
	}
}

func TestSkillPromptActsOnClassLessons(t *testing.T) {
	got := systemPrompt(true, false)
	for _, want := range []string{"Be active", "overwrite=true", "not self-improvement", "never found a working method", "class of task"} {
		if !strings.Contains(got, want) {
			t.Errorf("prompt missing %q", want)
		}
	}
	for _, banned := range []string{
		"only when it was demonstrated and verified",
		"If there is no complete verified workflow, do not call write_skill",
	} {
		if strings.Contains(got, banned) {
			t.Errorf("prompt still defaults to skipping: %q", banned)
		}
	}
	if strings.Contains(got, "@runtime/wiki/") {
		t.Fatal("skill-only prompt includes the wiki job")
	}
}

func TestReviewRunsNarrowChildAndPublishesSkillWrites(t *testing.T) {
	f := newFixture(t)
	parent := f.seeded("ship the change", 0, 9)
	content := "---\nname: ship-checklist\ndescription: Ship a reviewed change\n---\n\n# Steps\n"
	raw, err := json.Marshal(map[string]any{"name": "ship-checklist", "content": content})
	f.must(err)
	f.onRun = func(_ context.Context, r childRun) error {
		if err := f.step(r.child.ID, true, call("write_skill", `{"name":"rejected","content":"x"}`)); err != nil {
			return err
		}
		return f.step(r.child.ID, false, call("write_skill", string(raw)))
	}

	f.svc.TurnFinished(parent.ID)

	if len(f.runs) != 1 {
		t.Fatalf("runs = %d, want 1", len(f.runs))
	}
	r := f.runs[0]
	if r.maxSteps != 30 || r.systemPrompt == "" {
		t.Errorf("max steps = %d, system prompt = %q", r.maxSteps, r.systemPrompt)
	}
	if r.child.ParentSessionID != parent.ID || r.child.Origin != "user" || r.child.SubagentKind != "skill_review" {
		t.Errorf("child = %+v", r.child)
	}
	if r.child.ModelID != "extract-model" || r.child.ProviderID != "extract-provider" {
		t.Errorf("child model = %s/%s", r.child.ProviderID, r.child.ModelID)
	}
	for _, name := range []string{"read_file", "load_skill", "write_skill", "write_file", "web_fetch"} {
		if !r.registry.Has(name) {
			t.Errorf("registry missing %s", name)
		}
	}
	for _, name := range []string{"run_command", "write_skill_draft", "promote_skill_draft", "web_search", "spawn_general_agent"} {
		if r.registry.Has(name) {
			t.Errorf("registry has %s", name)
		}
	}
	f.assertDeleted(r.child.ID)
	updated := f.get(parent.ID)
	if updated.SkillReviewToolIterations != 0 || updated.SkillReviewCountResetAt != f.now.UnixMilli() {
		t.Fatalf("iterations = %d window = %d", updated.SkillReviewToolIterations, updated.SkillReviewCountResetAt)
	}
	ev := f.event()
	if ev.Kind != event.KindSkillReviewUpdated || len(ev.SkillReviews) != 1 || ev.SkillReviews[0].Name != "ship-checklist" {
		t.Fatalf("event = %+v", ev)
	}
}

func TestWikiReviewStartsBesideSkillReview(t *testing.T) {
	f := newFixture(t)
	parent := f.seeded("ship the change", 9, 9)
	f.must(f.step(parent.ID, false, call("web_fetch", `{"url":"https://example.com"}`)))
	f.onRun = func(_ context.Context, r childRun) error {
		if err := f.step(r.child.ID, false, call("write_file", `{"path":"@runtime/wiki/index.md","content":"# Index\n"}`)); err != nil {
			return err
		}
		// Writes made before a failure are still reported.
		return errors.New("stream broke")
	}

	f.svc.TurnFinished(parent.ID)

	if len(f.runs) != 1 {
		t.Fatalf("runs = %d, want 1", len(f.runs))
	}
	r := f.runs[0]
	if !strings.Contains(r.systemPrompt, "write_skill") || !strings.Contains(r.systemPrompt, "@runtime/wiki/") {
		t.Fatal("combined review prompt does not cover both jobs")
	}
	f.assertDeleted(r.child.ID)
	ev := f.event()
	if ev.Kind != event.KindWikiReviewUpdated || len(ev.WikiPaths) != 1 || ev.WikiPaths[0] != "@runtime/wiki/index.md" {
		t.Fatalf("event = %+v", ev)
	}
}

func TestReviewThresholds(t *testing.T) {
	tests := []struct {
		name              string
		turns, iterations int64
		skills, wiki      bool
	}{
		{name: "ninth of each does not start", turns: 8, iterations: 8},
		{name: "tenth tool iteration reviews skills", iterations: 9, skills: true},
		{name: "tenth user turn reviews wiki", turns: 9, wiki: true},
		{name: "both", turns: 9, iterations: 9, skills: true, wiki: true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			f := newFixture(t)
			parent := f.session("user")
			f.turn(parent.ID, "earlier turn", 0)
			f.turn(parent.ID, "latest turn", 1)
			f.counters(parent.ID, tt.turns, tt.iterations)

			f.svc.TurnFinished(parent.ID)

			if !tt.skills && !tt.wiki {
				if len(f.runs) != 0 {
					t.Fatalf("runs = %d, want 0", len(f.runs))
				}
				return
			}
			if len(f.runs) != 1 {
				t.Fatalf("runs = %d, want 1", len(f.runs))
			}
			r := f.runs[0]
			if strings.Contains(r.systemPrompt, "Skill job:") != tt.skills || strings.Contains(r.systemPrompt, "Wiki job:") != tt.wiki {
				t.Fatalf("system prompt = %q", r.systemPrompt)
			}
			if !strings.Contains(r.prompt, "latest turn") || strings.Contains(r.prompt, "earlier turn") != tt.skills {
				t.Fatalf("transcript window = %q", r.prompt)
			}
		})
	}
}

func TestReviewIgnoresNonUserAndChildSessions(t *testing.T) {
	f := newFixture(t)
	child, err := f.sessions.NewChildSession(f.ctx, f.session("user"), "research", "general")
	f.must(err)
	for _, sess := range []session.Session{child, f.session("autonomy"), f.session("inbox")} {
		f.turn(sess.ID, "work", 1)
		f.counters(sess.ID, 9, 9)
		f.svc.TurnFinished(sess.ID)
		if got := f.get(sess.ID); got.SkillReviewMutatingCount != 9 || got.SkillReviewToolIterations != 9 {
			t.Errorf("%s/%s counters = %d/%d, want untouched", sess.Origin, sess.SubagentKind, got.SkillReviewMutatingCount, got.SkillReviewToolIterations)
		}
	}
	f.svc.TurnFinished("")
	if len(f.runs) != 0 {
		t.Fatalf("runs = %d, want 0", len(f.runs))
	}
}

func TestReviewUsesDefaultModelWhenExtractionUnpinned(t *testing.T) {
	f := newFixture(t)
	f.svc.cfg = &config.Config{DefaultProviderID: "chat-provider", DefaultModelID: "chat-model"}
	f.svc.TurnFinished(f.seeded("ship the change", 0, 9).ID)
	if len(f.runs) != 1 || f.runs[0].child.ProviderID != "chat-provider" || f.runs[0].child.ModelID != "chat-model" {
		t.Fatalf("runs = %+v, want default chat-provider/chat-model", f.runs)
	}
}

func TestReviewSkipsWithoutAnyModel(t *testing.T) {
	f := newFixture(t)
	f.svc.cfg = &config.Config{}
	parent := f.seeded("ship the change", 9, 9)
	f.svc.TurnFinished(parent.ID)
	if len(f.runs) != 0 {
		t.Fatalf("review started without a model, runs = %d", len(f.runs))
	}
	got := f.get(parent.ID)
	if got.SkillReviewCountResetAt != 1 || got.SkillReviewMutatingCount != 10 || got.SkillReviewToolIterations != 10 {
		t.Fatalf("window = %d turns = %d iterations = %d, want 1/10/10", got.SkillReviewCountResetAt, got.SkillReviewMutatingCount, got.SkillReviewToolIterations)
	}
}

func TestCountersStartOnceAcrossTurns(t *testing.T) {
	f := newFixture(t)
	parent := f.session("user")
	finish := func(text string, calls int) session.Session {
		f.turn(parent.ID, text, calls)
		f.svc.TurnFinished(parent.ID)
		return f.get(parent.ID)
	}
	var mid session.Session
	for i := 1; i <= 9; i++ {
		mid = finish(fmt.Sprintf("turn-%d.", i), 2)
	}
	if len(f.runs) != 0 || mid.SkillReviewToolIterations != 9 {
		t.Fatalf("runs = %d iterations = %d, want 0 runs and 9 iterations", len(f.runs), mid.SkillReviewToolIterations)
	}
	chatOnly := finish("turn-10.", 0)
	if len(f.runs) != 1 {
		t.Fatalf("runs = %d, want 1 wiki-only review on the tenth user turn", len(f.runs))
	}
	if chatOnly.SkillReviewToolIterations != 9 || chatOnly.SkillReviewCountResetAt != 0 || chatOnly.SkillReviewMutatingCount != 0 {
		t.Fatalf("after wiki review: iterations=%d window=%d turns=%d", chatOnly.SkillReviewToolIterations, chatOnly.SkillReviewCountResetAt, chatOnly.SkillReviewMutatingCount)
	}
	reset := finish("turn-11.", 1)
	if len(f.runs) != 2 {
		t.Fatalf("runs = %d, want 2", len(f.runs))
	}
	if reset.SkillReviewToolIterations != 0 || reset.SkillReviewMutatingCount != 1 {
		t.Fatalf("after skill review: iterations=%d turns=%d", reset.SkillReviewToolIterations, reset.SkillReviewMutatingCount)
	}
	if p := f.runs[1].prompt; !strings.Contains(p, "turn-1.") || !strings.Contains(p, "turn-11.") {
		t.Fatalf("window = %q", p)
	}
}

func TestReviewCoalescesWhileRunning(t *testing.T) {
	f := newFixture(t)
	first := f.seeded("first review", 9, 9)
	second := f.seeded("second review", 9, 9)
	third := f.seeded("third review", 9, 9)
	started, release, done := make(chan struct{}), make(chan struct{}), make(chan struct{})
	f.onRun = func(_ context.Context, r childRun) error {
		if r.child.ParentSessionID == first.ID {
			close(started)
			<-release
		}
		return nil
	}
	go func() {
		defer close(done)
		f.svc.TurnFinished(first.ID)
	}()
	waitFor(t, started, "first review")
	f.svc.TurnFinished(second.ID)
	f.svc.TurnFinished(third.ID)
	close(release)
	waitFor(t, done, "queue drain")

	if len(f.runs) != 2 || f.runs[0].child.ParentSessionID != first.ID || f.runs[1].child.ParentSessionID != third.ID {
		t.Fatalf("runs = %+v, want first then third", f.runs)
	}
	if got := f.get(second.ID); got.SkillReviewToolIterations != 10 {
		t.Fatalf("replaced review lost its counter: %d", got.SkillReviewToolIterations)
	}
	// The queue is idle again and accepts new work.
	f.svc.TurnFinished(second.ID)
	if len(f.runs) != 3 {
		t.Fatalf("runs after drain = %d, want 3", len(f.runs))
	}
}

func TestShutdownCancelsReviewAndDropsPending(t *testing.T) {
	f := newFixture(t)
	ctx, cancel := context.WithCancel(context.Background())
	sup := &firstAsyncSupervisor{ctx: ctx, cancel: cancel}
	t.Cleanup(sup.stop)
	f.svc.supervisor = sup
	first := f.seeded("first review", 9, 9)
	second := f.seeded("second review", 9, 9)
	started := make(chan struct{})
	f.onRun = func(ctx context.Context, _ childRun) error {
		close(started)
		<-ctx.Done()
		return ctx.Err()
	}
	f.svc.TurnFinished(first.ID)
	waitFor(t, started, "first review")
	f.svc.TurnFinished(second.ID)

	stopped := make(chan struct{})
	go func() {
		sup.stop()
		close(stopped)
	}()
	waitFor(t, stopped, "shutdown")

	if len(f.runs) != 1 {
		t.Fatalf("runs = %d, want 1", len(f.runs))
	}
	f.assertDeleted(f.runs[0].child.ID)
	if got := f.get(second.ID); got.SkillReviewToolIterations != 10 {
		t.Fatalf("dropped review lost its counter: %d", got.SkillReviewToolIterations)
	}
}

func TestForkSessionStartsCountersAtZero(t *testing.T) {
	f := newFixture(t)
	parent := f.session("user")
	f.counters(parent.ID, 9, 4)
	forked, err := f.sessions.ForkSession(f.ctx, parent.ID, f.ws.Path)
	f.must(err)
	if forked.SkillReviewMutatingCount != 0 || forked.SkillReviewToolIterations != 0 {
		t.Fatalf("forked counters = %d/%d", forked.SkillReviewMutatingCount, forked.SkillReviewToolIterations)
	}
	if forked.SkillReviewCountResetAt == 0 {
		t.Fatal("forked window was not reset")
	}
}

func TestToolCallingIterationsCountStepsNotCalls(t *testing.T) {
	rows := []db.Message{{ID: "a1", Role: "assistant"}, {ID: "a2", Role: "assistant"}, {ID: "a3", Role: "assistant"}}
	calls := []db.ToolCall{
		{ID: "c1", MessageID: "a1", ToolName: "read_file"},
		{ID: "c2", MessageID: "a1", ToolName: "grep"},
		{ID: "c3", MessageID: "a2", ToolName: "edit_file"},
	}
	if got := toolCallingIterations(calls, rows); got != 2 {
		t.Fatalf("iterations = %d, want 2", got)
	}
	if got := toolCallingIterations(nil, rows); got != 0 {
		t.Fatalf("empty iterations = %d", got)
	}
}
