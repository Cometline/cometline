package server

import (
	"bytes"
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/Cometline/cometline/cometmind/internal/event"
	"github.com/Cometline/cometline/cometmind/internal/session"
)

func TestBusySessionQueuesASecondPrompt(t *testing.T) {
	t.Parallel()
	started := make(chan struct{})
	release := make(chan struct{})
	engine, svc, cleanup := newTestEngine(t, func(sess session.Session, workspacePath string, mode session.AgentMode) (Runner, error) {
		return fakeRunner(func(ctx context.Context, turn session.AgentTurn, ch chan<- event.Event) error {
			select {
			case <-started:
			default:
				close(started)
			}
			select {
			case <-release:
			case <-ctx.Done():
			}
			ch <- event.Done()
			return nil
		}), nil
	})
	defer cleanup()
	defer close(release)

	ws := ensureTempWorkspace(t, svc)
	sess, err := svc.NewSessionInSpace(t.Context(), ws.ID, "model", "provider", "user", "minako")
	if err != nil {
		t.Fatal(err)
	}
	go func() {
		req := httptest.NewRequest(http.MethodPost, "/api/v1/sessions/"+sess.ID+"/messages", bytes.NewBufferString(`{"text":"hold"}`))
		req.Header.Set("Content-Type", "application/json")
		engine.ServeHTTP(httptest.NewRecorder(), req)
	}()
	select {
	case <-started:
	case <-time.After(5 * time.Second):
		t.Fatal("timed out waiting for the run")
	}

	req := httptest.NewRequest(http.MethodPost, "/api/v1/sessions/"+sess.ID+"/messages", bytes.NewBufferString(`{"text":"again"}`))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	engine.ServeHTTP(rec, req)
	if rec.Code != http.StatusAccepted || !strings.Contains(rec.Body.String(), `"status":"queued"`) {
		t.Fatalf("status = %d body = %s", rec.Code, rec.Body.String())
	}
	if strings.Contains(transcriptText(t, engine, sess.ID), "again") {
		t.Fatal("queued prompt was written before the running turn popped it")
	}
}

func TestSpaceSearchFindsAnotherSessionInTheSameSpace(t *testing.T) {
	t.Parallel()
	engine, svc, cleanup := newTestEngine(t, handoffRunner)
	defer cleanup()
	ws := ensureTempWorkspace(t, svc)
	review, err := svc.NewSessionInSpace(t.Context(), ws.ID, "model", "provider", "user", "minako")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.UpdateSessionTitle(t.Context(), review.ID, "review"); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.AppendUserMessage(t.Context(), review.ID, "ship the spec"); err != nil {
		t.Fatal(err)
	}
	souma, err := svc.NewSessionInSpace(t.Context(), ws.ID, "model", "provider", "user", "souma")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.AppendUserMessage(t.Context(), souma.ID, "ship the spec"); err != nil {
		t.Fatal(err)
	}

	rec := httptest.NewRecorder()
	engine.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/v1/spaces/search?persona_id=minako&q=ship+the+spec", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d body = %s", rec.Code, rec.Body.String())
	}
	body := rec.Body.String()
	if !strings.Contains(body, review.ID) || !strings.Contains(body, "ship the spec") || strings.Contains(body, souma.ID) {
		t.Fatalf("search = %s", body)
	}
}

func TestSpaceSearchReadReturnsThatSession(t *testing.T) {
	t.Parallel()
	engine, svc, cleanup := newTestEngine(t, handoffRunner)
	defer cleanup()
	ws := ensureTempWorkspace(t, svc)
	review, err := svc.NewSessionInSpace(t.Context(), ws.ID, "model", "provider", "user", "minako")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.AppendUserMessage(t.Context(), review.ID, "ship the spec"); err != nil {
		t.Fatal(err)
	}
	if transcript := transcriptText(t, engine, review.ID); !strings.Contains(transcript, "ship the spec") {
		t.Fatalf("read = %s", transcript)
	}
	if svcRunning(t, engine, review.ID) {
		t.Fatal("read started a run")
	}
}

func TestSpaceSearchUsesCallerAndFindsOlderMessagesAndEmptyChats(t *testing.T) {
	t.Parallel()
	engine, svc, cleanup := newTestEngine(t, handoffRunner)
	defer cleanup()
	ws := ensureTempWorkspace(t, svc)
	from := spaceSession(t, svc, ws.ID, "minako")
	other := spaceSession(t, svc, ws.ID, "minako")
	empty := spaceSession(t, svc, ws.ID, "minako")
	foreign := spaceSession(t, svc, ws.ID, "souma")
	if _, err := svc.UpdateSessionTitle(t.Context(), empty.ID, "Ship notes"); err != nil {
		t.Fatal(err)
	}
	for _, id := range []string{from.ID, other.ID, foreign.ID} {
		if _, err := svc.AppendUserMessage(t.Context(), id, "ship the spec"); err != nil {
			t.Fatal(err)
		}
	}
	for range 205 {
		if _, err := svc.AppendUserMessage(t.Context(), other.ID, "later"); err != nil {
			t.Fatal(err)
		}
	}
	path := "/api/v1/spaces/search?from_session_id=" + from.ID + "&q=ship"
	rec := httptest.NewRecorder()
	engine.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, path+"&persona_id=minako", nil))
	body := rec.Body.String()
	if rec.Code != http.StatusOK || !strings.Contains(body, other.ID) || !strings.Contains(body, "ship the spec") ||
		!strings.Contains(body, empty.ID) || strings.Contains(body, from.ID) || strings.Contains(body, foreign.ID) {
		t.Fatalf("search status = %d body = %s", rec.Code, body)
	}
	rec = httptest.NewRecorder()
	engine.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, path+"&persona_id=souma", nil))
	if rec.Code != http.StatusBadRequest || strings.Contains(rec.Body.String(), foreign.ID) {
		t.Fatalf("mismatched persona status = %d body = %s", rec.Code, rec.Body)
	}
}

func spaceSession(t *testing.T, svc *session.Service, workspaceID, personaID string) session.Session {
	t.Helper()
	sess, err := svc.NewSessionInSpace(t.Context(), workspaceID, "model", "provider", "user", personaID)
	if err != nil {
		t.Fatal(err)
	}
	return sess
}

func handoffRunner(sess session.Session, workspacePath string, mode session.AgentMode) (Runner, error) {
	return fakeRunner(func(ctx context.Context, turn session.AgentTurn, ch chan<- event.Event) error {
		ch <- event.TextDelta("4")
		ch <- event.Done()
		return nil
	}), nil
}

func ensureTempWorkspace(t *testing.T, svc *session.Service) session.Workspace {
	t.Helper()
	ws, err := svc.EnsureWorkspace(t.Context(), t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	return ws
}

func transcriptText(t *testing.T, engine http.Handler, sessionID string) string {
	t.Helper()
	rec := httptest.NewRecorder()
	engine.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/v1/sessions/"+sessionID+"/messages", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("transcript status = %d body = %s", rec.Code, rec.Body.String())
	}
	return rec.Body.String()
}

func svcRunning(t *testing.T, engine http.Handler, sessionID string) bool {
	t.Helper()
	rec := httptest.NewRecorder()
	engine.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/v1/sessions/"+sessionID, nil))
	return strings.Contains(rec.Body.String(), `"running":true`)
}
