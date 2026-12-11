package session

import (
	"fmt"
	"strings"
)

// AgentMode selects how the parent agent works for a session or turn.
// It is not an OS sandbox. Auto and cstack share the full tool surface.
// Cstack adds a workflow prompt; it does not remove tools.
type AgentMode string

const (
	// AgentModeAuto preserves the full parent-agent tool surface.
	AgentModeAuto AgentMode = "auto"
	// AgentModeCstack is the workflow mode. It keeps the full tool surface and
	// asks the agent to follow playbooks, principles, and a turn todo list.
	AgentModeCstack AgentMode = "cstack"
	// agentModePlan is the retired read-only planning value. Stored rows and
	// old clients may still send it; ParseAgentMode maps it to cstack.
	agentModePlan AgentMode = "plan"
)

// ValidAgentModes lists the accepted agent mode values.
var ValidAgentModes = []AgentMode{AgentModeAuto, AgentModeCstack}

// ParseAgentMode validates a wire value. Empty defaults to auto. The retired
// "plan" value is accepted and returned as cstack so old sessions keep working.
// Unknown values fail closed.
func ParseAgentMode(raw string) (AgentMode, error) {
	switch AgentMode(strings.TrimSpace(strings.ToLower(raw))) {
	case "":
		return AgentModeAuto, nil
	case AgentModeAuto:
		return AgentModeAuto, nil
	case AgentModeCstack, agentModePlan:
		return AgentModeCstack, nil
	default:
		return "", fmt.Errorf("invalid agent mode %q (expected auto or cstack)", raw)
	}
}

// IsCstack reports whether the mode is the workflow mode.
func (m AgentMode) IsCstack() bool {
	return m == AgentModeCstack
}
