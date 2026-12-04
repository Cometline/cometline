package repoinvariants

import (
	"fmt"
	"strings"
)

const (
	agentsMinCoreBytes = 1800
)

// AgentsCore strips an optional GitNexus-injected trailer from AGENTS.md bytes.
func AgentsCore(content string) string {
	if i := strings.Index(content, "<!-- gitnexus:start -->"); i >= 0 {
		content = content[:i]
	}
	return strings.TrimSpace(content)
}

// ValidateAgentsMarkdown reports whether AGENTS.md contains real contributor
// instructions rather than a self-referential pointer stub.
func ValidateAgentsMarkdown(content string) error {
	core := AgentsCore(content)
	if core == "" {
		return fmt.Errorf("AGENTS.md is empty")
	}
	if !strings.HasPrefix(core, "# AGENTS.md") {
		return fmt.Errorf("AGENTS.md must start with # AGENTS.md (got Claude pointer or wrong title)")
	}
	if strings.HasPrefix(core, "# Claude Code") {
		return fmt.Errorf("AGENTS.md must not be the Claude pointer stub")
	}
	lower := strings.ToLower(core)
	if strings.Contains(lower, "single source of truth") && strings.Contains(core, "**[AGENTS.md](./AGENTS.md)**") {
		return fmt.Errorf("AGENTS.md must not only point to itself")
	}
	if len(core) < agentsMinCoreBytes {
		return fmt.Errorf("AGENTS.md core is %d bytes; need at least %d bytes of instruction text", len(core), agentsMinCoreBytes)
	}
	required := []string{
		"make check",
		"judgment",
		"type(scope)",
		"SOUL.md",
	}
	for _, needle := range required {
		if !strings.Contains(lower, strings.ToLower(needle)) {
			return fmt.Errorf("AGENTS.md missing required judgment topic %q", needle)
		}
	}
	return nil
}
