package server

import (
	"bytes"
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/Cometline/cometline/cometmind/internal/config"
	"github.com/Cometline/cometline/cometmind/internal/event"
	"github.com/Cometline/cometline/cometmind/internal/runstate"
	"github.com/Cometline/cometline/cometmind/internal/session"
	"github.com/Cometline/cometline/cometmind/internal/sqlite"
	"github.com/Cometline/cometline/cometmind/internal/tools/spaces"
	"github.com/gin-gonic/gin"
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

func TestSecondHandoffInTheSameTurnSucceeds(t *testing.T) {
	t.Parallel()
	engine, svc, cleanup := newTestEngine(t, handoffRunner)
	defer cleanup()
	ws := ensureTempWorkspace(t, svc)
	minako, err := svc.NewSessionInSpace(t.Context(), ws.ID, "model", "provider", "user", "minako")
	if err != nil {
		t.Fatal(err)
	}
	postHandoff(t, engine, minako.ID, "souma", "what is 2+2")
	card := postHandoff(t, engine, minako.ID, "souma", "again")
	if card.Reply != "4" || card.SessionID == "" {
		t.Fatalf("second card = %+v, want reply 4 and a session id", card)
	}
}

func TestHandoffCanAskBackInTheSameTurn(t *testing.T) {
	installHandoffPeople(t)
	var handoff spaces.HandoffFunc
	var store *session.Service
	engine, svc, cleanup := newHandoffEngine(t, func(sess session.Session, path string, mode session.AgentMode) (Runner, error) {
		return fakeRunner(func(ctx context.Context, turn session.AgentTurn, ch chan<- event.Event) error {
			rows, err := store.ListMessageRows(ctx, turn.ID)
			if err != nil {
				return err
			}
			last := ""
			for i := len(rows) - 1; i >= 0; i-- {
				if rows[i].Role == "user" {
					last = session.DisplayTextFromStoredContent(rows[i].Content)
					break
				}
			}
			reply := "4"
			switch {
			case strings.Contains(last, "why"):
				reply = "because"
			case spaces.Persona(sess) == "souma":
				card, err := handoff(ctx, turn.ID, spaces.HandoffRequest{ToPersonaID: "minako", Text: "why"})
				if err != nil {
					return err
				}
				reply = card.Reply
			case strings.Contains(last, "ask souma"):
				card, err := handoff(ctx, turn.ID, spaces.HandoffRequest{ToPersonaID: "souma", Text: "what is 2+2"})
				if err != nil {
					return err
				}
				reply = card.Reply
			}
			ch <- event.TextDelta(reply)
			_, _, err = store.AppendAssistantStep(ctx, turn.ID, reply, nil, nil, nil)
			return err
		}), nil
	}, &handoff)
	store = svc
	defer cleanup()
	ws := ensureTempWorkspace(t, svc)
	minako := spaceSession(t, svc, ws.ID, "minako")
	req := httptest.NewRequest(http.MethodPost, "/api/v1/sessions/"+minako.ID+"/messages", bytes.NewBufferString(`{"text":"ask souma"}`))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	engine.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d body = %s", rec.Code, rec.Body.String())
	}
	transcript := transcriptText(t, engine, minako.ID)
	if !strings.Contains(transcript, "Souma: why") || !strings.Contains(transcript, "because") {
		t.Fatalf("minako transcript = %s", transcript)
	}
	if !strings.Contains(rec.Body.String(), "because") {
		t.Fatalf("stream = %s", rec.Body.String())
	}
}

func TestHandoffLimitStopsTheSeventhAsk(t *testing.T) {
	t.Parallel()
	var handoff spaces.HandoffFunc
	engine, svc, cleanup := newHandoffEngine(t, func(sess session.Session, path string, mode session.AgentMode) (Runner, error) {
		return fakeRunner(func(ctx context.Context, turn session.AgentTurn, ch chan<- event.Event) error {
			to := "souma"
			if spaces.Persona(sess) == "souma" {
				to = "minako"
			}
			_, err := handoff(ctx, turn.ID, spaces.HandoffRequest{ToPersonaID: to, Text: "again"})
			if err != nil {
				ch <- event.TextDelta(err.Error())
				return nil
			}
			ch <- event.TextDelta("loop")
			return nil
		}), nil
	}, &handoff)
	defer cleanup()
	ws := ensureTempWorkspace(t, svc)
	minako := spaceSession(t, svc, ws.ID, "minako")
	card := postHandoff(t, engine, minako.ID, "souma", "start")
	found := strings.Contains(card.Reply, "handoff limit reached")
	if !found {
		sessions, err := svc.ListSessionsInSpace(t.Context(), "", "minako")
		if err != nil {
			t.Fatal(err)
		}
		soumaSessions, err := svc.ListSessionsInSpace(t.Context(), "", "souma")
		if err != nil {
			t.Fatal(err)
		}
		for _, sess := range append(sessions, soumaSessions...) {
			if strings.Contains(transcriptText(t, engine, sess.ID), "handoff limit reached") {
				found = true
				break
			}
		}
	}
	if !found {
		t.Fatalf("reply = %q, want hop limit in the dialogue", card.Reply)
	}
}

func TestBusyUnrelatedSessionStillRefusesHandoff(t *testing.T) {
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
	minako := spaceSession(t, svc, ws.ID, "minako")
	souma := spaceSession(t, svc, ws.ID, "souma")
	go func() {
		req := httptest.NewRequest(http.MethodPost, "/api/v1/sessions/"+souma.ID+"/messages", bytes.NewBufferString(`{"text":"hold"}`))
		req.Header.Set("Content-Type", "application/json")
		engine.ServeHTTP(httptest.NewRecorder(), req)
	}()
	select {
	case <-started:
	case <-time.After(5 * time.Second):
		t.Fatal("timed out waiting for the run")
	}
	body := fmt.Sprintf(`{"to_persona_id":"souma","text":"hello","target_session_id":%q}`, souma.ID)
	req := httptest.NewRequest(http.MethodPost, "/api/v1/sessions/"+minako.ID+"/handoffs", strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	engine.ServeHTTP(rec, req)
	if rec.Code != http.StatusConflict || !strings.Contains(rec.Body.String(), "session busy") {
		t.Fatalf("status = %d body = %s", rec.Code, rec.Body.String())
	}
}

func TestHandoffContinuesInTargetAndResetsOnNewUserMessage(t *testing.T) {
	installHandoffPeople(t)
	var store *session.Service
	engine, svc, cleanup := newTestEngine(t, func(sess session.Session, path string, mode session.AgentMode) (Runner, error) {
		return fakeRunner(func(ctx context.Context, turn session.AgentTurn, ch chan<- event.Event) error {
			ch <- event.TextDelta("working...")
			ch <- event.TextDelta("4")
			_, _, err := store.AppendAssistantStep(ctx, turn.ID, "4", nil, nil, nil)
			return err
		}), nil
	})
	store = svc
	defer cleanup()
	ws := ensureTempWorkspace(t, svc)
	from := spaceSession(t, svc, ws.ID, "minako")
	first := postHandoff(t, engine, from.ID, "souma", "first")
	if first.Reply != "4" {
		t.Fatalf("expected only the final visible reply, got %q", first.Reply)
	}
	if _, err := svc.AppendUserMessage(t.Context(), from.ID, "follow up"); err != nil {
		t.Fatal(err)
	}
	rec := continueHandoff(engine, from.ID, first.SessionID)
	if rec.Code != http.StatusCreated {
		t.Fatalf("continue status = %d body = %s", rec.Code, rec.Body)
	}
	var card handoffCardBody
	decodeJSON(t, rec.Body.Bytes(), &card)
	if card.SessionID != first.SessionID || card.Reply != "4" {
		t.Fatalf("continued card = %+v", card)
	}
	var transcript transcriptResponse
	decodeJSON(t, []byte(transcriptText(t, engine, card.SessionID)), &transcript)
	if len(transcript.Items) != 4 || transcript.Items[0].Text != "Minako: first" || transcript.Items[1].Text != "4" ||
		transcript.Items[2].Text != "Minako: second" || transcript.Items[3].Text != "4" {
		t.Fatalf("target transcript = %+v", transcript.Items)
	}
	if _, err := svc.AppendUserMessage(t.Context(), card.SessionID, "a different turn"); err != nil {
		t.Fatal(err)
	}
	postHandoff(t, engine, card.SessionID, "minako", "now allowed")
}

func continueHandoff(engine http.Handler, fromID, targetID string) *httptest.ResponseRecorder {
	body := fmt.Sprintf(`{"to_persona_id":"souma","text":"second","target_session_id":%q}`, targetID)
	req := httptest.NewRequest(http.MethodPost, "/api/v1/sessions/"+fromID+"/handoffs", strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	engine.ServeHTTP(rec, req)
	return rec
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

func installHandoffPeople(t *testing.T) {
	t.Helper()
	dir := t.TempDir()
	t.Setenv("COMETMIND_DATA_DIR", dir)
	raw := []byte(`{"app":{"personas":{"custom":[{"id":"minako","name":"Minako"},{"id":"souma","name":"Souma"}]}}}`)
	if err := os.WriteFile(filepath.Join(dir, "cometline-desktop.json"), raw, 0o600); err != nil {
		t.Fatal(err)
	}
}

func newHandoffEngine(t *testing.T, newRunner RunnerFactory, handoff *spaces.HandoffFunc) (*gin.Engine, *session.Service, func()) {
	t.Helper()
	gin.SetMode(gin.TestMode)
	dbPath := filepath.Join(t.TempDir(), "cometmind-test.db")
	sqlDB, err := sqlite.Open(context.Background(), dbPath)
	if err != nil {
		t.Fatalf("sqlite.Open() error = %v", err)
	}
	svc := session.New(sqlDB)
	engine, err := New(Deps{
		Config: &config.Config{
			DefaultProviderID: "test-provider",
			DefaultModelID:    "test-model",
			MaxSteps:          8,
		},
		Sessions:  svc,
		NewRunner: newRunner,
		Runs:      NewRunManager(runstate.New(sqlDB)),
		BindHandoff: func(fn spaces.HandoffFunc) {
			*handoff = fn
		},
	})
	if err != nil {
		t.Fatalf("New() error = %v", err)
	}
	return engine, svc, func() { _ = sqlDB.Close() }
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
