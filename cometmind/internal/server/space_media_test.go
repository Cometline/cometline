package server

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/Cometline/cometline/cometmind/internal/event"
	"github.com/Cometline/cometline/cometmind/internal/media"
	"github.com/Cometline/cometline/cometmind/internal/session"
)

func TestSpaceFileListHidesAnotherSpacesUpload(t *testing.T) {
	t.Setenv("COMETMIND_DATA_DIR", t.TempDir())
	engine, svc, cleanup := newTestEngine(t, func(sess session.Session, workspacePath string, mode session.AgentMode) (Runner, error) {
		return fakeRunner(func(ctx context.Context, turn session.AgentTurn, ch chan<- event.Event) error {
			ch <- event.Done()
			return nil
		}), nil
	})
	defer cleanup()

	ws, err := svc.EnsureWorkspace(context.Background(), t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	souma, err := svc.NewSessionInSpace(context.Background(), ws.ID, "model", "provider", "user", "souma")
	if err != nil {
		t.Fatal(err)
	}
	png := []byte{0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d}
	ref, err := media.RegisterBytes(souma.ID, "image/png", "souma upload", png)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.AppendUserUpload(context.Background(), souma.ID, session.ContentBlock{
		Type: "image", ID: ref.ID, MediaType: ref.MediaType, Alt: ref.Alt,
	}); err != nil {
		t.Fatal(err)
	}

	rec := httptest.NewRecorder()
	engine.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/v1/media?persona_id=minako", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("list status = %d body=%s", rec.Code, rec.Body.String())
	}
	var listed struct {
		Items []sessionMediaResource `json:"items"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &listed); err != nil {
		t.Fatal(err)
	}
	for _, item := range listed.Items {
		if item.ID == ref.ID {
			t.Fatalf("minako list included souma upload %+v", listed.Items)
		}
	}
}

func TestSpaceMediaReadRequiresOwnerOrExplicitSessionGrant(t *testing.T) {
	t.Setenv("COMETMIND_DATA_DIR", t.TempDir())
	engine, svc, cleanup := newTestEngine(t, func(session.Session, string, session.AgentMode) (Runner, error) {
		return &noopRunner{}, nil
	})
	defer cleanup()
	ctx := t.Context()
	path := t.TempDir()
	owner := createSpaceSession(t, engine, path, "souma", "source")
	reader := createSpaceSession(t, engine, path, "minako", "target")
	other := createSpaceSession(t, engine, path, "minako", "unrelated")
	png := []byte{0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d}
	ref, err := media.RegisterBytes(owner.ID, "image/png", "private", png)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.AppendUserUpload(ctx, owner.ID, session.ContentBlock{ID: ref.ID, MediaType: ref.MediaType}); err != nil {
		t.Fatal(err)
	}
	if err := svc.GrantMediaRead(other.ID, reader.ID, ref.ID); err == nil {
		t.Error("non-owner granted access")
	}
	if err := svc.GrantMediaRead(reader.ID, owner.ID, ref.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.ReadySessionImage(ctx, reader.ID, ref.ID); err != nil {
		t.Errorf("granted image unavailable to receiving turn: %v", err)
	}
	if _, err := svc.ImportMedia(ctx, other.ID, ref.ID); err == nil {
		t.Error("cross-space import succeeded")
	}
	for url, want := range map[string]int{
		"/media/" + ref.ID + "/content?persona_id=souma":                     http.StatusOK,
		"/media/" + ref.ID + "/content?persona_id=minako":                    http.StatusNotFound,
		"/sessions/" + owner.ID + "/media/" + ref.ID + "?persona_id=minako":  http.StatusNotFound,
		"/sessions/" + other.ID + "/media/" + ref.ID + "?persona_id=minako":  http.StatusNotFound,
		"/sessions/" + reader.ID + "/media/" + ref.ID + "?persona_id=minako": http.StatusOK,
	} {
		rec := httptest.NewRecorder()
		engine.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/v1"+url, nil))
		if rec.Code != want || (want == http.StatusOK && !bytes.Equal(rec.Body.Bytes(), png)) {
			t.Errorf("GET %s = %d, want %d", url, rec.Code, want)
		}
	}
	if got := listSpaceUploads(t, engine, "minako"); len(got) != 0 {
		t.Errorf("granted file appeared in gallery: %+v", got)
	}
}

func TestHandoffMakesOneOwnedFileReadable(t *testing.T) {
	t.Setenv("COMETMIND_DATA_DIR", t.TempDir())
	engine, svc, cleanup := newTestEngine(t, func(sess session.Session, workspacePath string, mode session.AgentMode) (Runner, error) {
		return fakeRunner(func(ctx context.Context, turn session.AgentTurn, ch chan<- event.Event) error {
			ch <- event.TextDelta("4")
			ch <- event.Done()
			return nil
		}), nil
	})
	defer cleanup()

	ws, err := svc.EnsureWorkspace(context.Background(), t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	minako, err := svc.NewSessionInSpace(context.Background(), ws.ID, "model", "provider", "user", "minako")
	if err != nil {
		t.Fatal(err)
	}
	png := []byte{0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d}
	ref, err := media.RegisterBytes(minako.ID, "image/png", "minako upload", png)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.AppendUserUpload(context.Background(), minako.ID, session.ContentBlock{
		Type: "image", ID: ref.ID, MediaType: ref.MediaType, Alt: ref.Alt,
	}); err != nil {
		t.Fatal(err)
	}
	before := listSpaceUploads(t, engine, "souma")

	body := `{"to_persona_id":"souma","text":"look at this","file_ids":[` + mustJSON(ref.ID) + `]}`
	req := httptest.NewRequest(http.MethodPost, "/api/v1/sessions/"+minako.ID+"/handoffs", bytes.NewBufferString(body))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	engine.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK && rec.Code != http.StatusCreated {
		t.Fatalf("handoff status = %d body=%s", rec.Code, rec.Body.String())
	}
	var card struct {
		SessionID string `json:"session_id"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &card); err != nil {
		t.Fatal(err)
	}
	if card.SessionID == "" {
		t.Fatalf("handoff card = %s, want souma session id", rec.Body.String())
	}

	readReq := httptest.NewRequest(http.MethodGet, "/api/v1/sessions/"+card.SessionID+"/media/"+ref.ID, nil)
	readRec := httptest.NewRecorder()
	engine.ServeHTTP(readRec, readReq)
	if readRec.Code != http.StatusOK {
		t.Fatalf("souma read status = %d body=%s", readRec.Code, readRec.Body.String())
	}
	if !bytes.Equal(readRec.Body.Bytes(), png) {
		t.Fatalf("souma read %d bytes, want the owned file", readRec.Body.Len())
	}

	after := listSpaceUploads(t, engine, "souma")
	if len(after) != len(before) {
		t.Fatalf("souma upload list grew from %d to %d", len(before), len(after))
	}
}

func listSpaceUploads(t *testing.T, engine http.Handler, personaID string) []sessionMediaResource {
	t.Helper()
	rec := httptest.NewRecorder()
	engine.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/v1/media?persona_id="+personaID, nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("list %s status = %d body=%s", personaID, rec.Code, rec.Body.String())
	}
	var listed struct {
		Items []sessionMediaResource `json:"items"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &listed); err != nil {
		t.Fatal(err)
	}
	return listed.Items
}
