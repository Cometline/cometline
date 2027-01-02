package fsops

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/Cometline/cometline/cometmind/internal/clientauth"
	"github.com/Cometline/cometline/cometmind/internal/paths"
	"github.com/Cometline/cometline/cometmind/internal/process"
)

func TestAgentToolsCannotReadClientToken(t *testing.T) {
	dataDir, _, _, _ := setupPersonaGuardFixture(t)
	token, err := clientauth.LoadOrCreate()
	if err != nil {
		t.Fatal(err)
	}
	dir, _ := paths.PrivateDir()
	file := filepath.Join(dir, "client-token")
	workspace := filepath.Dir(dataDir)
	rel, _ := filepath.Rel(workspace, file)
	link := filepath.Join(dataDir, "link")
	if err := os.Symlink(file, link); err != nil {
		t.Fatal(err)
	}
	ws := Workspace{Root: workspace}
	for _, p := range []string{file, rel, link, strings.ToUpper(file)} {
		if got, err := ws.ResolveReadable(p); err == nil && p != strings.ToUpper(file) {
			t.Errorf("resolved %s to %s", p, got)
		}
	}
	if _, err := ws.ResolveWritable(rel); err == nil {
		t.Error("token file is writable")
	}
	for _, root := range []string{".", dataDir} {
		payload, _ := json.Marshal(map[string]string{"pattern": token.Reveal()[:8], "path": root})
		res, _ := Grep{Workspace: ws}.Execute(t.Context(), payload)
		if strings.Contains(res.Output, token.Reveal()) {
			t.Errorf("grep from %s leaked the token", root)
		}
	}
	if !process.WriteGuardEnforced() {
		t.Skip("no OS guard")
	}
	moved := dataDir + "-moved"
	for _, cmd := range []string{
		"cat " + shellQuote(file),
		"cat " + shellQuote(link),
		"ln " + shellQuote(file) + " hard && cat hard",
		"mv " + shellQuote(dataDir) + " " + shellQuote(moved) + " && cat " + shellQuote(filepath.Join(moved, ".private", "client-token")),
	} {
		res := runGuardedCommand(t, t.TempDir(), cmd)
		if strings.Contains(res.Output, token.Reveal()) {
			t.Errorf("%s leaked the token", cmd)
		}
	}
	_ = runGuardedCommand(t, t.TempDir(), "rm -f "+shellQuote(file))
	if again, err := clientauth.Load(); err != nil || !again.Matches(token.Reveal()) {
		t.Errorf("token file changed: %v", err)
	}
}
