package tools

import (
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

// TestDefaultRegistryCoversFamilySpecs fails when a built-in tool Spec name is
// neither on the default registry nor in the optional-deps allowlist. A name
// that only exists in a family file and never reaches Registry.Add is invisible
// to the agent. That is the mechanical form of "register it in registry.go".
func TestDefaultRegistryCoversFamilySpecs(t *testing.T) {
	t.Parallel()
	root := moduleRoot(t)
	specNames := toolSpecNames(t, filepath.Join(root, "internal", "tools"))
	if len(specNames) == 0 {
		t.Fatal("no tool Spec names found")
	}

	reg := NewRegistry(t.TempDir(), RegistryOptions{})
	registered := map[string]struct{}{}
	for _, spec := range reg.CometSDK() {
		registered[spec.Name] = struct{}{}
	}

	// These tools are registered only when their deps are non-nil. The wiring
	// tests in registry_wiring_test.go cover the configured path.
	optional := map[string]struct{}{
		"list_jobs": {}, "create_job": {}, "claim_job": {}, "update_job": {},
		"complete_job": {}, "release_job": {}, "propose_job": {}, "get_job": {},
		"list_scheduled_jobs": {}, "create_scheduled_job": {}, "update_scheduled_job": {},
		"delete_scheduled_job": {},
		"leave_inbox_message":  {},
		"list_settings":        {}, "get_settings": {}, "patch_settings": {},
		"list_mcp_servers": {}, "reconnect_mcp_server": {}, "search_mcp_tools": {}, "use_mcp_tool": {},
		"write_skill": {}, "report_merged_skills": {},
		"load_skill": {}, "read_skill_file": {}, "list_skill_drafts": {},
		"read_skill_draft": {}, "promote_skill_draft": {}, "write_skill_draft": {},
		"list_memories": {}, "search_memories": {}, "create_memory": {},
		"update_memory": {}, "delete_memory": {}, "recall_task_outcome": {},
		"spawn_general_agent": {}, "wait_subagents": {}, "delegate_coding_task": {},
		"update_todos": {}, "ask_user": {},
		"search_space": {}, "read_space_session": {}, "handoff_space": {}, "save_persona": {},
		"propose_soul_update": {},
	}

	for name := range specNames {
		if _, ok := optional[name]; ok {
			continue
		}
		if _, ok := registered[name]; !ok {
			t.Errorf("tool %q has a Spec but is not on the default registry and is not in the optional-deps allowlist", name)
		}
	}
}

var specNameRe = regexp.MustCompile(`Name:\s*"([a-z][a-z0-9_]*)"`)

func toolSpecNames(t *testing.T, toolsDir string) map[string]struct{} {
	t.Helper()
	names := map[string]struct{}{}
	err := filepath.Walk(toolsDir, func(path string, info os.FileInfo, err error) error {
		if err != nil || info.IsDir() || !strings.HasSuffix(path, ".go") || strings.HasSuffix(path, "_test.go") {
			return err
		}
		raw, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		text := string(raw)
		if !strings.Contains(text, "ToolSpec{") {
			return nil
		}
		for _, match := range specNameRe.FindAllStringSubmatch(text, -1) {
			names[match[1]] = struct{}{}
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	return names
}
