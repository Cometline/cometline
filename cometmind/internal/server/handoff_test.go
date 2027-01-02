package server

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/Cometline/cometline/cometmind/internal/config"
	"github.com/Cometline/cometline/cometmind/internal/event"
	"github.com/Cometline/cometline/cometmind/internal/handoff"
	"github.com/Cometline/cometline/cometmind/internal/session"
	"github.com/Cometline/cometline/cometmind/internal/sqlite"
	"github.com/Cometline/cometline/cometmind/internal/turn"
	"github.com/gin-gonic/gin"
)

type fakeHandoffs struct {
	from      string
	req       handoff.Request
	err       error
	cancelled []string
}

func (f *fakeHandoffs) Ask(_ context.Context, from string, req handoff.Request) (handoff.Card, error) {
	f.from, f.req = from, req
	return handoff.Card{HandoffID: "h1", SessionID: "s2", Status: "pending"}, f.err
}

func (f *fakeHandoffs) Cancel(from string) { f.cancelled = append(f.cancelled, from) }

func installHandoffPeople(t *testing.T) {
	t.Helper()
	dir := t.TempDir()
	t.Setenv("COMETMIND_DATA_DIR", dir)
	raw := []byte(`{"app":{"personas":{"custom":[{"id":"minako","name":"Minako"},{"id":"souma","name":"Souma"}]}}}`)
	if err := os.WriteFile(filepath.Join(dir, "cometline-desktop.json"), raw, 0o600); err != nil {
		t.Fatal(err)
	}
}

func callHandoffAPI(engine http.Handler, method, path, body string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, "/api/v1/sessions/"+path, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	engine.ServeHTTP(rec, req)
	return rec
}

func TestCreateHandoffOverHTTP(t *testing.T) {
	installHandoffPeople(t)
	stopped := make(chan struct{})
	engine, svc, cleanup := newTestEngine(t, func(sess session.Session, _ string, _ session.AgentMode) (Runner, error) {
		return fakeRunner(func(ctx context.Context, _ session.AgentTurn, ch chan<- event.Event) error {
			if sess.PersonaID == "souma" {
				<-ctx.Done()
				close(stopped)
				return ctx.Err()
			}
			ch <- event.TextDelta("ok")
			return nil
		}), nil
	})
	defer cleanup()
	ws := ensureTempWorkspace(t, svc)
	from := spaceSession(t, svc, ws.ID, "minako")

	for _, tc := range []struct {
		id, body string
		status   int
		want     string
	}{
		{from.ID, `{`, 400, `"code":"bad_request","message":"invalid JSON body"`},
		{"missing", `{"text":"hi"}`, 400, `"code":"bad_request","message":"to_persona_id is required"`},
		{from.ID, `{"to_persona_id":"nobody","text":"hi"}`, 400, `"code":"bad_request","message":"persona is not installed"`},
		{from.ID, `{"to_persona_id":"souma","text":"hi","target_session_id":"` + from.ID + `"}`, 400, `"code":"bad_request","message":"session does not belong to this space"`},
		{"missing", `{"to_persona_id":"souma","text":"hi"}`, 404, `"code":"session_not_found","message":"session was not found"`},
	} {
		rec := callHandoffAPI(engine, http.MethodPost, tc.id+"/handoffs", tc.body)
		if rec.Code != tc.status || !strings.Contains(rec.Body.String(), tc.want) {
			t.Fatalf("POST %s = %d %s, want %d %s", tc.body, rec.Code, rec.Body, tc.status, tc.want)
		}
	}

	rec := callHandoffAPI(engine, http.MethodPost, from.ID+"/handoffs", `{"to_persona_id":"souma","text":"what is 2+2"}`)
	if rec.Code != http.StatusCreated {
		t.Fatalf("status = %d body = %s", rec.Code, rec.Body)
	}
	var card map[string]string
	decodeJSON(t, rec.Body.Bytes(), &card)
	if len(card) != 3 || card["handoff_id"] == "" || card["session_id"] == "" || card["status"] != "pending" {
		t.Fatalf("card = %s", rec.Body)
	}
	if body := transcriptText(t, engine, card["session_id"]); !strings.Contains(body, "Minako: what is 2+2") {
		t.Fatalf("target transcript = %s", body)
	}

	// Aborting the caller stops its handoffs even when the caller is idle.
	if rec := callHandoffAPI(engine, http.MethodDelete, from.ID+"/runs/current", ""); rec.Code != http.StatusConflict {
		t.Fatalf("abort status = %d body = %s", rec.Code, rec.Body)
	}
	select {
	case <-stopped:
	case <-time.After(10 * time.Second):
		t.Fatal("abort did not cancel the handoff")
	}
}

func TestHandoffAdapterMapsRequestsAndErrors(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)
	ctx := context.Background()
	db, err := sqlite.Open(ctx, filepath.Join(t.TempDir(), "handoff.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	svc := session.New(db)
	fake := &fakeHandoffs{}
	turns := newTestTurns(ctx, db, turn.Deps{Sessions: svc}, handoffRunner)
	engine, err := New(Deps{Config: &config.Config{}, Sessions: svc, Turns: turns, Handoffs: fake})
	if err != nil {
		t.Fatal(err)
	}
	from := spaceSession(t, svc, ensureTempWorkspace(t, svc).ID, "minako")

	body := `{"to_persona_id":"souma","target_session_id":"s2","new_session":true,"text":"hi","file_ids":["f1"]}`
	rec := callHandoffAPI(engine, http.MethodPost, from.ID+"/handoffs", body)
	if rec.Code != http.StatusCreated || rec.Body.String() != `{"handoff_id":"h1","session_id":"s2","status":"pending"}` {
		t.Fatalf("status = %d body = %s", rec.Code, rec.Body)
	}
	want := handoff.Request{ToPersonaID: "souma", TargetSessionID: "s2", NewSession: true, Text: "hi", FileIDs: []string{"f1"}}
	if fake.from != from.ID || !reflect.DeepEqual(fake.req, want) {
		t.Fatalf("Ask(%s, %+v)", fake.from, fake.req)
	}

	for _, tc := range []struct {
		err    error
		status int
		want   string
	}{
		{handoff.ErrLimit, 409, `"code":"handoff_limit","message":"handoff limit reached"`},
		{fmt.Errorf("load: %w", session.ErrWorkspaceNotFound), 404, `"code":"workspace_not_found","message":"workspace was not found"`},
		{errors.New("disk full"), 500, `"code":"internal_error","message":"disk full"`},
	} {
		fake.err = tc.err
		rec := callHandoffAPI(engine, http.MethodPost, from.ID+"/handoffs", body)
		if rec.Code != tc.status || !strings.Contains(rec.Body.String(), tc.want) {
			t.Fatalf("%v = %d %s, want %d %s", tc.err, rec.Code, rec.Body, tc.status, tc.want)
		}
	}

	sub, err := turns.Submit(ctx, turn.Request{Session: from, Message: turn.Message{Text: "hold"}})
	if err != nil {
		t.Fatal(err)
	}
	defer sub.Turn.Close()
	if rec := callHandoffAPI(engine, http.MethodDelete, from.ID+"/runs/current", ""); rec.Code != http.StatusAccepted {
		t.Fatalf("abort status = %d body = %s", rec.Code, rec.Body)
	}
	if !reflect.DeepEqual(fake.cancelled, []string{from.ID}) {
		t.Fatalf("cancelled = %v", fake.cancelled)
	}
}
