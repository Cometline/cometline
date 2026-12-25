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

func TestSpaceSeesSharedFactsAndItsOwnNotes(t *testing.T) {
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
	if !strings.Contains(souma, "User timezone is Asia/Taipei") {
		t.Fatalf("souma retrieval = %s, want timezone", souma)
	}
	if strings.Contains(souma, "Cometline split lives with Minako") {
		t.Fatalf("souma retrieval included Minako's note: %s", souma)
	}

	minako := retrieveSpaceMemories(t, engine, "minako", "timezone Cometline split")
	if !strings.Contains(minako, "User timezone is Asia/Taipei") || !strings.Contains(minako, "Cometline split lives with Minako") {
		t.Fatalf("minako retrieval = %s, want timezone and note", minako)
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
