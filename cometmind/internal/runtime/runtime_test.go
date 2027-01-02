package runtime

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/Cometline/cometline/cometmind/internal/persona"

	"github.com/Cometline/cometline/cometmind/internal/config"
	"github.com/Cometline/cometline/cometmind/internal/session"
	"github.com/Cometline/cometline/cometmind/internal/tools"
)

func TestWaitForMaintenancePreservesDeadlineAcrossReload(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	changed := make(chan struct{}, 1)
	const interval = 200 * time.Millisecond
	started := time.Now()
	done := make(chan bool, 1)
	go func() {
		done <- waitForMaintenance(ctx, changed, func() (bool, time.Duration) {
			return true, interval
		})
	}()

	time.Sleep(150 * time.Millisecond)
	changed <- struct{}{}
	select {
	case due := <-done:
		if !due {
			t.Fatal("waitForMaintenance() canceled, want due")
		}
		if elapsed := time.Since(started); elapsed >= 300*time.Millisecond {
			t.Fatalf("reload reset maintenance deadline; elapsed = %v", elapsed)
		}
	case <-time.After(300 * time.Millisecond):
		t.Fatal("maintenance deadline was postponed by reload")
	}
}

func TestWaitForMaintenanceStartsDeadlineWhenEnabled(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	changed := make(chan struct{}, 1)
	var mu sync.RWMutex
	enabled := false
	done := make(chan bool, 1)
	go func() {
		done <- waitForMaintenance(ctx, changed, func() (bool, time.Duration) {
			mu.RLock()
			defer mu.RUnlock()
			return enabled, 80 * time.Millisecond
		})
	}()

	time.Sleep(30 * time.Millisecond)
	mu.Lock()
	enabled = true
	mu.Unlock()
	enabledAt := time.Now()
	changed <- struct{}{}
	select {
	case due := <-done:
		if !due {
			t.Fatal("waitForMaintenance() canceled, want due")
		}
		if elapsed := time.Since(enabledAt); elapsed < 60*time.Millisecond {
			t.Fatalf("maintenance ran before its enabled interval; elapsed = %v", elapsed)
		}
	case <-time.After(250 * time.Millisecond):
		t.Fatal("enabled maintenance did not become due")
	}
}

func TestRuntimeWiresServiceAndRunner(t *testing.T) {
	ctx := context.Background()
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("ANTHROPIC_API_KEY", "test-key")

	rt, err := New(ctx)
	if err != nil {
		t.Fatalf("New() error = %v", err)
	}
	defer rt.Close()

	if rt.Config == nil {
		t.Fatal("runtime config is nil")
	}
	if rt.Sessions == nil {
		t.Fatal("runtime sessions is nil")
	}

	// A config file should have been written to the temp home.
	if _, err := os.Stat(filepath.Join(home, ".cometmind", "cometline-settings.json")); err != nil {
		t.Fatalf("expected default settings file: %v", err)
	}

	ws, err := rt.WorkspaceForCommand(ctx, t.TempDir())
	if err != nil {
		t.Fatalf("WorkspaceForCommand() error = %v", err)
	}
	sess, err := rt.Sessions.NewSession(ctx, ws.ID, rt.Config.DefaultModelID, rt.Config.DefaultProviderID)
	if err != nil {
		t.Fatalf("NewSession() error = %v", err)
	}

	// RunnerFor is the wiring that historically each command duplicated.
	runner, err := rt.RunnerFor(sess, ws.Path)
	if err != nil {
		t.Fatalf("RunnerFor() error = %v", err)
	}
	if runner == nil {
		t.Fatal("RunnerFor() returned nil")
	}
	if runner.AgentMode != session.AgentModeAuto {
		t.Fatalf("RunnerFor() AgentMode = %q, want auto", runner.AgentMode)
	}
	cstackRunner, err := rt.runnerFor(sess, ws.Path, RunnerOptions{AgentMode: session.AgentModeCstack})
	if err != nil {
		t.Fatalf("runnerFor(cstack) error = %v", err)
	}
	if cstackRunner.AgentMode != session.AgentModeCstack {
		t.Fatalf("runnerFor(cstack) AgentMode = %q, want cstack", cstackRunner.AgentMode)
	}
	subagentRunner, err := rt.SubagentRunnerFor(sess, ws.Path, 1, tools.SubagentModeResearch)
	if err != nil {
		t.Fatalf("SubagentRunnerFor() error = %v", err)
	}
	if subagentRunner.AgentMode != "" {
		t.Fatalf("SubagentRunnerFor() AgentMode = %q, want empty", subagentRunner.AgentMode)
	}
}

func TestSubagentRunnerForIncludesMCPTools(t *testing.T) {
	ctx := context.Background()
	t.Setenv("HOME", t.TempDir())
	t.Setenv("ANTHROPIC_API_KEY", "test-key")

	rt, err := New(ctx)
	if err != nil {
		t.Fatalf("New() error = %v", err)
	}
	defer rt.Close()
	if rt.mcpMgr == nil {
		t.Fatal("runtime MCP manager is nil")
	}

	ws, err := rt.WorkspaceForCommand(ctx, t.TempDir())
	if err != nil {
		t.Fatalf("WorkspaceForCommand() error = %v", err)
	}
	sess, err := rt.Sessions.NewSession(ctx, ws.ID, rt.Config.DefaultModelID, rt.Config.DefaultProviderID)
	if err != nil {
		t.Fatalf("NewSession() error = %v", err)
	}

	for _, mode := range []tools.SubagentMode{tools.SubagentModeResearch, tools.SubagentModeCoding} {
		runner, err := rt.SubagentRunnerFor(sess, ws.Path, 1, mode)
		if err != nil {
			t.Fatalf("SubagentRunnerFor(%s) error = %v", mode, err)
		}
		for _, name := range []string{"list_mcp_servers", "reconnect_mcp_server", "search_mcp_tools", "use_mcp_tool"} {
			if !runner.Registry.Has(name) {
				t.Errorf("%s subagent runner missing %q", mode, name)
			}
		}
		if runner.Registry.MCP() != rt.mcpMgr {
			t.Errorf("%s subagent runner should share the runtime MCP manager", mode)
		}
	}
}

func TestRuntimeNewDoesNotRequireAPIKey(t *testing.T) {
	ctx := context.Background()
	t.Setenv("HOME", t.TempDir())
	t.Setenv("ANTHROPIC_API_KEY", "")
	t.Setenv("OPENAI_API_KEY", "")
	t.Setenv("COMETMIND_API_KEY", "")

	rt, err := New(ctx)
	if err != nil {
		t.Fatalf("New() error = %v", err)
	}
	defer rt.Close()

	if rt.Sessions == nil {
		t.Fatal("runtime sessions is nil")
	}
}

func TestRuntimeIgnoresStampedSystemPromptPath(t *testing.T) {
	ctx := context.Background()
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("COMETMIND_SYSTEM_PROMPT_PATH", "")
	t.Setenv("ANTHROPIC_API_KEY", "test-key")

	settingsPath := filepath.Join(home, ".cometmind", "cometline-settings.json")
	if err := os.MkdirAll(filepath.Dir(settingsPath), 0o700); err != nil {
		t.Fatalf("mkdir settings dir: %v", err)
	}
	body := []byte(`{"providers":[{"id":"anthropic","name":"Anthropic","method":"anthropic","enabled":true,"apiKey":"test-key","selectedModel":"claude-sonnet-4-5","models":["claude-sonnet-4-5"],"enabledModels":["claude-sonnet-4-5"]}],"defaultProviderId":"anthropic","defaultModelId":"claude-sonnet-4-5","cometmind":{"systemPromptPath":"/gone/Cometline.app/SOUL.md"}}`)
	if err := os.WriteFile(settingsPath, body, 0o600); err != nil {
		t.Fatalf("write settings: %v", err)
	}
	if err := os.WriteFile(filepath.Join(filepath.Dir(settingsPath), "cometline-desktop.json"), []byte(`{"appearance":{}}`), 0o600); err != nil {
		t.Fatal(err)
	}
	rt, err := New(ctx)
	if err != nil {
		t.Fatalf("New() error = %v", err)
	}
	defer rt.Close()
	ws, err := rt.WorkspaceForCommand(ctx, t.TempDir())
	if err != nil {
		t.Fatalf("WorkspaceForCommand() error = %v", err)
	}
	sess, err := rt.Sessions.NewSession(ctx, ws.ID, rt.Config.DefaultModelID, rt.Config.DefaultProviderID)
	if err != nil {
		t.Fatalf("NewSession() error = %v", err)
	}
	runner, err := rt.RunnerFor(sess, ws.Path)
	if err != nil {
		t.Fatalf("RunnerFor() error = %v", err)
	}
	want, err := rt.Personas.Prompt(ctx, sess.PersonaID)
	if err != nil || want == "" || runner.SystemPrompt != want {
		t.Fatalf("runner.SystemPrompt = %q, want the shipped SOUL (%v)", runner.SystemPrompt, err)
	}
}

func TestRunnerUsesOwningSpacePromptPerRun(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("HOME", dir)
	t.Setenv("COMETMIND_DATA_DIR", dir)
	t.Setenv("COMETMIND_SYSTEM_PROMPT_PATH", "")
	t.Setenv("ANTHROPIC_API_KEY", "test-key")
	ctx := t.Context()
	rt, err := New(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer rt.Close()
	save := func(id, soul string) {
		t.Helper()
		if _, err := rt.Personas.Save(ctx, persona.SaveRequest{ID: id, Name: id, Soul: soul}); err != nil {
			t.Fatal(err)
		}
	}
	for _, id := range []string{"minako", "souma", "nova"} {
		save(id, id+" soul")
	}
	ws, err := rt.WorkspaceForCommand(ctx, dir)
	if err != nil {
		t.Fatal(err)
	}
	sess, err := rt.Sessions.NewSessionInSpace(ctx, ws.ID, rt.Config.DefaultModelID, rt.Config.DefaultProviderID, "autonomy", "nova")
	if err != nil {
		t.Fatal(err)
	}
	first, err := rt.RunnerFor(sess, dir)
	if err != nil {
		t.Fatal(err)
	}
	save("nova", "edited nova soul")
	next, err := rt.RunnerForInbox(sess, dir, nil, 1)
	if err != nil {
		t.Fatal(err)
	}
	if first.SystemPrompt != "nova soul" || !strings.Contains(next.SystemPrompt, "edited nova soul") || !strings.Contains(next.SystemPrompt, "inbox note") {
		t.Fatalf("prompts before/after switch = %q / %q", first.SystemPrompt, next.SystemPrompt)
	}
	sess.PersonaID = ""
	legacy, err := rt.RunnerFor(sess, dir)
	if err != nil || legacy.SystemPrompt != "minako soul" {
		t.Fatalf("legacy runner = %+v, err = %v", legacy, err)
	}
}

func TestRuntimeLoadsSystemPromptFromConfiguredPath(t *testing.T) {
	ctx := context.Background()
	home := t.TempDir()
	promptPath := filepath.Join(home, "SOUL.md")
	t.Setenv("HOME", home)
	t.Setenv("ANTHROPIC_API_KEY", "test-key")
	t.Setenv("COMETMIND_SYSTEM_PROMPT_PATH", promptPath)
	if err := os.WriteFile(promptPath, []byte("  custom soul prompt\n"), 0o600); err != nil {
		t.Fatalf("write prompt: %v", err)
	}

	rt, err := New(ctx)
	if err != nil {
		t.Fatalf("New() error = %v", err)
	}
	defer rt.Close()

	if rt.SystemPrompt != "custom soul prompt" {
		t.Fatalf("SystemPrompt = %q, want custom soul prompt", rt.SystemPrompt)
	}

	ws, err := rt.WorkspaceForCommand(ctx, t.TempDir())
	if err != nil {
		t.Fatalf("WorkspaceForCommand() error = %v", err)
	}
	sess, err := rt.Sessions.NewSession(ctx, ws.ID, rt.Config.DefaultModelID, rt.Config.DefaultProviderID)
	if err != nil {
		t.Fatalf("NewSession() error = %v", err)
	}
	runner, err := rt.RunnerFor(sess, ws.Path)
	if err != nil {
		t.Fatalf("RunnerFor() error = %v", err)
	}
	if runner.SystemPrompt != "custom soul prompt" {
		t.Fatalf("runner.SystemPrompt = %q, want custom soul prompt", runner.SystemPrompt)
	}
}

func TestRuntimeProviderForSessionUsesSessionIdentifiers(t *testing.T) {
	ctx := context.Background()
	t.Setenv("HOME", t.TempDir())
	t.Setenv("ANTHROPIC_API_KEY", "test-key")

	rt, err := New(ctx)
	if err != nil {
		t.Fatalf("New() error = %v", err)
	}
	defer rt.Close()

	// ProviderForSession should copy session model/provider into the config
	// passed to the provider factory, without mutating rt.Config.
	origModel := rt.Config.DefaultModelID
	sess := session.Session{ModelID: "other-model", ProviderID: "other-provider"}

	// Unknown provider id falls back to the legacy top-level config, which is
	// Anthropic in the default config, so the call succeeds.
	_, err = rt.ProviderForSession(sess)
	if err != nil {
		t.Fatalf("ProviderForSession() error = %v", err)
	}
	if rt.Config.DefaultModelID != origModel {
		t.Fatalf("runtime config mutated: model = %q, want %q", rt.Config.DefaultModelID, origModel)
	}
}

func TestRuntimeProviderForSessionUsesMultiProviderEntry(t *testing.T) {
	ctx := context.Background()
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("OPENAI_API_KEY", "openai-key")

	rt, err := New(ctx)
	if err != nil {
		t.Fatalf("New() error = %v", err)
	}
	defer rt.Close()

	// Inject a multi-provider entry for an OpenAI-compatible endpoint.
	rt.Config.Providers = []config.ProviderEntry{{
		ID:      "local-llm",
		Name:    "Local LLM",
		Method:  config.ProviderOpenAICompat,
		BaseURL: "http://localhost:11434/v1",
		APIKey:  "ignored",
		Model:   "llama3",
	}}
	sess := session.Session{ModelID: "qwen2.5", ProviderID: "local-llm"}

	_, err = rt.ProviderForSession(sess)
	if err != nil {
		t.Fatalf("ProviderForSession() error = %v", err)
	}
}
func TestRuntimeReloadUpdatesSystemPromptFromSettings(t *testing.T) {
	ctx := context.Background()
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("ANTHROPIC_API_KEY", "test-key")

	soulA := filepath.Join(home, "SOUL_A.md")
	soulB := filepath.Join(home, "SOUL_B.md")
	if err := os.WriteFile(soulA, []byte("persona A soul\n"), 0o600); err != nil {
		t.Fatalf("write soul A: %v", err)
	}
	if err := os.WriteFile(soulB, []byte("persona B soul\n"), 0o600); err != nil {
		t.Fatalf("write soul B: %v", err)
	}

	settingsPath := filepath.Join(home, ".cometmind", "cometline-settings.json")
	if err := os.MkdirAll(filepath.Dir(settingsPath), 0o700); err != nil {
		t.Fatalf("mkdir settings dir: %v", err)
	}
	writeSettings := func(promptPath string) {
		t.Helper()
		body := []byte(`{"providers":[{"id":"anthropic","name":"Anthropic","method":"anthropic","enabled":true,"apiKey":"test-key","selectedModel":"claude-sonnet-4-5","models":["claude-sonnet-4-5"],"enabledModels":["claude-sonnet-4-5"]}],"defaultProviderId":"anthropic","defaultModelId":"claude-sonnet-4-5","cometmind":{"systemPromptPath":"` + promptPath + `"}}`)
		if err := os.WriteFile(settingsPath, body, 0o600); err != nil {
			t.Fatalf("write settings: %v", err)
		}
	}
	writeSettings(soulA)

	rt, err := New(ctx)
	if err != nil {
		t.Fatalf("New() error = %v", err)
	}
	defer rt.Close()
	if rt.SystemPrompt != "persona A soul" {
		t.Fatalf("SystemPrompt = %q, want persona A soul", rt.SystemPrompt)
	}

	writeSettings(soulB)
	if err := rt.Reload(ctx); err != nil {
		t.Fatalf("Reload() error = %v", err)
	}
	if rt.SystemPrompt != "persona B soul" {
		t.Fatalf("after Reload SystemPrompt = %q, want persona B soul", rt.SystemPrompt)
	}

	ws, err := rt.WorkspaceForCommand(ctx, t.TempDir())
	if err != nil {
		t.Fatalf("WorkspaceForCommand() error = %v", err)
	}
	sess, err := rt.Sessions.NewSession(ctx, ws.ID, rt.Config.DefaultModelID, rt.Config.DefaultProviderID)
	if err != nil {
		t.Fatalf("NewSession() error = %v", err)
	}
	runner, err := rt.RunnerFor(sess, ws.Path)
	if err != nil {
		t.Fatalf("RunnerFor() error = %v", err)
	}
	if runner.SystemPrompt != "persona B soul" {
		t.Fatalf("runner.SystemPrompt = %q, want persona B soul", runner.SystemPrompt)
	}
	if _, err := rt.Personas.SaveFromAgent(ctx, "orb", persona.AgentChange{ID: "orb", Name: "Orby"}); err != nil {
		t.Fatal(err)
	}
	if got, err := rt.soulFor("orb"); err != nil || got != "persona B soul" {
		t.Fatalf("renamed persona prompt = %q, %v", got, err)
	}
	writeSettings(soulA)
	if err := rt.Reload(ctx); err != nil {
		t.Fatal(err)
	}
	if got, err := rt.soulFor("orb"); err != nil || got != "persona A soul" {
		t.Fatalf("renamed persona prompt after reload = %q, %v", got, err)
	}
	if cfg, err := (Options{Desktop: true}).loadConfig(); err != nil || cfg.StoredPromptPath != "" {
		t.Fatalf("desktop runtime kept the stored prompt path (%v)", err)
	}
	if _, err := rt.Personas.Save(ctx, persona.SaveRequest{ID: "orb", Name: "Orb", Soul: "saved soul"}); err != nil {
		t.Fatal(err)
	}
	if got, err := rt.soulFor("orb"); err != nil || got != "saved soul" {
		t.Fatalf("saved persona prompt = %q, %v", got, err)
	}
}
