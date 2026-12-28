package spaces

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"

	"github.com/Cometline/cometline/cometmind/internal/session"
	"github.com/Cometline/cometline/cometmind/internal/tools/toolkit"
)

func TestProposeSoulUpdateMainOrbOnly(t *testing.T) {
	dir := setupOrbLiveSoul(t, "orb\n")
	tool := ProposeSoulUpdate{Sessions: fakeStore{sessions: map[string]session.Session{
		"main":   {ID: "main", PersonaID: "orb"},
		"child":  {ID: "child", PersonaID: "orb", ParentSessionID: "main"},
		"auto":   {ID: "auto", PersonaID: "orb", Origin: "autonomy"},
		"inbox":  {ID: "inbox", PersonaID: "orb", Origin: "inbox"},
		"minako": {ID: "minako", PersonaID: "minako"},
	}}, SessionID: "main"}
	ctx := toolkit.WithToolSession(context.Background(), "main")

	ok, err := tool.Execute(ctx, json.RawMessage(`{"soul_markdown":"next","reason":"test"}`))
	if err != nil || !ok.OK {
		t.Fatalf("main orb propose = %#v, %v", ok, err)
	}
	if _, err := os.Stat(filepath.Join(dir, "personas", orbPersonaID, proposedSoulFilename)); err != nil {
		t.Fatal(err)
	}
	_ = os.Remove(filepath.Join(dir, "personas", orbPersonaID, proposedSoulFilename))
	_ = os.Remove(filepath.Join(dir, "personas", orbPersonaID, proposalMetaFilename))

	for _, id := range []string{"child", "auto", "inbox", "minako"} {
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
