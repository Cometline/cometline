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

func TestHandoffLeavesACardWithoutCopyingTheTranscript(t *testing.T) {
	t.Parallel()
	engine, svc, cleanup := newTestEngine(t, handoffRunner)
	defer cleanup()

	ws := ensureTempWorkspace(t, svc)
	minako, err := svc.NewSessionInSpace(t.Context(), ws.ID, "model", "provider", "user", "minako")
	if err != nil {
		t.Fatal(err)
	}
	card := postHandoff(t, engine, minako.ID, "souma", "what is 2+2")
	if card.Reply != "4" || card.SessionID == "" {
		t.Fatalf("card = %+v, want reply 4 and a session id", card)
	}
	if strings.Contains(transcriptText(t, engine, minako.ID), "what is 2+2") {
		t.Fatalf("minako transcript = %q, want no copied user turn", transcriptText(t, engine, minako.ID))
	}
	if !strings.Contains(transcriptText(t, engine, card.SessionID), "4") {
		t.Fatalf("souma transcript = %q, want 4", transcriptText(t, engine, card.SessionID))
	}
}

func TestSecondHandoffInTheSameTurnIsRefused(t *testing.T) {
	t.Parallel()
	engine, svc, cleanup := newTestEngine(t, handoffRunner)
	defer cleanup()
	ws := ensureTempWorkspace(t, svc)
	minako, err := svc.NewSessionInSpace(t.Context(), ws.ID, "model", "provider", "user", "minako")
	if err != nil {
		t.Fatal(err)
	}
	postHandoff(t, engine, minako.ID, "souma", "what is 2+2")
	rec := postHandoffRaw(t, engine, minako.ID, "souma", "again")
	if rec.Code != http.StatusConflict || !strings.Contains(rec.Body.String(), "one handoff per turn") {
		t.Fatalf("status = %d body = %s", rec.Code, rec.Body.String())
	}
}

func TestHandoffCannotBounceBackInTheSameTurn(t *testing.T) {
	t.Parallel()
	engine, svc, cleanup := newTestEngine(t, handoffRunner)
	defer cleanup()
	ws := ensureTempWorkspace(t, svc)
	minako, err := svc.NewSessionInSpace(t.Context(), ws.ID, "model", "provider", "user", "minako")
	if err != nil {
		t.Fatal(err)
	}
	card := postHandoff(t, engine, minako.ID, "souma", "what is 2+2")
	rec := postHandoffRaw(t, engine, card.SessionID, "minako", "back")
	if rec.Code != http.StatusConflict || !strings.Contains(rec.Body.String(), "no handoff back") {
		t.Fatalf("status = %d body = %s", rec.Code, rec.Body.String())
	}
}

func TestBusySessionRefusesASecondRun(t *testing.T) {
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
	if rec.Code != http.StatusConflict || !strings.Contains(rec.Body.String(), "session busy") {
		t.Fatalf("status = %d body = %s", rec.Code, rec.Body.String())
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

type handoffCardBody struct {
	SessionID string `json:"session_id"`
	Reply     string `json:"reply"`
}

func postHandoff(t *testing.T, engine http.Handler, fromID, toPersona, text string) handoffCardBody {
	t.Helper()
	rec := postHandoffRaw(t, engine, fromID, toPersona, text)
	if rec.Code != http.StatusCreated {
		t.Fatalf("handoff status = %d body = %s", rec.Code, rec.Body.String())
	}
	var card handoffCardBody
	decodeJSON(t, rec.Body.Bytes(), &card)
	return card
}

func postHandoffRaw(t *testing.T, engine http.Handler, fromID, toPersona, text string) *httptest.ResponseRecorder {
	t.Helper()
	body := `{"to_persona_id":` + mustJSON(toPersona) + `,"text":` + mustJSON(text) + `}`
	req := httptest.NewRequest(http.MethodPost, "/api/v1/sessions/"+fromID+"/handoffs", bytes.NewBufferString(body))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	engine.ServeHTTP(rec, req)
	return rec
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
