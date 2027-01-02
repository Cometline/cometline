package fsops

import (
	"encoding/json"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"github.com/Cometline/cometline/cometmind/internal/tools/sandbox"
	"github.com/Cometline/cometline/cometmind/internal/workspace/files"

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

func TestIndirectReadsCannotReachClientToken(t *testing.T) {
	dataDir, _, _, workspace := setupPersonaGuardFixture(t)
	token, err := clientauth.LoadOrCreate()
	if err != nil {
		t.Fatal(err)
	}
	secret := token.Reveal()
	dir, _ := paths.PrivateDir()
	file := filepath.Join(dir, "client-token")
	resolved, _ := filepath.EvalSymlinks(file)
	if err := os.WriteFile(filepath.Join(workspace, "a.txt"), []byte("hello\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(file, filepath.Join(workspace, "link.txt")); err != nil {
		t.Fatal(err)
	}
	leaks := func(what, out string) {
		t.Helper()
		if strings.Contains(out, secret) {
			t.Errorf("%s leaked the token", what)
		}
	}

	ws := Workspace{Root: workspace}
	for _, p := range []string{file, "/System/Volumes/Data" + resolved, "/.nofollow" + resolved} {
		if _, err := os.Stat(p); err != nil {
			continue
		}
		if process.WriteGuardEnforced() {
			leaks("cat "+p, runGuardedCommand(t, workspace, "cat "+shellQuote(p)).Output)
		}
		if _, err := ws.ResolveReadable(p); err == nil {
			t.Errorf("read_file resolved %s", p)
		}
		if _, err := sandbox.ResolveWorkspacePath(filepath.Dir(filepath.Dir(p)), ".private/client-token"); err == nil {
			t.Errorf("workspace path resolved %s", p)
		}
	}
	if _, err := paths.ReadFile(filepath.Join(workspace, "link.txt")); err == nil {
		t.Error("ReadFile followed a link to the token")
	}

	for _, in := range []map[string]string{
		{"pattern": ".", "path": dataDir, "include": "**"},
		{"pattern": "-f" + file},
		{"pattern": "--pre=cat"},
	} {
		payload, _ := json.Marshal(in)
		res, _ := Grep{Workspace: ws}.Execute(t.Context(), payload)
		leaks("grep "+in["pattern"], res.Output)
		if strings.HasPrefix(in["pattern"], "--") && strings.Contains(res.Output, "hello") {
			t.Errorf("grep took %s as a flag: %s", in["pattern"], res.Output)
		}
	}
	res, _ := Grep{Workspace: ws}.Execute(t.Context(), json.RawMessage(`{"pattern":"h'e|hello"}`))
	if !strings.Contains(res.Output, "hello") {
		t.Errorf("guarded grep = %q", res.Output)
	}

	for _, root := range []string{workspace, dataDir, dir} {
		found, _ := files.SearchContent(t.Context(), root, secret[:8], 10)
		for _, m := range found.Matches {
			leaks("content search in "+root, m.Preview)
		}
	}
	if runtime.GOOS == "darwin" && process.WriteGuardEnforced() {
		cmd, err := process.GuardedCommand(t.Context(), workspace, os.Environ(), "cat", file)
		if err != nil {
			t.Fatal(err)
		}
		out, _ := cmd.Output()
		leaks("guarded helper", string(out))
	}
}
