package runtime

import (
	"context"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/Cometline/cometline/cometmind/internal/agent"
	"github.com/Cometline/cometline/cometmind/internal/paths"
	"github.com/Cometline/cometline/cometmind/internal/session"
	"github.com/Cometline/cometline/cometmind/internal/sqlite"
	"github.com/Cometline/cometline/cometmind/internal/turn"
)

func TestStartTurnsWiresRunnersToTheQueue(t *testing.T) {
	ctx := t.Context()
	t.Setenv("HOME", t.TempDir())
	t.Setenv("ANTHROPIC_API_KEY", "test-key")
	rt, err := New(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer rt.Close()
	ws, err := rt.WorkspaceForCommand(ctx, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	sess, err := rt.Sessions.NewSession(ctx, ws.ID, rt.Config.DefaultModelID, rt.Config.DefaultProviderID)
	if err != nil {
		t.Fatal(err)
	}

	turns := rt.StartTurns(ctx)
	if rt.StartTurns(ctx) != turns {
		t.Fatal("StartTurns() created a second service")
	}
	sub, err := turns.Submit(ctx, turn.Request{Session: sess, Kind: turn.Autonomy, Message: turn.Message{Text: "one"}})
	if err != nil || sub.Turn == nil {
		t.Fatalf("Submit() = %+v, %v", sub, err)
	}
	defer sub.Turn.Close()
	if !rt.isRunning(sess.ID) {
		t.Fatal("runtime does not see the running turn")
	}
	if _, err := turns.Enqueue(sess.ID, turn.Message{Text: "two"}); err != nil {
		t.Fatal(err)
	}

	build := func(kind turn.Kind) *agent.Runner {
		exec, err := rt.turnRunner(turn.RunnerSpec{Session: sess, WorkspacePath: ws.Path, Mode: session.AgentModeAuto, MaxSteps: 5, Kind: kind})
		if err != nil {
			t.Fatal(err)
		}
		return exec.(*agent.Runner)
	}
	runner := build(turn.Autonomy)
	if runner.MaxSteps != 5 || !runner.HasSteer(sess.ID) {
		t.Fatalf("runner max steps = %d, want 5 and a queued message", runner.MaxSteps)
	}
	if got, err := runner.ConsumeSteer(ctx, sess.ID); err != nil || !got.Applied {
		t.Fatalf("ConsumeSteer() = %+v, %v", got, err)
	}
	inbox := build(turn.Inbox)
	if inbox.MaxSteps != 5 || inbox.Registry == nil || !strings.Contains(inbox.SystemPrompt, "inbox note") {
		t.Fatalf("inbox runner = %+v", inbox)
	}
}

func TestTurnsNotifyReviewService(t *testing.T) {
	ctx := context.Background()
	rt, ws := modelRuntime(t, func(*http.Request, string) string { return stopStream })
	turns := rt.StartTurns(ctx)
	sess := dueSession(t, rt, ws, "seed")
	if err := rt.Sessions.SetSkillReviewCounter(ctx, sess.ID, 0, 0); err != nil {
		t.Fatal(err)
	}

	if err := turns.Run(ctx, turn.Request{Session: sess, Message: turn.Message{Text: "direct"}}); err != nil {
		t.Fatal(err)
	}
	waitForCounter(t, rt, sess.ID, 1)

	turns.Notify(sess.ID, turn.Notice{Marker: "marker"})
	waitForCounter(t, rt, sess.ID, 2)

	exec, err := rt.turnRunner(turn.RunnerSpec{Session: sess, WorkspacePath: ws.Path, Mode: session.AgentModeAuto, Kind: turn.Inbox})
	if err != nil {
		t.Fatal(err)
	}
	if exec.(*agent.Runner).OnTurnFinished != nil {
		t.Fatal("inbox turn must not notify the review service")
	}
}

func TestCloseStopsFollowUpTurnAndReview(t *testing.T) {
	ctx := context.Background()
	reviews := make(chan string, 1)
	started := make(chan struct{}, 1)
	rt, ws := modelRuntime(t, func(r *http.Request, body string) string {
		switch {
		case strings.Contains(body, reviewMarker):
			reviews <- body
			<-r.Context().Done()
		case strings.Contains(body, "blocked-follow-up"):
			started <- struct{}{}
			<-r.Context().Done()
		}
		return stopStream
	})
	turns := rt.StartTurns(ctx)

	reviewed := dueSession(t, rt, ws, "reviewed")
	if err := turns.Run(ctx, turn.Request{Session: reviewed, Message: turn.Message{Text: "go"}}); err != nil {
		t.Fatal(err)
	}
	nextReview(t, reviews)

	other := dueSession(t, rt, ws, "other")
	turns.Notify(other.ID, turn.Notice{Marker: "marker", Nudge: "blocked-follow-up"})
	select {
	case <-started:
	case <-time.After(10 * time.Second):
		t.Fatal("follow-up did not start")
	}

	closed := make(chan error, 1)
	go func() { closed <- rt.Close() }()
	select {
	case err := <-closed:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(10 * time.Second):
		t.Fatal("Close() did not stop the follow-up and the review")
	}

	path, err := paths.DBPath()
	if err != nil {
		t.Fatal(err)
	}
	conn, err := sqlite.Open(ctx, path)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	var leases int
	if err := conn.QueryRow(`SELECT COUNT(*) FROM session_runs`).Scan(&leases); err != nil {
		t.Fatal(err)
	}
	if leases != 0 {
		t.Fatalf("%d leases left after Close()", leases)
	}
	children, err := session.New(conn).ListChildSessions(ctx, reviewed.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(children) != 0 {
		t.Fatalf("review child left behind: %+v", children)
	}
}
