package server

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/Cometline/cometline/cometmind/internal/agent"
	"github.com/Cometline/cometline/cometmind/internal/config"
	"github.com/Cometline/cometline/cometmind/internal/event"
	"github.com/Cometline/cometline/cometmind/internal/session"
	"github.com/Cometline/cometline/cometmind/internal/sqlite"
	"github.com/Cometline/cometline/cometmind/internal/tools/spaces"
	"github.com/Cometline/cometline/cometmind/internal/turn"
	"github.com/gin-gonic/gin"
)

func TestHandoffRejectsAPersonaThatIsNotInstalled(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("COMETMIND_DATA_DIR", dir)
	raw := []byte(`{"app":{"personas":{"custom":[{"id":"minako","name":"Minako"}]}}}`)
	if err := os.WriteFile(filepath.Join(dir, "cometline-desktop.json"), raw, 0o600); err != nil {
		t.Fatal(err)
	}
	engine, svc, cleanup := newTestEngine(t, handoffRunner)
	defer cleanup()

	ws := ensureTempWorkspace(t, svc)
	orb, err := svc.NewSessionInSpace(t.Context(), ws.ID, "model", "provider", "user", "orb")
	if err != nil {
		t.Fatal(err)
	}
	rec := postHandoffRaw(t, engine, orb.ID, "souma", "read README.md")
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status = %d body = %s, want 400", rec.Code, rec.Body.String())
	}
	if strings.Contains(rec.Body.String(), `"session_id"`) {
		t.Fatalf("body = %s, want no new chat", rec.Body.String())
	}
}

func TestHandoffLeavesACardWithoutCopyingTheTranscript(t *testing.T) {
	installHandoffPeople(t)
	engine, svc, cleanup := newTestEngine(t, handoffRunner)
	defer cleanup()

	ws := ensureTempWorkspace(t, svc)
	minako, err := svc.NewSessionInSpace(t.Context(), ws.ID, "model", "provider", "user", "minako")
	if err != nil {
		t.Fatal(err)
	}
	card := postHandoff(t, engine, minako.ID, "souma", "what is 2+2")
	if card.Status != "pending" || card.SessionID == "" || card.Reply != "" {
		t.Fatalf("card = %+v, want pending and a session id", card)
	}
	waitForTranscript(t, engine, card.SessionID, "4")
	target, err := svc.GetSession(t.Context(), card.SessionID)
	if err != nil {
		t.Fatal(err)
	}
	if target.WorkspaceID != minako.WorkspaceID {
		t.Fatalf("target workspace = %s, want caller workspace %s", target.WorkspaceID, minako.WorkspaceID)
	}
	if target.Title != "what is 2+2" {
		t.Fatalf("target title = %q, want the question", target.Title)
	}
	if strings.Contains(transcriptText(t, engine, minako.ID), "what is 2+2") {
		t.Fatalf("minako transcript = %q, want no copied user turn", transcriptText(t, engine, minako.ID))
	}
}

func TestSecondHandoffInTheSameTurnSucceeds(t *testing.T) {
	installHandoffPeople(t)
	engine, svc, cleanup := newTestEngine(t, handoffRunner)
	defer cleanup()
	ws := ensureTempWorkspace(t, svc)
	minako, err := svc.NewSessionInSpace(t.Context(), ws.ID, "model", "provider", "user", "minako")
	if err != nil {
		t.Fatal(err)
	}
	postHandoff(t, engine, minako.ID, "souma", "what is 2+2")
	card := postHandoff(t, engine, minako.ID, "souma", "again")
	if card.Status != "pending" || card.SessionID == "" {
		t.Fatalf("second card = %+v, want pending and a session id", card)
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
			var users []string
			for i := len(rows) - 1; i >= 0; i-- {
				if rows[i].Role == "user" {
					users = append(users, session.DisplayTextFromStoredContent(rows[i].Content))
				}
			}
			last := ""
			if len(users) > 0 {
				last = users[0]
			}
			reply := "4"
			switch {
			case strings.Contains(strings.Join(users, "\n"), "why") && !strings.Contains(last, "status:"):
				reply = "because"
			case strings.Contains(last, "status: completed"):
				reply = "4"
				if i := strings.Index(last, "reply: "); i >= 0 {
					reply = strings.TrimSpace(last[i+len("reply: "):])
				}
			case spaces.Persona(sess) == "souma" && !strings.Contains(last, "status:"):
				if _, err := handoff(ctx, turn.ID, spaces.HandoffRequest{ToPersonaID: "minako", Text: "why"}); err != nil {
					return err
				}
				reply = "asked"
			case strings.Contains(last, "ask souma"):
				if _, err := handoff(ctx, turn.ID, spaces.HandoffRequest{ToPersonaID: "souma", Text: "what is 2+2"}); err != nil {
					return err
				}
				reply = "asked"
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
	if !strings.Contains(rec.Body.String(), "asked") {
		t.Fatalf("stream = %s", rec.Body.String())
	}
	transcript := waitForTranscript(t, engine, minako.ID, "because")
	if !strings.Contains(transcript, "Souma: why") {
		sessions, err := svc.ListSessionsInSpace(t.Context(), "", "souma")
		if err != nil {
			t.Fatal(err)
		}
		for _, sess := range sessions {
			body := transcriptText(t, engine, sess.ID)
			if strings.Contains(body, "why") {
				t.Fatalf("souma transcript = %s\nminako transcript = %s", body, transcript)
			}
		}
		t.Fatalf("minako transcript = %s", transcript)
	}
}

func TestHandoffLimitStopsTheSeventhAsk(t *testing.T) {
	installHandoffPeople(t)
	var handoff spaces.HandoffFunc
	var store *session.Service
	engine, svc, cleanup := newHandoffEngine(t, func(sess session.Session, path string, mode session.AgentMode) (Runner, error) {
		return fakeRunner(func(ctx context.Context, turn session.AgentTurn, ch chan<- event.Event) error {
			to := "souma"
			if spaces.Persona(sess) == "souma" {
				to = "minako"
			}
			_, err := handoff(ctx, turn.ID, spaces.HandoffRequest{ToPersonaID: to, Text: "again"})
			if err != nil {
				ch <- event.TextDelta(err.Error())
				_, _, _ = store.AppendAssistantStep(ctx, turn.ID, err.Error(), nil, nil, nil)
				return nil
			}
			ch <- event.TextDelta("loop")
			_, _, err = store.AppendAssistantStep(ctx, turn.ID, "loop", nil, nil, nil)
			return err
		}), nil
	}, &handoff)
	store = svc
	defer cleanup()
	ws := ensureTempWorkspace(t, svc)
	minako := spaceSession(t, svc, ws.ID, "minako")
	card := postHandoff(t, engine, minako.ID, "souma", "start")
	found := card.Status == "pending" && strings.Contains(waitForEitherTranscript(t, engine, []string{minako.ID, card.SessionID}, "handoff limit reached"), "handoff limit reached")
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

func TestHandoffReplyBoundaryMatchesDesktop(t *testing.T) {
	t.Parallel()
	if handoffReplyBoundary != "cometmind:handoff-reply:v1" {
		t.Fatalf("boundary = %q, desktop parser expects cometmind:handoff-reply:v1", handoffReplyBoundary)
	}
}

func TestLateHandoffResultStartsAnotherCallerRun(t *testing.T) {
	installHandoffPeople(t)
	release := make(chan struct{})
	var runs atomic.Int32
	var saw atomic.Bool
	var store *session.Service
	engine, svc, cleanup := newTestEngine(t, func(sess session.Session, workspacePath string, mode session.AgentMode) (Runner, error) {
		return fakeRunner(func(ctx context.Context, turn session.AgentTurn, ch chan<- event.Event) error {
			n := runs.Add(1)
			if spaces.Persona(sess) != "minako" && n == 1 {
				<-release
			}
			if block := agent.HandoffResultFromContext(ctx); block != "" {
				if !strings.Contains(block, "status: completed") || !strings.Contains(block, "reply: done") {
					t.Errorf("follow-up context = %q", block)
				}
				saw.Store(true)
			}
			ch <- event.TextDelta("done")
			_, _, err := store.AppendAssistantStep(ctx, turn.ID, "done", nil, nil, nil)
			return err
		}), nil
	})
	store = svc
	defer cleanup()
	ws := ensureTempWorkspace(t, svc)
	minako := spaceSession(t, svc, ws.ID, "minako")
	req := httptest.NewRequest(http.MethodPost, "/api/v1/sessions/"+minako.ID+"/messages", bytes.NewBufferString(`{"text":"ask"}`))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	done := make(chan struct{})
	go func() {
		engine.ServeHTTP(rec, req)
		close(done)
	}()
	time.Sleep(30 * time.Millisecond)
	card := postHandoff(t, engine, minako.ID, "souma", "later")
	close(release)
	select {
	case <-done:
	case <-time.After(5 * time.Second):
		t.Fatal("caller run did not finish")
	}
	body := waitForTranscript(t, engine, minako.ID, handoffReplyBoundary)
	if card.HandoffID == "" {
		t.Fatal("accepted handoff missing id")
	}
	want := event.HandoffReply{HandoffID: card.HandoffID, PersonaID: "souma", SessionID: card.SessionID, Status: "completed"}
	marker, err := json.Marshal(want)
	if err != nil {
		t.Fatal(err)
	}
	assertHandoffMarker(t, svc, minako.ID, marker)
	if strings.Contains(body, "status: completed") || strings.Contains(body, "session_id:") {
		t.Fatalf("caller transcript shows the handoff result as a user turn: %s", body)
	}
	deadline := time.Now().Add(5 * time.Second)
	for !saw.Load() && time.Now().Before(deadline) {
		time.Sleep(10 * time.Millisecond)
	}
	if !saw.Load() {
		t.Fatal("follow-up did not receive the handoff result")
	}
}

func TestSecondResultAfterFollowUpCheckStartsAnotherRun(t *testing.T) {
	installHandoffPeople(t)
	release := make(chan struct{})
	var followUps atomic.Int32
	var store *session.Service
	engine, svc, cleanup := newTestEngine(t, func(sess session.Session, workspacePath string, mode session.AgentMode) (Runner, error) {
		return fakeRunner(func(ctx context.Context, turn session.AgentTurn, ch chan<- event.Event) error {
			rows, err := store.ListMessageRows(ctx, turn.ID)
			if err != nil {
				return err
			}
			seen := 0
			for _, row := range rows {
				if row.Role == "assistant" && strings.Contains(session.DisplayTextFromStoredContent(row.Content), "seen") {
					seen++
				}
			}
			if spaces.Persona(sess) == "minako" && seen > 0 {
				if followUps.Add(1) == 1 {
					<-release
				}
			}
			ch <- event.TextDelta("seen")
			_, _, err = store.AppendAssistantStep(ctx, turn.ID, "seen", nil, nil, nil)
			return err
		}), nil
	})
	store = svc
	defer cleanup()
	ws := ensureTempWorkspace(t, svc)
	minako := spaceSession(t, svc, ws.ID, "minako")
	postHandoff(t, engine, minako.ID, "souma", "one")
	waitForTranscript(t, engine, minako.ID, "seen")
	second := postHandoff(t, engine, minako.ID, "souma", "two")
	waitForTranscript(t, engine, second.SessionID, "seen")
	close(release)
	body := waitForCount(t, engine, minako.ID, `"text":"seen"`, 2)
	if strings.Count(body, handoffReplyBoundary) < 2 {
		t.Fatalf("caller transcript = %s, want a reply boundary for each follow-up", body)
	}
	if strings.Contains(body, "status: completed") || strings.Contains(body, "session_id:") {
		t.Fatalf("caller transcript shows the handoff result as a user turn: %s", body)
	}
}

func TestBusyTargetQueuesTheHandoffQuestion(t *testing.T) {
	installHandoffPeople(t)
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
	if rec.Code != http.StatusCreated || !strings.Contains(rec.Body.String(), `"status":"pending"`) || !strings.Contains(rec.Body.String(), souma.ID) {
		t.Fatalf("status = %d body = %s", rec.Code, rec.Body.String())
	}
	if strings.Contains(transcriptText(t, engine, souma.ID), "hello") {
		t.Fatal("busy target wrote the question before the running turn popped it")
	}
}

func TestMissingTargetSessionContinuesTheSameHandoffChat(t *testing.T) {
	installHandoffPeople(t)
	engine, svc, cleanup := newTestEngine(t, func(sess session.Session, path string, mode session.AgentMode) (Runner, error) {
		return fakeRunner(func(ctx context.Context, turn session.AgentTurn, ch chan<- event.Event) error {
			ch <- event.TextDelta("ok")
			return nil
		}), nil
	})
	defer cleanup()
	ws := ensureTempWorkspace(t, svc)
	from := spaceSession(t, svc, ws.ID, "minako")
	first := postHandoff(t, engine, from.ID, "souma", "first")
	second := postHandoff(t, engine, from.ID, "souma", "second")
	if second.SessionID != first.SessionID {
		t.Fatalf("continued session = %s, want %s", second.SessionID, first.SessionID)
	}
	body := `{"to_persona_id":"souma","text":"fresh","new_session":true}`
	req := httptest.NewRequest(http.MethodPost, "/api/v1/sessions/"+from.ID+"/handoffs", strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	engine.ServeHTTP(rec, req)
	if rec.Code != http.StatusCreated {
		t.Fatalf("new session status = %d body = %s", rec.Code, rec.Body.String())
	}
	var created handoffCardBody
	decodeJSON(t, rec.Body.Bytes(), &created)
	if created.SessionID == "" || created.SessionID == first.SessionID {
		t.Fatalf("new_session card = %+v", created)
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
	if first.Status != "pending" {
		t.Fatalf("card = %+v, want pending", first)
	}
	waitForTranscript(t, engine, first.SessionID, "4")
	if _, err := svc.AppendUserMessage(t.Context(), from.ID, "follow up"); err != nil {
		t.Fatal(err)
	}
	rec := continueHandoff(engine, from.ID, first.SessionID)
	if rec.Code != http.StatusCreated {
		t.Fatalf("continue status = %d body = %s", rec.Code, rec.Body)
	}
	var card handoffCardBody
	decodeJSON(t, rec.Body.Bytes(), &card)
	if card.SessionID != first.SessionID || card.Status != "pending" {
		t.Fatalf("continued card = %+v", card)
	}
	waitForCount(t, engine, card.SessionID, `"type":"assistant"`, 2)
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
	engine, err := newTestServer(sqlDB, Deps{
		Config: &config.Config{
			DefaultProviderID: "test-provider",
			DefaultModelID:    "test-model",
			MaxSteps:          8,
		},
		Sessions: svc,
		BindHandoff: func(fn spaces.HandoffFunc) {
			*handoff = fn
		},
	}, newRunner)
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
	HandoffID string `json:"handoff_id"`
	SessionID string `json:"session_id"`
	Status    string `json:"status"`
	Reply     string `json:"reply"`
}

func waitForEitherTranscript(t *testing.T, engine http.Handler, sessionIDs []string, want string) string {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	var body string
	for time.Now().Before(deadline) {
		for _, sessionID := range sessionIDs {
			body = transcriptText(t, engine, sessionID)
			if strings.Contains(body, want) {
				return body
			}
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatalf("transcript = %s, want %q", body, want)
	return body
}

func waitForCount(t *testing.T, engine http.Handler, sessionID, needle string, n int) string {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	var body string
	for time.Now().Before(deadline) {
		body = transcriptText(t, engine, sessionID)
		if strings.Count(body, needle) >= n {
			return body
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatalf("transcript = %s, want %d %q", body, n, needle)
	return body
}

func waitForTranscript(t *testing.T, engine http.Handler, sessionID, want string) string {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	var body string
	for time.Now().Before(deadline) {
		body = transcriptText(t, engine, sessionID)
		if strings.Contains(body, want) {
			return body
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatalf("transcript = %s, want %q", body, want)
	return body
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

func TestRunningCallerCorrelatesIdenticalBusyHandoffs(t *testing.T) {
	installHandoffPeople(t)
	ctx := t.Context()
	db, err := sqlite.Open(ctx, filepath.Join(t.TempDir(), "runs.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	svc := session.New(db)
	hold := make(chan struct{})
	turns := newTestTurns(ctx, db, turn.Deps{Sessions: svc}, func(session.Session, string, session.AgentMode) (Runner, error) {
		return fakeRunner(func(ctx context.Context, _ session.AgentTurn, _ chan<- event.Event) error {
			select {
			case <-hold:
			case <-ctx.Done():
			}
			return nil
		}), nil
	})
	app := &App{sessions: svc, turns: turns}
	ws := ensureTempWorkspace(t, svc)
	caller := spaceSession(t, svc, ws.ID, "minako")
	target := spaceSession(t, svc, ws.ID, "souma")
	occupy := func(sess session.Session) func() {
		sub, err := turns.Submit(ctx, turn.Request{Session: sess, Message: turn.Message{Text: "hold"}})
		if err != nil || sub.Turn == nil {
			t.Fatalf("Submit() = %+v, %v", sub, err)
		}
		return sub.Turn.Close
	}
	defer occupy(caller)()
	stopTarget := occupy(target)
	ask := func() string {
		card, err := app.Handoff(ctx, caller.ID, spaces.HandoffRequest{ToPersonaID: "souma", TargetSessionID: target.ID, Text: "same"})
		if err != nil || card.HandoffID == "" || card.SessionID != target.ID || card.Status != "pending" {
			t.Fatalf("accept: %+v %v", card, err)
		}
		return card.HandoffID
	}
	first, second := ask(), ask()
	if first == second {
		t.Fatal("reused handoff id")
	}
	app.handoffs.Lock()
	pending := append([]*pendingHandoff(nil), app.handoffRuns[caller.ID]...)
	app.handoffs.Unlock()
	if len(pending) != 2 {
		t.Fatalf("pending = %d", len(pending))
	}
	for i := range 2 {
		pop, err := turns.Take(ctx, target.ID)
		if err != nil || !pop.Applied || pop.Event.Handoff != nil {
			t.Fatalf("question pop: %+v %v", pop, err)
		}
		if i == 0 {
			if _, _, err := svc.AppendAssistantStep(ctx, target.ID, "private answer", nil, nil, nil); err != nil {
				t.Fatal(err)
			}
		}
	}
	stopTarget()
	for _, item := range pending {
		select {
		case <-item.done:
		case <-time.After(5 * time.Second):
			t.Fatal("handoff did not finish")
		}
	}
	statuses := map[string]string{first: "completed", second: "failed"}
	for range 2 {
		pop, err := turns.Take(ctx, caller.ID)
		if err != nil || !pop.Applied || pop.Event.Handoff == nil {
			t.Fatalf("reply pop: %+v %v", pop, err)
		}
		h := pop.Event.Handoff
		if h.Status != statuses[h.HandoffID] || h.SessionID != target.ID || h.PersonaID != "souma" {
			t.Fatalf("wrong correlation: %+v", h)
		}
		delete(statuses, h.HandoffID)
		wire, err := json.Marshal(pop.Event)
		if err != nil {
			t.Fatal(err)
		}
		var payload struct {
			Handoff json.RawMessage `json:"handoff"`
			Source  string          `json:"source"`
		}
		decodeJSON(t, wire, &payload)
		var fields map[string]string
		decodeJSON(t, payload.Handoff, &fields)
		if payload.Source != "handoff" || len(fields) != 4 || fields["handoff_id"] != h.HandoffID || fields["status"] != h.Status || fields["persona_id"] != "souma" || fields["session_id"] != target.ID {
			t.Fatalf("wire = %s", wire)
		}
		assertHandoffMarker(t, svc, caller.ID, payload.Handoff)
		detail := "reply: private answer"
		if h.Status == "failed" {
			detail = "error: handoff returned no reply"
		}
		want := agent.FormatHandoffResultsBlock("session_id: " + target.ID + "\nstatus: " + h.Status + "\n" + detail)
		if strings.Contains(string(wire), "private answer") || strings.Contains(string(wire), "handoff returned no reply") || pop.HandoffNudge != want {
			t.Fatalf("wire=%s nudge=%q", wire, pop.HandoffNudge)
		}
	}
}

func assertHandoffMarker(t *testing.T, svc *session.Service, callerID string, metadata []byte) {
	t.Helper()
	rows, err := svc.ListMessageRows(t.Context(), callerID)
	if err != nil {
		t.Fatal(err)
	}
	for _, row := range rows {
		if row.Role == "system" && row.Content == handoffReplyBoundary+" "+string(metadata) {
			return
		}
	}
	t.Fatalf("missing handoff marker for %s", metadata)
}
