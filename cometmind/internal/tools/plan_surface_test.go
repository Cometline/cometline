package tools

import (
	"context"
	"testing"

	"github.com/Cometline/cometline/cometmind/internal/acp"
	"github.com/Cometline/cometline/cometmind/internal/event"
	"github.com/Cometline/cometline/cometmind/internal/session"
	"github.com/Cometline/cometline/cometmind/internal/skills"
	"github.com/Cometline/cometline/cometmind/internal/subagent"
)

// fullPlanOptions wires every optional capability so surface differences are
// attributable to AgentMode, not missing dependencies.
func fullPlanOptions(mode session.AgentMode) RegistryOptions {
	skillReg := skills.Discover("", skills.Config{Enabled: true})
	cfg := acp.DefaultHarnessConfig(acp.HarnessOpenCode)
	cfg.Enabled = true
	runnerFactory := ChildRunnerFactory(func(child session.Session, workspaceRoot string, maxSteps int, mode SubagentMode) (AgentLoopRunner, error) {
		return nil, context.DeadlineExceeded
	})
	return RegistryOptions{
		Sessions:        &session.Service{},
		ACP:             cfg,
		Skills:          &skillReg,
		Orchestrator:    subagent.NewOrchestrator(5),
		RunnerFactory:   runnerFactory,
		AgentMode:       mode,
		MemoryEvents:    event.NewHub(),
		SettingsRuntime: nil,
	}
}

func planRegistry(t *testing.T) *Registry {
	t.Helper()
	return NewRegistry(t.TempDir(), fullPlanOptions(session.AgentModeCstack))
}

func TestNewRegistryCstackKeepsFullSurface(t *testing.T) {
	r := planRegistry(t)
	for _, name := range []string{
		"read_file", "edit_file", "write_file", "run_command",
		"list_dir", "glob", "grep",
		"web_fetch", "web_search",
		"load_skill", "write_skill_draft",
		"spawn_general_agent", "wait_subagents",
		"list_settings", "generate_image",
	} {
		if !r.Has(name) {
			t.Errorf("cstack registry missing %q", name)
		}
	}
}

func TestNewRegistryAutoKeepsFullSurface(t *testing.T) {
	r := NewRegistry(t.TempDir(), fullPlanOptions(session.AgentModeAuto))
	for _, name := range []string{
		"read_file", "edit_file", "write_file", "list_dir", "glob", "grep", "run_command",
		"spawn_general_agent", "wait_subagents",
	} {
		if !r.Has(name) {
			t.Errorf("auto registry missing %q", name)
		}
	}
}

func TestNewRegistryEmptyModeDefaultsToAutoSurface(t *testing.T) {
	r := NewRegistry(t.TempDir())
	for _, name := range []string{"run_command", "edit_file", "write_file", "read_file", "grep"} {
		if !r.Has(name) {
			t.Errorf("default registry missing %q (must preserve existing behavior)", name)
		}
	}
}
