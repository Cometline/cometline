package server

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	cometsdk "github.com/Cometline/cometline/comet-sdk"
	"github.com/Cometline/cometline/cometmind/internal/config"
	"github.com/Cometline/cometline/cometmind/internal/event"
	"github.com/Cometline/cometline/cometmind/internal/runstate"
	"github.com/Cometline/cometline/cometmind/internal/session"
	"github.com/Cometline/cometline/cometmind/internal/sqlite"
	"github.com/Cometline/cometline/cometmind/internal/turn"
	"github.com/gin-gonic/gin"
)

type sessionEventTestServer struct {
	engine *gin.Engine
	db     *sql.DB
	state  *runstate.Service
	turns  *turn.Service
	events *event.Hub
	svc    *session.Service
	sess   session.Session
}

func newSessionEventTestServer(t *testing.T) *sessionEventTestServer {
	t.Helper()
	gin.SetMode(gin.TestMode)
	database, err := sqlite.Open(context.Background(), filepath.Join(t.TempDir(), "events.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = database.Close() })
	sessions := session.New(database)
	workspace, err := sessions.EnsureWorkspace(context.Background(), t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	sess, err := sessions.NewSession(context.Background(), workspace.ID, "model", "provider")
	if err != nil {
		t.Fatal(err)
	}
	state := runstate.New(database)
	events := event.NewHub()
	turns := newTestTurns(context.Background(), database, turn.Deps{Sessions: sessions, Events: events},
		func(session.Session, string, session.AgentMode) (Runner, error) { return nil, nil })
	engine, err := New(Deps{
		Config:   &config.Config{DefaultProviderID: "provider", DefaultModelID: "model"},
		Sessions: sessions,
		Turns:    turns,
		Handoffs: &fakeHandoffs{},
		Events:   events,
	})
	if err != nil {
		t.Fatal(err)
	}
	return &sessionEventTestServer{
		engine: engine,
		db:     database,
		state:  state,
		turns:  turns,
		events: events,
		svc:    sessions,
		sess:   sess,
	}
}

func (s *sessionEventTestServer) ingest(t *testing.T, body any) *httptest.ResponseRecorder {
	t.Helper()
	raw, err := json.Marshal(body)
	if err != nil {
		t.Fatal(err)
	}
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(
		http.MethodPost,
		"/api/v1/sessions/"+s.sess.ID+"/events",
		bytes.NewReader(raw),
	)
	request.Header.Set("Content-Type", "application/json")
	s.engine.ServeHTTP(recorder, request)
	return recorder
}

func TestSessionEventsRejectsSessionWithoutActiveRun(t *testing.T) {
	s := newSessionEventTestServer(t)
	recorder := httptest.NewRecorder()
	s.engine.ServeHTTP(
		recorder,
		httptest.NewRequest(http.MethodGet, "/api/v1/sessions/"+s.sess.ID+"/events", nil),
	)
	if recorder.Code != http.StatusConflict {
		t.Fatalf("status = %d, want 409 body=%s", recorder.Code, recorder.Body.String())
	}
}

func TestSessionEventsRejectsFinishedRunInsteadOfOpeningEmptyStream(t *testing.T) {
	s := newSessionEventTestServer(t)
	lease, err := s.state.Acquire(context.Background(), s.sess.ID, runstate.OwnerGateway)
	if err != nil {
		t.Fatal(err)
	}
	defer lease.Finish()
	for _, u := range []turn.RemoteUpdate{{RunID: lease.RunID(), Start: true}, {RunID: lease.RunID(), Finish: true}} {
		if err := s.turns.ApplyRemote(context.Background(), s.sess.ID, u); err != nil {
			t.Fatal(err)
		}
	}
	// Bring the finished run back so the handler reaches the subscription.
	if _, err := s.db.Exec(`INSERT INTO session_runs (session_id, run_id, owner) VALUES (?, ?, ?)`, s.sess.ID, lease.RunID(), runstate.OwnerGateway); err != nil {
		t.Fatal(err)
	}

	recorder := httptest.NewRecorder()
	s.engine.ServeHTTP(
		recorder,
		httptest.NewRequest(http.MethodGet, "/api/v1/sessions/"+s.sess.ID+"/events", nil),
	)
	if recorder.Code != http.StatusConflict {
		t.Fatalf("status = %d, want 409 body=%s", recorder.Code, recorder.Body.String())
	}
}

func TestClearSessionPublishesRuntimeEvent(t *testing.T) {
	s := newSessionEventTestServer(t)
	if _, err := s.svc.AppendUserMessage(context.Background(), s.sess.ID, "clear me"); err != nil {
		t.Fatal(err)
	}
	sub := s.events.Subscribe()
	defer sub.Close()

	recorder := httptest.NewRecorder()
	s.engine.ServeHTTP(
		recorder,
		httptest.NewRequest(http.MethodDelete, "/api/v1/sessions/"+s.sess.ID+"/messages", nil),
	)
	if recorder.Code != http.StatusNoContent {
		t.Fatalf("status = %d, want 204 body=%s", recorder.Code, recorder.Body.String())
	}
	select {
	case got := <-sub.Events:
		if got.Kind != event.KindSessionCleared || got.SessionID != s.sess.ID {
			t.Fatalf("runtime event = %#v", got)
		}
	case <-time.After(time.Second):
		t.Fatal("missing session_cleared runtime event")
	}
}

func TestAbortSessionRequestsCancellationForGatewayOwnedRun(t *testing.T) {
	s := newSessionEventTestServer(t)
	lease, err := s.state.Acquire(context.Background(), s.sess.ID, runstate.OwnerGateway)
	if err != nil {
		t.Fatal(err)
	}
	defer lease.Finish()

	recorder := httptest.NewRecorder()
	s.engine.ServeHTTP(
		recorder,
		httptest.NewRequest(http.MethodDelete, "/api/v1/sessions/"+s.sess.ID+"/runs/current", nil),
	)
	if recorder.Code != http.StatusAccepted {
		t.Fatalf("status = %d, want 202 body=%s", recorder.Code, recorder.Body.String())
	}
	select {
	case <-lease.Context().Done():
	case <-time.After(2 * time.Second):
		t.Fatal("gateway lease did not observe the HTTP abort request")
	}
}

func TestGatewayIngestIsIdempotentAndReleasesLeaseAfterDone(t *testing.T) {
	s := newSessionEventTestServer(t)
	lease, err := s.state.Acquire(context.Background(), s.sess.ID, runstate.OwnerGateway)
	if err != nil {
		t.Fatal(err)
	}
	defer lease.Finish()
	lifecycle := s.events.Subscribe()
	defer lifecycle.Close()

	if rec := s.ingest(t, map[string]any{"run_id": lease.RunID(), "start": true}); rec.Code != http.StatusNoContent {
		t.Fatalf("start status = %d body=%s", rec.Code, rec.Body.String())
	}
	delta := map[string]any{
		"run_id": lease.RunID(), "sequence": 1,
		"event": map[string]any{"type": "text_delta", "delta": "once"},
	}
	if rec := s.ingest(t, delta); rec.Code != http.StatusNoContent {
		t.Fatalf("delta status = %d body=%s", rec.Code, rec.Body.String())
	}
	if rec := s.ingest(t, delta); rec.Code != http.StatusNoContent {
		t.Fatalf("duplicate status = %d body=%s", rec.Code, rec.Body.String())
	}
	sub, err := s.turns.Watch(context.Background(), s.sess.ID)
	if err != nil {
		t.Fatalf("Watch() error = %v", err)
	}
	defer sub.Close()
	if rec := s.ingest(t, map[string]any{
		"run_id": lease.RunID(), "sequence": 2,
		"event": map[string]any{"type": "done"},
	}); rec.Code != http.StatusNoContent {
		t.Fatalf("done status = %d body=%s", rec.Code, rec.Body.String())
	}

	select {
	case got := <-sub.Events:
		if got.Kind != event.KindDone {
			t.Fatalf("live event = %s, want done", got.Kind)
		}
	case <-time.After(time.Second):
		t.Fatal("missing live done event")
	}
	if rec := s.ingest(t, map[string]any{
		"run_id": lease.RunID(), "finish": true,
	}); rec.Code != http.StatusNoContent {
		t.Fatalf("finish status = %d body=%s", rec.Code, rec.Body.String())
	}
	running, err := s.state.Running(context.Background(), s.sess.ID)
	if err != nil {
		t.Fatal(err)
	}
	if running {
		t.Fatal("gateway lease still running after finish")
	}
	if rec := s.ingest(t, map[string]any{
		"run_id": lease.RunID(), "finish": true,
	}); rec.Code != http.StatusNoContent {
		t.Fatalf("duplicate finish status = %d body=%s", rec.Code, rec.Body.String())
	}
	replacement, err := s.state.Acquire(context.Background(), s.sess.ID, runstate.OwnerGateway)
	if err != nil {
		t.Fatal(err)
	}
	defer replacement.Finish()
	if rec := s.ingest(t, map[string]any{
		"run_id": replacement.RunID(), "start": true,
	}); rec.Code != http.StatusNoContent {
		t.Fatalf("replacement start status = %d body=%s", rec.Code, rec.Body.String())
	}
	if rec := s.ingest(t, map[string]any{
		"run_id": lease.RunID(), "finish": true,
	}); rec.Code != http.StatusNoContent {
		t.Fatalf("stale finish retry status = %d body=%s", rec.Code, rec.Body.String())
	}
	current, err := s.state.Current(context.Background(), s.sess.ID)
	if err != nil {
		t.Fatal(err)
	}
	if current.RunID != replacement.RunID() {
		t.Fatalf("current run = %s, want replacement %s", current.RunID, replacement.RunID())
	}

	for _, want := range []event.Kind{event.KindRunStarted, event.KindRunFinished} {
		select {
		case got := <-lifecycle.Events:
			if got.Kind != want {
				t.Fatalf("lifecycle event = %s, want %s", got.Kind, want)
			}
		case <-time.After(time.Second):
			t.Fatalf("missing lifecycle event %s", want)
		}
	}
}

func TestGatewayIngestRejectsEventsFromHTTPRunEvenWhenHubMatches(t *testing.T) {
	s := newSessionEventTestServer(t)
	lease, err := s.state.Acquire(context.Background(), s.sess.ID, runstate.OwnerHTTP)
	if err != nil {
		t.Fatal(err)
	}
	defer lease.Finish()
	sub, err := s.turns.Watch(context.Background(), s.sess.ID)
	if err != nil {
		t.Fatal(err)
	}
	defer sub.Close()

	rec := s.ingest(t, map[string]any{
		"run_id": lease.RunID(), "sequence": 1,
		"event": map[string]any{"type": "done"},
	})
	if rec.Code != http.StatusConflict {
		t.Fatalf("status = %d, want 409 body=%s", rec.Code, rec.Body.String())
	}
}

func TestSessionEventsReplaysAndTailsActiveRun(t *testing.T) {
	s := newSessionEventTestServer(t)
	lease, err := s.state.Acquire(context.Background(), s.sess.ID, runstate.OwnerGateway)
	if err != nil {
		t.Fatal(err)
	}
	defer lease.Finish()
	if rec := s.ingest(t, map[string]any{"run_id": lease.RunID(), "start": true}); rec.Code != http.StatusNoContent {
		t.Fatalf("start status = %d body=%s", rec.Code, rec.Body.String())
	}
	if rec := s.ingest(t, map[string]any{
		"run_id": lease.RunID(), "sequence": 1,
		"event": map[string]any{"type": "text_delta", "delta": "replay"},
	}); rec.Code != http.StatusNoContent {
		t.Fatalf("replay status = %d body=%s", rec.Code, rec.Body.String())
	}

	recorder := httptest.NewRecorder()
	done := make(chan struct{})
	go func() {
		defer close(done)
		s.engine.ServeHTTP(
			recorder,
			httptest.NewRequest(http.MethodGet, "/api/v1/sessions/"+s.sess.ID+"/events", nil),
		)
	}()
	time.Sleep(20 * time.Millisecond)
	if rec := s.ingest(t, map[string]any{
		"run_id": lease.RunID(), "sequence": 2,
		"event": map[string]any{"type": "done"},
	}); rec.Code != http.StatusNoContent {
		t.Fatalf("done status = %d body=%s", rec.Code, rec.Body.String())
	}
	select {
	case <-done:
	case <-time.After(time.Second):
		t.Fatal("session event stream did not terminate")
	}
	body := recorder.Body.String()
	if !strings.Contains(body, `"delta":"replay"`) || !strings.Contains(body, `"type":"done"`) {
		t.Fatalf("SSE body = %s", body)
	}
}

func TestSessionEventsReloadsPersistedToolStepThenReplaysCurrentStep(t *testing.T) {
	s := newSessionEventTestServer(t)
	ctx := context.Background()
	if _, err := s.svc.AppendUserMessage(ctx, s.sess.ID, "inspect main.go"); err != nil {
		t.Fatalf("AppendUserMessage() error = %v", err)
	}
	toolCall := cometsdk.ToolCallBlock{
		ID:    "provider-tool-1",
		Name:  "read_file",
		Input: json.RawMessage(`{"path":"main.go"}`),
	}
	_, toolIDs, err := s.svc.AppendAssistantStep(
		ctx,
		s.sess.ID,
		"persisted answer",
		nil,
		[]cometsdk.ToolCallBlock{toolCall},
		nil,
	)
	if err != nil {
		t.Fatalf("AppendAssistantStep() error = %v", err)
	}
	persistedToolID := toolIDs[toolCall.ID]
	if err := s.svc.UpdateToolCallResult(ctx, persistedToolID, "package main", 5, nil); err != nil {
		t.Fatalf("UpdateToolCallResult() error = %v", err)
	}
	if _, err := s.svc.AppendToolResultMessage(ctx, s.sess.ID, persistedToolID, "package main", false); err != nil {
		t.Fatalf("AppendToolResultMessage() error = %v", err)
	}

	transcript := httptest.NewRecorder()
	s.engine.ServeHTTP(
		transcript,
		httptest.NewRequest(http.MethodGet, "/api/v1/sessions/"+s.sess.ID+"/messages", nil),
	)
	if transcript.Code != http.StatusOK {
		t.Fatalf("transcript status = %d body=%s", transcript.Code, transcript.Body.String())
	}
	if body := transcript.Body.String(); !strings.Contains(body, `"type":"tool"`) || !strings.Contains(body, "persisted answer") {
		t.Fatalf("transcript omitted persisted tool step: %s", body)
	}

	lease, err := s.state.Acquire(ctx, s.sess.ID, runstate.OwnerGateway)
	if err != nil {
		t.Fatal(err)
	}
	defer lease.Finish()
	packets := []map[string]any{
		{"run_id": lease.RunID(), "start": true},
		{
			"run_id": lease.RunID(), "sequence": 1,
			"event": map[string]any{"type": "text_delta", "delta": "persisted answer"},
		},
		{
			"run_id": lease.RunID(), "sequence": 2,
			"event": map[string]any{"type": "step_finish", "usage": map[string]any{}},
		},
		{
			"run_id": lease.RunID(), "sequence": 3,
			"event": map[string]any{"type": "turn_status", "phase": "continuing"},
		},
		{
			"run_id": lease.RunID(), "sequence": 4,
			"event": map[string]any{"type": "text_delta", "delta": "current answer"},
		},
	}
	for _, packet := range packets {
		if rec := s.ingest(t, packet); rec.Code != http.StatusNoContent {
			t.Fatalf("ingest status = %d body=%s", rec.Code, rec.Body.String())
		}
	}

	eventsRecorder := httptest.NewRecorder()
	streamDone := make(chan struct{})
	go func() {
		defer close(streamDone)
		s.engine.ServeHTTP(
			eventsRecorder,
			httptest.NewRequest(http.MethodGet, "/api/v1/sessions/"+s.sess.ID+"/events", nil),
		)
	}()
	time.Sleep(20 * time.Millisecond)
	if rec := s.ingest(t, map[string]any{
		"run_id": lease.RunID(), "sequence": 5,
		"event": map[string]any{"type": "done"},
	}); rec.Code != http.StatusNoContent {
		t.Fatalf("done status = %d body=%s", rec.Code, rec.Body.String())
	}
	select {
	case <-streamDone:
	case <-time.After(time.Second):
		t.Fatal("reloaded event stream did not terminate")
	}
	eventsBody := eventsRecorder.Body.String()
	if !strings.Contains(eventsBody, "current answer") || !strings.Contains(eventsBody, `"type":"done"`) {
		t.Fatalf("event stream omitted current replay: %s", eventsBody)
	}
	if strings.Contains(eventsBody, "persisted answer") || strings.Contains(eventsBody, `"type":"step_finish"`) {
		t.Fatalf("event stream replayed persisted step: %s", eventsBody)
	}
}

func TestRenderArtifactSSEAndTranscriptReplay(t *testing.T) {
	s := newSessionEventTestServer(t)
	id := s.sess.ID
	title := strings.Repeat("圖", 120)
	const start = `<button onclick="this.textContent='✓'">`
	const end = "\n界</button>"
	html := start + strings.Repeat("&", (256<<10)-len(start)-len(end)) + end
	input, err := json.Marshal(map[string]string{"title": title, "html": html})
	if err != nil {
		t.Fatal(err)
	}
	call := cometsdk.ToolCallBlock{ID: "preview", Name: "render_artifact", Input: input}
	checkSSE := func(ev event.Event) {
		t.Helper()
		rec := httptest.NewRecorder()
		if err := writeSSE(rec, ev); err != nil {
			t.Fatal(err)
		}
		frames := parseSSEDataFrames(rec.Body.String())
		if len(frames) != 1 {
			t.Fatalf("got %d SSE frames", len(frames))
		}
		var got struct {
			Type, Tool string
			Input      map[string]string
		}
		if err := json.Unmarshal(frames[0], &got); err != nil {
			t.Fatal(err)
		}
		if got.Type != "tool_call" || got.Tool != call.Name || got.Input["title"] != title || got.Input["html"] != html {
			t.Fatalf("SSE tool input changed: %d HTML bytes", len(got.Input["html"]))
		}
	}
	hub := event.NewSessionHub()
	hub.Start(id, "run")
	defer hub.Finish(id, "run")
	live, ok := hub.Subscribe(id, "run")
	if !ok {
		t.Fatal("live subscription failed")
	}
	defer live.Close()
	hub.Publish(id, "run", event.ToolCall(call.ID, call.Name, input))
	select {
	case ev := <-live.Events:
		checkSSE(ev)
	case <-time.After(2 * time.Second):
		t.Fatal("missing live tool call")
	}
	replay, ok := hub.Subscribe(id, "run")
	if !ok {
		t.Fatal("replay subscription failed")
	}
	defer replay.Close()
	if len(replay.Replay) != 1 {
		t.Fatalf("got %d replay events", len(replay.Replay))
	}
	checkSSE(replay.Replay[0])

	ctx := t.Context()
	if _, err := s.svc.AppendUserMessage(ctx, id, "Show a button"); err != nil {
		t.Fatal(err)
	}
	_, ids, err := s.svc.AppendAssistantStep(ctx, id, "", nil, []cometsdk.ToolCallBlock{call}, nil)
	if err != nil {
		t.Fatal(err)
	}
	if err := s.svc.UpdateToolCallResult(ctx, ids[call.ID], "Preview ready", 1, nil); err != nil {
		t.Fatal(err)
	}
	if _, err := s.svc.AppendToolResultMessage(ctx, id, ids[call.ID], "Preview ready", false); err != nil {
		t.Fatal(err)
	}
	rec := httptest.NewRecorder()
	s.engine.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/v1/sessions/"+id+"/messages", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("transcript status = %d", rec.Code)
	}
	var transcript transcriptResponse
	decodeJSON(t, rec.Body.Bytes(), &transcript)
	for _, item := range transcript.Items {
		if item.Type != "tool" {
			continue
		}
		args, ok := item.ToolInput.(map[string]any)
		if !ok || args["title"] != title || args["html"] != html || item.ToolOutput != "Preview ready" {
			t.Fatal("persisted preview input or output changed")
		}
		return
	}
	t.Fatal("no tool in transcript")
}
