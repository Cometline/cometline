package server

import (
	"bytes"
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/Cometline/cometline/cometmind/internal/config"
	"github.com/Cometline/cometline/cometmind/internal/event"
	"github.com/Cometline/cometline/cometmind/internal/memory"
	"github.com/Cometline/cometline/cometmind/internal/runstate"
	"github.com/Cometline/cometline/cometmind/internal/session"
	"github.com/Cometline/cometline/cometmind/internal/sqlite"
	"github.com/gin-gonic/gin"
)

func TestSpaceSeesOnlyItsOwnMemories(t *testing.T) {
	gin.SetMode(gin.TestMode)
	sqlDB, err := sqlite.Open(context.Background(), ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer sqlDB.Close()

	cfg := config.Defaults()
	cfg.Memory.Enabled = true
	cfg.Memory.AutoRetrieve = true
	sessions := session.New(sqlDB)
	mem, err := memory.NewService(sqlDB, cfg.MemorySettings(), memFakeProvider{}, sessions)
	if err != nil {
		t.Fatal(err)
	}
	mem.SetEmbedder(spaceLexicalEmbedder{})
	engine, err := New(Deps{
		Config:   cfg,
		Sessions: sessions,
		Memory:   mem,
		Events:   event.NewHub(),
		NewRunner: func(session.Session, string, session.AgentMode) (Runner, error) {
			return &noopRunner{}, nil
		},
		Runs: NewRunManager(runstate.New(sqlDB)),
	})
	if err != nil {
		t.Fatal(err)
	}

	storeSpaceMemory(t, engine, "minako", "fact", "User timezone is Asia/Taipei")
	storeSpaceMemory(t, engine, "minako", "note", "Cometline split lives with Minako")

	souma := retrieveSpaceMemories(t, engine, "souma", "timezone Cometline split")
	if strings.Contains(souma, "User timezone is Asia/Taipei") {
		t.Fatalf("souma retrieval included Minako's fact: %s", souma)
	}
	if strings.Contains(souma, "Cometline split lives with Minako") {
		t.Fatalf("souma retrieval included Minako's note: %s", souma)
	}

	minako := retrieveSpaceMemories(t, engine, "minako", "timezone Cometline split")
	if !strings.Contains(minako, "User timezone is Asia/Taipei") || !strings.Contains(minako, "Cometline split lives with Minako") {
		t.Fatalf("minako retrieval = %s, want timezone and note", minako)
	}

	private, err := mem.CreateManualInSpace(t.Context(), "minako", "Cometline split priority", "note", "", "", 100)
	if err != nil {
		t.Fatal(err)
	}
	fact, err := mem.CreateManualInSpace(t.Context(), "minako", "User lives in Taipei", "fact", "", "", 100)
	if err != nil {
		t.Fatal(err)
	}
	list := httptest.NewRecorder()
	engine.ServeHTTP(list, httptest.NewRequest(http.MethodGet, "/api/v1/memories?persona_id=souma", nil))
	if list.Code != http.StatusOK || strings.Contains(list.Body.String(), "Cometline") || strings.Contains(list.Body.String(), "Asia/Taipei") || strings.Contains(list.Body.String(), "Taipei") {
		t.Errorf("Souma list should hide Minako memories: %s", list.Body)
	}
	got, err := mem.SearchInSpace(t.Context(), "souma", "timezone Cometline split", 1)
	if err != nil || len(got) != 0 {
		t.Errorf("search with limit 1: got %+v, err = %v", got, err)
	}
	sess := createSpaceSession(t, engine, t.TempDir(), "souma", "turn")
	prompt, err := mem.RetrieveForTurn(t.Context(), sess.ID, "timezone Cometline split", 500)
	if err != nil || len(prompt.Records) != 0 {
		t.Errorf("Souma prompt should hide Minako memories: %+v, err = %v", prompt.Records, err)
	}
	delNote := httptest.NewRecorder()
	engine.ServeHTTP(delNote, httptest.NewRequest(http.MethodDelete, "/api/v1/memories/"+private.ID+"?persona_id=souma", nil))
	if delNote.Code != http.StatusNotFound {
		t.Errorf("deleting another persona's note: got %d, want 404", delNote.Code)
	}
	delFact := httptest.NewRecorder()
	engine.ServeHTTP(delFact, httptest.NewRequest(http.MethodDelete, "/api/v1/memories/"+fact.ID+"?persona_id=souma", nil))
	if delFact.Code != http.StatusNotFound {
		t.Errorf("deleting another persona's fact: got %d, want 404", delFact.Code)
	}
}

func TestLegacyEmptyPersonaMemoryBelongsToMinako(t *testing.T) {
	gin.SetMode(gin.TestMode)
	sqlDB, err := sqlite.Open(context.Background(), ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer sqlDB.Close()

	cfg := config.Defaults()
	cfg.Memory.Enabled = true
	sessions := session.New(sqlDB)
	mem, err := memory.NewService(sqlDB, cfg.MemorySettings(), memFakeProvider{}, sessions)
	if err != nil {
		t.Fatal(err)
	}
	mem.SetEmbedder(spaceLexicalEmbedder{})
	engine, err := New(Deps{
		Config:   cfg,
		Sessions: sessions,
		Memory:   mem,
		Events:   event.NewHub(),
		NewRunner: func(session.Session, string, session.AgentMode) (Runner, error) {
			return &noopRunner{}, nil
		},
		Runs: NewRunManager(runstate.New(sqlDB)),
	})
	if err != nil {
		t.Fatal(err)
	}

	if _, err := sqlDB.Exec(`INSERT INTO memories (
		id, scope, kind, content, source, base_weight, persona_id, summary_json, created_at, updated_at
	) VALUES ('legacy-fact', 'global', 'fact', 'User timezone is Asia/Taipei', 'manual', 1, '', '{}', 1, 1)`); err != nil {
		t.Fatal(err)
	}

	minako := httptest.NewRecorder()
	engine.ServeHTTP(minako, httptest.NewRequest(http.MethodGet, "/api/v1/memories?persona_id=minako", nil))
	if minako.Code != http.StatusOK || !strings.Contains(minako.Body.String(), "Asia/Taipei") {
		t.Fatalf("Minako list = %s, want legacy fact", minako.Body)
	}
	souma := httptest.NewRecorder()
	engine.ServeHTTP(souma, httptest.NewRequest(http.MethodGet, "/api/v1/memories?persona_id=souma", nil))
	if souma.Code != http.StatusOK || strings.Contains(souma.Body.String(), "Asia/Taipei") {
		t.Fatalf("Souma list = %s, want no legacy fact", souma.Body)
	}
}

func storeSpaceMemory(t *testing.T, engine http.Handler, personaID, kind, content string) {
	t.Helper()
	body := `{"content":` + mustJSON(content) + `,"kind":` + mustJSON(kind) + `,"persona_id":` + mustJSON(personaID) + `}`
	req := httptest.NewRequest(http.MethodPost, "/api/v1/memories", bytes.NewBufferString(body))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	engine.ServeHTTP(rec, req)
	if rec.Code != http.StatusCreated {
		t.Fatalf("store %s status = %d body=%s", kind, rec.Code, rec.Body.String())
	}
}

func retrieveSpaceMemories(t *testing.T, engine http.Handler, personaID, query string) string {
	t.Helper()
	body := `{"query":` + mustJSON(query) + `,"persona_id":` + mustJSON(personaID) + `,"limit":10}`
	req := httptest.NewRequest(http.MethodPost, "/api/v1/memories/searches", bytes.NewBufferString(body))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	engine.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("retrieve %s status = %d body=%s", personaID, rec.Code, rec.Body.String())
	}
	return rec.Body.String()
}

// spaceLexicalEmbedder keeps retrieval local. Overlapping words share a dimension so the public search can match the stored fact and note.
type spaceLexicalEmbedder struct{}

func (spaceLexicalEmbedder) Model() string { return "space-lexical" }

func (spaceLexicalEmbedder) Embed(_ context.Context, texts ...string) ([][]float32, error) {
	out := make([][]float32, len(texts))
	for i, text := range texts {
		vec := make([]float32, 32)
		for _, word := range strings.Fields(strings.ToLower(text)) {
			vec[int(word[0])%len(vec)] += 1
		}
		out[i] = vec
	}
	return out, nil
}
