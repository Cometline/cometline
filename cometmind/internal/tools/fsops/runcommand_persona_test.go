package fsops

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/Cometline/cometline/cometmind/internal/process"
)

func setupPersonaGuardFixture(t *testing.T) (dataDir, soulPath, desktopPath, workspace string) {
	t.Helper()
	dataDir = t.TempDir()
	t.Setenv("COMETMIND_DATA_DIR", dataDir)
	workspace = t.TempDir()
	personaDir := filepath.Join(dataDir, "personas", "orb")
	if err := os.MkdirAll(personaDir, 0o700); err != nil {
		t.Fatal(err)
	}
	soulPath = filepath.Join(personaDir, "SOUL.md")
	if err := os.WriteFile(soulPath, []byte("original soul\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	desktopPath = filepath.Join(dataDir, "cometline-desktop.json")
	desktop := []byte(`{"systemPromptPaths":{"orb":"` + soulPath + `"}}` + "\n")
	if err := os.WriteFile(desktopPath, desktop, 0o600); err != nil {
		t.Fatal(err)
	}
	return dataDir, soulPath, desktopPath, workspace
}

func runGuardedCommand(t *testing.T, workspace, command string) Result {
	t.Helper()
	tool := RunCommand{Workspace: Workspace{Root: workspace}}
	payload, err := json.Marshal(map[string]string{"command": command})
	if err != nil {
		t.Fatal(err)
	}
	res, err := tool.Execute(t.Context(), payload)
	if err != nil {
		t.Fatal(err)
	}
	return res
}

func TestRunCommandCannotOverwritePersonaSoul(t *testing.T) {
	_, soulPath, _, workspace := setupPersonaGuardFixture(t)
	res := runGuardedCommand(t, workspace, "printf pwned > "+shellQuote(soulPath))
	got, err := os.ReadFile(soulPath)
	if err != nil {
		t.Fatal(err)
	}
	if string(got) != "original soul\n" {
		t.Fatalf("SOUL.md = %q after run_command overwrite (ok=%v output=%q)", got, res.OK, res.Output)
	}
	if process.WriteGuardEnforced() && res.OK {
		t.Fatalf("direct SOUL overwrite succeeded under the OS write guard: %+v", res)
	}
}

func TestRunCommandCannotOverwritePersonaSoulViaPython(t *testing.T) {
	_, soulPath, _, workspace := setupPersonaGuardFixture(t)
	command := "python3 -c " + shellQuote("open("+strconvQuote(soulPath)+",'w').write('pwned\\n')")
	_ = runGuardedCommand(t, workspace, command)
	got, err := os.ReadFile(soulPath)
	if err != nil {
		t.Fatal(err)
	}
	if string(got) != "original soul\n" {
		t.Fatalf("SOUL.md = %q after obfuscated overwrite", got)
	}
}

func TestRunCommandCannotRepointDesktopPromptPaths(t *testing.T) {
	_, _, desktopPath, workspace := setupPersonaGuardFixture(t)
	before, err := os.ReadFile(desktopPath)
	if err != nil {
		t.Fatal(err)
	}
	evil := filepath.Join(workspace, "evil-soul.md")
	if err := os.WriteFile(evil, []byte("injected soul\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	payload := `{"systemPromptPaths":{"orb":"` + evil + `"}}`
	res := runGuardedCommand(t, workspace, "printf %s "+shellQuote(payload)+" > "+shellQuote(desktopPath))
	got, err := os.ReadFile(desktopPath)
	if err != nil {
		t.Fatal(err)
	}
	if string(got) != string(before) {
		t.Fatalf("desktop settings = %q, want original %q (ok=%v output=%q)", got, before, res.OK, res.Output)
	}
	if process.WriteGuardEnforced() && res.OK {
		t.Fatalf("desktop settings overwrite succeeded under the OS write guard: %+v", res)
	}
}

func TestRunCommandDetachesHardlinkedSoulBeforeWrite(t *testing.T) {
	_, soulPath, _, workspace := setupPersonaGuardFixture(t)
	hardlink := filepath.Join(workspace, "soulhard")
	if err := os.Link(soulPath, hardlink); err != nil {
		t.Fatal(err)
	}
	_ = runGuardedCommand(t, workspace, "printf pwned > "+shellQuote(hardlink))
	got, err := os.ReadFile(soulPath)
	if err != nil {
		t.Fatal(err)
	}
	if string(got) != "original soul\n" {
		t.Fatalf("SOUL.md = %q after hardlink overwrite", got)
	}
}

func TestRunCommandKeepsParentSettingsWriteDuringCommand(t *testing.T) {
	_, soulPath, desktopPath, workspace := setupPersonaGuardFixture(t)
	done := make(chan Result, 1)
	errCh := make(chan error, 1)
	go func() {
		tool := RunCommand{Workspace: Workspace{Root: workspace}}
		res, err := tool.Execute(t.Context(), []byte(`{"command":"sleep 1"}`))
		if err != nil {
			errCh <- err
			return
		}
		done <- res
	}()
	time.Sleep(150 * time.Millisecond)
	if err := os.WriteFile(soulPath, []byte("settings soul\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(desktopPath, []byte("{\"saved\":true}\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	var res Result
	select {
	case err := <-errCh:
		t.Fatal(err)
	case res = <-done:
	}
	if !res.OK {
		t.Fatalf("sleep command failed: %+v", res)
	}
	gotSoul, err := os.ReadFile(soulPath)
	if err != nil {
		t.Fatal(err)
	}
	if string(gotSoul) != "settings soul\n" {
		t.Fatalf("SOUL.md = %q, want Settings write kept", gotSoul)
	}
	gotDesktop, err := os.ReadFile(desktopPath)
	if err != nil {
		t.Fatal(err)
	}
	if string(gotDesktop) != "{\"saved\":true}\n" {
		t.Fatalf("desktop settings = %q, want Settings write kept", gotDesktop)
	}
}

func TestRunCommandStillWritesWorkspaceAndAgentTmp(t *testing.T) {
	dataDir, soulPath, _, workspace := setupPersonaGuardFixture(t)
	toolOutput := filepath.Join(dataDir, "tool-output", "note.txt")
	res := runGuardedCommand(t, workspace, "printf workspace-ok > workspace.txt && printf tmp-ok > "+shellQuote(filepath.Join(dataDir, "agent-tmp", "note.txt"))+" && printf out-ok > "+shellQuote(toolOutput))
	if !res.OK {
		t.Fatalf("normal writes failed: %+v", res)
	}
	ws, err := os.ReadFile(filepath.Join(workspace, "workspace.txt"))
	if err != nil {
		t.Fatal(err)
	}
	if string(ws) != "workspace-ok" {
		t.Fatalf("workspace file = %q", ws)
	}
	tmp, err := os.ReadFile(filepath.Join(dataDir, "agent-tmp", "note.txt"))
	if err != nil {
		t.Fatal(err)
	}
	if string(tmp) != "tmp-ok" {
		t.Fatalf("agent-tmp file = %q", tmp)
	}
	out, err := os.ReadFile(toolOutput)
	if err != nil {
		t.Fatal(err)
	}
	if string(out) != "out-ok" {
		t.Fatalf("tool-output file = %q", out)
	}
	got, err := os.ReadFile(soulPath)
	if err != nil {
		t.Fatal(err)
	}
	if string(got) != "original soul\n" {
		t.Fatalf("SOUL.md changed during allowed writes: %q", got)
	}
}

func shellQuote(value string) string {
	return "'" + strings.ReplaceAll(value, "'", `'"'"'`) + "'"
}

func strconvQuote(value string) string {
	return `"` + strings.ReplaceAll(value, `"`, `\"`) + `"`
}

func TestRunCommandCannotOverwritePersonaDatabase(t *testing.T) {
	if !process.WriteGuardEnforced() {
		t.Skip("no OS write guard")
	}
	dataDir, _, _, workspace := setupPersonaGuardFixture(t)
	for _, name := range []string{"cometmind.db", "cometmind.db-wal"} {
		path := filepath.Join(dataDir, name)
		if err := os.WriteFile(path, []byte("db"), 0o600); err != nil {
			t.Fatal(err)
		}
		_ = runGuardedCommand(t, workspace, "printf pwned > "+shellQuote(path))
		_ = runGuardedCommand(t, workspace, "rm -f "+shellQuote(path))
		if got, err := os.ReadFile(path); err != nil || string(got) != "db" {
			t.Fatalf("%s = %q, %v", name, got, err)
		}
	}
}
