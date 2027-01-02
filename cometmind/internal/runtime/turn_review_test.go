package runtime

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/Cometline/cometline/cometmind/internal/config"
	"github.com/Cometline/cometline/cometmind/internal/paths"
	"github.com/Cometline/cometline/cometmind/internal/session"
	"github.com/Cometline/cometline/cometmind/internal/sqlite"
	"github.com/Cometline/cometline/cometmind/internal/tools"
)

const (
	reviewMarker = "Parent turn transcript"
	stopStream   = "data: {\"choices\":[{\"index\":0,\"delta\":{\"content\":\"ok\"}}]}\n\n" +
		"data: {\"choices\":[{\"index\":0,\"delta\":{},\"finish_reason\":\"stop\"}]}\n\n" +
		"data: [DONE]\n\n"
)

// modelRuntime builds a real Runtime whose only model is a local
// OpenAI-compatible server. respond returns the SSE body for a request.
func modelRuntime(t *testing.T, respond func(r *http.Request, body string) string) (*Runtime, session.Workspace) {
	t.Helper()
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("COMETMIND_DATA_DIR", filepath.Join(home, ".cometmind"))
	t.Setenv("OPENAI_API_KEY", "test-key")
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !strings.HasSuffix(r.URL.Path, "/chat/completions") {
			http.NotFound(w, r)
			return
		}
		body, _ := io.ReadAll(r.Body)
		w.Header().Set("Content-Type", "text/event-stream")
		_, _ = io.WriteString(w, respond(r, string(body)))
	}))
	t.Cleanup(srv.Close)

	rt, err := New(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = rt.Close() })
	rt.Memory = nil
	rt.Config.Providers = nil
	rt.Config.BaseURL = srv.URL
	rt.Config.DefaultProviderID = config.ProviderOpenAI
	rt.Config.DefaultModelID = "test-model"
	rt.Config.Memory.ExtractionProvider = ""
	rt.Config.Memory.ExtractionModel = ""
	ws, err := rt.WorkspaceForCommand(context.Background(), t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	return rt, ws
}

// dueSession returns a session whose next finished turn starts a review.
func dueSession(t *testing.T, rt *Runtime, ws session.Workspace, text string) session.Session {
	t.Helper()
	ctx := context.Background()
	sess, err := rt.Sessions.NewSession(ctx, ws.ID, "test-model", config.ProviderOpenAI)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := rt.Sessions.AppendUserMessage(ctx, sess.ID, text); err != nil {
		t.Fatal(err)
	}
	if err := rt.Sessions.SetSkillReviewCounter(ctx, sess.ID, 9, 0); err != nil {
		t.Fatal(err)
	}
	return sess
}

func finishTurn(t *testing.T, rt *Runtime, ws session.Workspace, sess session.Session) {
	t.Helper()
	runner, err := rt.RunnerFor(sess, ws.Path)
	if err != nil {
		t.Fatal(err)
	}
	runner.Memory = nil
	if err := runRunnerQuiet(context.Background(), runner, session.AgentTurnFromSession(sess)); err != nil {
		t.Fatal(err)
	}
}

func waitForCounter(t *testing.T, rt *Runtime, id string, want int64) {
	t.Helper()
	deadline := time.Now().Add(10 * time.Second)
	for {
		sess, err := rt.Sessions.GetSession(context.Background(), id)
		if err != nil {
			t.Fatal(err)
		}
		if sess.SkillReviewMutatingCount == want {
			return
		}
		if time.Now().After(deadline) {
			t.Fatalf("turn counter = %d, want %d", sess.SkillReviewMutatingCount, want)
		}
		time.Sleep(10 * time.Millisecond)
	}
}

func nextReview(t *testing.T, reviews <-chan string) string {
	t.Helper()
	select {
	case body := <-reviews:
		return body
	case <-time.After(10 * time.Second):
		t.Fatal("review did not start")
		return ""
	}
}

func TestReviewsFromSeparateRunnersAreSerialized(t *testing.T) {
	reviews := make(chan string, 4)
	release := make(chan struct{})
	releaseOnce := sync.OnceFunc(func() { close(release) })
	rt, ws := modelRuntime(t, func(r *http.Request, body string) string {
		if strings.Contains(body, reviewMarker) {
			reviews <- body
			select {
			case <-release:
			case <-r.Context().Done():
			}
		}
		return stopStream
	})
	defer releaseOnce()

	first := dueSession(t, rt, ws, "first-session-turn")
	second := dueSession(t, rt, ws, "second-session-turn")

	finishTurn(t, rt, ws, first)
	if body := nextReview(t, reviews); !strings.Contains(body, "first-session-turn") {
		t.Fatalf("unexpected first review: %s", body)
	}

	finishTurn(t, rt, ws, second)
	waitForCounter(t, rt, second.ID, 10)
	select {
	case <-reviews:
		t.Fatal("second review started while the first was running")
	case <-time.After(300 * time.Millisecond):
	}

	releaseOnce()
	if body := nextReview(t, reviews); !strings.Contains(body, "second-session-turn") {
		t.Fatalf("unexpected second review: %s", body)
	}
	waitForCounter(t, rt, second.ID, 0)
}

func TestCloseCancelsReviewAndRemovesChild(t *testing.T) {
	reviews := make(chan string, 1)
	rt, ws := modelRuntime(t, func(r *http.Request, body string) string {
		if strings.Contains(body, reviewMarker) {
			reviews <- body
			<-r.Context().Done()
		}
		return stopStream
	})
	sess := dueSession(t, rt, ws, "interrupted")
	finishTurn(t, rt, ws, sess)
	nextReview(t, reviews)

	closed := make(chan error, 1)
	go func() { closed <- rt.Close() }()
	select {
	case err := <-closed:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(10 * time.Second):
		t.Fatal("Close() did not cancel the running review")
	}

	ctx := context.Background()
	path, err := paths.DBPath()
	if err != nil {
		t.Fatal(err)
	}
	conn, err := sqlite.Open(ctx, path)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	children, err := session.New(conn).ListChildSessions(ctx, sess.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(children) != 0 {
		t.Fatalf("review child left behind: %+v", children)
	}
}

func TestRunnersWiredForReview(t *testing.T) {
	rt, ws := modelRuntime(t, func(*http.Request, string) string { return stopStream })
	sess := dueSession(t, rt, ws, "hello")

	chat, err := rt.RunnerFor(sess, ws.Path)
	if err != nil {
		t.Fatal(err)
	}
	gateway, err := rt.RunnerForGateway(sess, ws.Path, "discord", "c1")
	if err != nil {
		t.Fatal(err)
	}
	sub, err := rt.SubagentRunnerFor(sess, ws.Path, 1, tools.SubagentModeResearch)
	if err != nil {
		t.Fatal(err)
	}
	inbox, err := rt.RunnerForInbox(sess, ws.Path, nil, 1)
	if err != nil {
		t.Fatal(err)
	}
	if chat.OnTurnFinished == nil || gateway.OnTurnFinished == nil || sub.OnTurnFinished == nil {
		t.Fatal("chat, gateway, and subagent runners must notify the review service")
	}
	if inbox.OnTurnFinished != nil {
		t.Fatal("inbox runner must not notify the review service")
	}
}
