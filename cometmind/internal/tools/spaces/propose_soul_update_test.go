package spaces

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"

	"github.com/Cometline/cometline/cometmind/internal/personasoul"
	"github.com/Cometline/cometline/cometmind/internal/session"
	"github.com/Cometline/cometline/cometmind/internal/tools/toolkit"
)

func TestProposeSoulUpdateMainOrbOnly(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("COMETMIND_DATA_DIR", dir)
	soulPath := filepath.Join(dir, "orb.md")
	if err := os.WriteFile(soulPath, []byte("orb\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	desktop, _ := json.Marshal(map[string]any{"systemPromptPaths": map[string]string{"orb": soulPath}})
	if err := os.WriteFile(filepath.Join(dir, "cometline-desktop.json"), desktop, 0o600); err != nil {
		t.Fatal(err)
	}

	tool := ProposeSoulUpdate{Sessions: fakeStore{sessions: map[string]session.Session{
		"main":   {ID: "main", PersonaID: "orb"},
		"child":  {ID: "child", PersonaID: "orb", ParentSessionID: "main"},
		"auto":   {ID: "auto", PersonaID: "orb", Origin: "autonomy"},
		"minako": {ID: "minako", PersonaID: "minako"},
	}}, SessionID: "main"}
	ctx := toolkit.WithToolSession(context.Background(), "main")

	ok, err := tool.Execute(ctx, json.RawMessage(`{"soul_markdown":"next","reason":"test"}`))
	if err != nil || !ok.OK {
		t.Fatalf("main orb propose = %#v, %v", ok, err)
	}
	if _, err := personasoul.ReadProposal(); err != nil {
		t.Fatal(err)
	}
	_ = personasoul.RejectProposal()

	for _, id := range []string{"child", "auto", "minako"} {
		tool.SessionID = id
		ctx = toolkit.WithToolSession(context.Background(), id)
		result, err := tool.Execute(ctx, json.RawMessage(`{"soul_markdown":"next","reason":"test"}`))
		if err != nil {
			t.Fatal(err)
		}
		if result.OK {
			t.Fatalf("session %s should be rejected, got %#v", id, result)
		}
	}
}
