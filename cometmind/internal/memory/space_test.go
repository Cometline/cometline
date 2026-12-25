package memory

import (
	"context"
	"database/sql"
	"testing"
	"time"

	"github.com/Cometline/cometline/cometmind/internal/db"
	"github.com/Cometline/cometline/cometmind/internal/session"
	_ "modernc.org/sqlite"
)

func TestExtractInSoumaSessionStaysInvisibleToMinako(t *testing.T) {
	ctx := context.Background()
	conn, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = conn.Close() })
	if err := db.EnsureSchema(ctx, conn); err != nil {
		t.Fatal(err)
	}
	sessions := session.New(conn)
	ws, err := sessions.EnsureWorkspace(ctx, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	sess, err := sessions.NewSessionInSpace(ctx, ws.ID, "claude-sonnet-4-5", "anthropic", "user", "souma")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := sessions.AppendUserMessage(ctx, sess.ID, "Please remember that my timezone is Asia/Taipei."); err != nil {
		t.Fatal(err)
	}
	if _, _, err := sessions.AppendAssistantStep(ctx, sess.ID, "Noted.", nil, nil, nil); err != nil {
		t.Fatal(err)
	}

	settings := DefaultSettings()
	settings.ExtractionModel = "claude-sonnet-4-5"
	settings.DefaultModel = "claude-sonnet-4-5"
	settings.Lifecycle.CompactionOnExtract = false
	provider := jsonUsageProvider{
		text: `{"memories":[{"content":"User timezone is Asia/Taipei","kind":"fact","confidence":0.9,"should_save":true}]}`,
	}
	svc, err := NewService(conn, settings, provider, sessions)
	if err != nil {
		t.Fatal(err)
	}
	svc.applyEmbedder(constantEmbedder{vector: []float32{1, 0}})

	if _, err := svc.ExtractAfterTurn(ctx, sess.ID, "claude-sonnet-4-5", nil); err != nil {
		t.Fatal(err)
	}

	souma, err := svc.ListActive(WithPersona(ctx, "souma"))
	if err != nil {
		t.Fatal(err)
	}
	if len(souma) != 1 || souma[0].PersonaID != "souma" || souma[0].Content == "" {
		t.Fatalf("souma memories = %+v", souma)
	}
	minako, err := svc.ListActive(WithPersona(ctx, "minako"))
	if err != nil {
		t.Fatal(err)
	}
	if len(minako) != 0 {
		t.Fatalf("minako memories = %+v, want none", minako)
	}
}

func TestSoumaTaskOutcomeStaysInvisibleToMinako(t *testing.T) {
	ctx, conn, svc := newPreferenceTestService(t)
	defer conn.Close()
	svc.retriever.embedder = constantEmbedder{vector: []float32{1, 0}}

	rec, err := svc.RecordTaskOutcome(ctx, TaskOutcomeInput{
		OriginType: "job", OriginID: "job-souma", Status: "done", Description: "Souma finished the split", PersonaID: "souma",
	})
	if err != nil {
		t.Fatal(err)
	}
	if rec.PersonaID != "souma" {
		t.Fatalf("persona = %q, want souma", rec.PersonaID)
	}

	souma, err := svc.RecentTaskOutcomes(WithPersona(ctx, "souma"), 5)
	if err != nil {
		t.Fatal(err)
	}
	if len(souma) != 1 || souma[0].ID != rec.ID {
		t.Fatalf("souma outcomes = %+v", souma)
	}
	minako, err := svc.RecentTaskOutcomes(WithPersona(ctx, "minako"), 5)
	if err != nil {
		t.Fatal(err)
	}
	if len(minako) != 0 {
		t.Fatalf("minako outcomes = %+v, want none", minako)
	}
}

func TestCompactionDoesNotMergeAcrossPersonas(t *testing.T) {
	ctx := context.Background()
	conn, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	if err := db.EnsureSchema(ctx, conn); err != nil {
		t.Fatal(err)
	}
	st := newStore(conn)
	now := time.Now()
	for _, rec := range []Record{
		{ID: "minako-a", Scope: "global", Kind: "fact", Content: "related fact a", Embedding: []float32{1, 0}, Source: "manual", BaseWeight: 1, ApplicationPolicy: ApplicationRelevant, RetentionPolicy: RetentionDecaying, PersonaID: "minako", CreatedAt: now, UpdatedAt: now},
		{ID: "minako-b", Scope: "global", Kind: "fact", Content: "related fact b", Embedding: []float32{1, 0}, Source: "manual", BaseWeight: 1, ApplicationPolicy: ApplicationRelevant, RetentionPolicy: RetentionDecaying, PersonaID: "minako", CreatedAt: now, UpdatedAt: now},
		{ID: "souma-a", Scope: "global", Kind: "fact", Content: "related fact a", Embedding: []float32{1, 0}, Source: "manual", BaseWeight: 1, ApplicationPolicy: ApplicationRelevant, RetentionPolicy: RetentionDecaying, PersonaID: "souma", CreatedAt: now, UpdatedAt: now},
		{ID: "souma-b", Scope: "global", Kind: "fact", Content: "related fact b", Embedding: []float32{1, 0}, Source: "manual", BaseWeight: 1, ApplicationPolicy: ApplicationRelevant, RetentionPolicy: RetentionDecaying, PersonaID: "souma", CreatedAt: now, UpdatedAt: now},
	} {
		if err := st.insert(ctx, rec); err != nil {
			t.Fatal(err)
		}
	}

	settings := DefaultSettings()
	settings.Lifecycle.MaxMemories = 2
	settings.Lifecycle.CompactionTargetRatio = 0.5
	settings.ExtractionModel = "claude-sonnet-4-5"
	c := &compactor{
		store:    st,
		embedder: constantEmbedder{vector: []float32{1, 0}},
		provider: jsonUsageProvider{text: `{"content":"merged memory"}`},
		settings: settings,
	}
	if err := c.run(ctx); err != nil {
		t.Fatal(err)
	}

	rows, err := st.listActive(ctx)
	if err != nil {
		t.Fatal(err)
	}
	owners := map[string]int{}
	for _, rec := range rows {
		owners[memoryOwner(rec)]++
		if rec.Content == "merged memory" && memoryOwner(rec) != "minako" && memoryOwner(rec) != "souma" {
			t.Fatalf("merged memory owner = %q", rec.PersonaID)
		}
	}
	if owners["minako"] == 0 || owners["souma"] == 0 {
		t.Fatalf("owners = %+v, want both personas to keep memories", owners)
	}
	for _, rec := range rows {
		if rec.ID == "minako-a" || rec.ID == "souma-a" {
			continue
		}
	}
	var mixed int
	if err := conn.QueryRowContext(ctx, `SELECT COUNT(*) FROM memories WHERE archived = 0 AND content = 'merged memory'`).Scan(&mixed); err != nil {
		t.Fatal(err)
	}
	if mixed == 0 {
		t.Fatal("expected each persona to compact its own related facts")
	}
	var ownersMerged int
	if err := conn.QueryRowContext(ctx, `SELECT COUNT(DISTINCT persona_id) FROM memories WHERE archived = 0 AND content = 'merged memory'`).Scan(&ownersMerged); err != nil {
		t.Fatal(err)
	}
	if ownersMerged != 2 {
		t.Fatalf("merged owners = %d, want 2", ownersMerged)
	}
}
