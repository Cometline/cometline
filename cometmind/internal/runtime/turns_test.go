package runtime

import (
	"strings"
	"testing"

	"github.com/Cometline/cometline/cometmind/internal/agent"
	"github.com/Cometline/cometline/cometmind/internal/session"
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
