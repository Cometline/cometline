package server

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"github.com/Cometline/cometline/cometmind/internal/config"
	"github.com/Cometline/cometline/cometmind/internal/event"
	"github.com/Cometline/cometline/cometmind/internal/session"
	"github.com/Cometline/cometline/cometmind/internal/sqlite"
	"github.com/Cometline/cometline/cometmind/internal/turn"
	"github.com/gin-gonic/gin"
)

func TestMessageAdmissionResponses(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)
	ctx := context.Background()
	db, err := sqlite.Open(ctx, filepath.Join(t.TempDir(), "admission.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	svc := session.New(db)
	var buildErr error
	turns := newTestTurns(ctx, db, turn.Deps{Sessions: svc}, func(session.Session, string, session.AgentMode) (Runner, error) {
		return fakeRunner(func(context.Context, session.AgentTurn, chan<- event.Event) error { return nil }), buildErr
	})
	engine, err := New(Deps{Config: &config.Config{}, Sessions: svc, Turns: turns, Handoffs: &fakeHandoffs{}})
	if err != nil {
		t.Fatal(err)
	}
	ws := ensureTempWorkspace(t, svc)
	sess, err := svc.NewSession(ctx, ws.ID, "model", "provider")
	if err != nil {
		t.Fatal(err)
	}
	call := func(method, path string, status int, want string) string {
		t.Helper()
		req := httptest.NewRequest(method, "/api/v1/sessions/"+sess.ID+path, strings.NewReader(`{"text":"hello"}`))
		req.Header.Set("Content-Type", "application/json")
		rec := httptest.NewRecorder()
		engine.ServeHTTP(rec, req)
		if rec.Code != status || !strings.Contains(rec.Body.String(), want) {
			t.Fatalf("%s %s = %d %s, want %d containing %q", method, path, rec.Code, rec.Body.String(), status, want)
		}
		return rec.Body.String()
	}

	call(http.MethodPost, "/queue", http.StatusConflict, `"code":"session_idle","message":"session is not running"`)

	buildErr = errors.New("no provider")
	call(http.MethodPost, "/messages", http.StatusInternalServerError, `"code":"runner_init_failed","message":"no provider"`)
	buildErr = nil

	_, finish, err := turns.StartCompaction(sess.ID)
	if err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{"/messages", "/queue"} {
		call(http.MethodPost, path, http.StatusConflict, `"code":"session_compacting","message":"session is compacting context"`)
	}
	finish()

	sub, err := turns.Submit(ctx, turn.Request{Session: sess, Message: turn.Message{Text: "hold"}})
	if err != nil || sub.Turn == nil {
		t.Fatalf("Submit() = %+v, %v", sub, err)
	}
	defer sub.Turn.Close()
	for _, path := range []string{"/messages", "/queue"} {
		var queued struct{ ID string }
		decodeJSON(t, []byte(call(http.MethodPost, path, http.StatusAccepted, `"status":"queued"`)), &queued)
		call(http.MethodPost, path, http.StatusOK, `{"status":"duplicate"}`)
		call(http.MethodDelete, "/queue/"+queued.ID, http.StatusNoContent, "")
		call(http.MethodDelete, "/queue/"+queued.ID, http.StatusNotFound, `"code":"not_found"`)
	}
	sub.Turn.Close()

	if _, err := db.Exec(`CREATE TRIGGER no_insert BEFORE INSERT ON messages BEGIN SELECT RAISE(ABORT, 'disk full'); END`); err != nil {
		t.Fatal(err)
	}
	call(http.MethodPost, "/messages", http.StatusInternalServerError, `"code":"internal_error"`)
	if _, err := db.Exec(`CREATE TRIGGER no_run BEFORE INSERT ON session_runs BEGIN SELECT RAISE(ABORT, 'locked'); END`); err != nil {
		t.Fatal(err)
	}
	call(http.MethodPost, "/messages", http.StatusConflict, `"code":"session_busy","message":"session busy"`)
}
