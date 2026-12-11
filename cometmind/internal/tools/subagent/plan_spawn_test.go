package subagent

import (
	"context"
	"encoding/json"
	"strings"
	"testing"

	"github.com/Cometline/cometline/cometmind/internal/session"
)

func TestSpawnGeneralAgentCstackAllowsCoding(t *testing.T) {
	tool := SpawnGeneralAgent{AgentMode: session.AgentModeCstack}
	res, err := tool.Execute(context.Background(), json.RawMessage(`{"task":"fix bug","kind":"coding"}`))
	if err != nil {
		t.Fatalf("Execute() error = %v", err)
	}
	if strings.Contains(res.Output, "not allowed") {
		t.Fatalf("cstack rejected coding: %+v", res)
	}
	if !res.OK && !strings.Contains(res.Output, "not configured") {
		t.Fatalf("coding result = %+v, want config failure after passing the mode gate", res)
	}
}

func TestSpawnGeneralAgentAutoModeSpecAdvertisesCoding(t *testing.T) {
	spec := (SpawnGeneralAgent{AgentMode: session.AgentModeAuto}).Spec()
	if !strings.Contains(strings.ToLower(spec.Description), "kind=coding") {
		t.Fatalf("Auto description does not advertise coding: %q", spec.Description)
	}
}

func TestSpawnGeneralAgentPlanModeAllowsResearch(t *testing.T) {
	tool := SpawnGeneralAgent{AgentMode: session.AgentModeCstack}

	// Research children pass the mode gate; with nil deps they fail later on
	// configuration, which proves the gate did not reject them.
	for _, kind := range []string{"", "research", "general"} {
		body := `{"task":"explore"}`
		if kind != "" {
			body = `{"task":"explore","kind":"` + kind + `"}`
		}
		res, err := tool.Execute(context.Background(), json.RawMessage(body))
		if err != nil {
			t.Fatalf("Execute(kind=%q) error = %v", kind, err)
		}
		if strings.Contains(res.Output, "not allowed") {
			t.Fatalf("kind=%q was rejected: %+v", kind, res)
		}
		if !res.OK && !strings.Contains(res.Output, "not configured") {
			t.Fatalf("kind=%q result = %+v, want config failure after passing gate", kind, res)
		}
	}
}

func TestSpawnGeneralAgentAutoModeAllowsCoding(t *testing.T) {
	tool := SpawnGeneralAgent{AgentMode: session.AgentModeAuto}
	res, err := tool.Execute(context.Background(), json.RawMessage(`{"task":"fix bug","kind":"coding"}`))
	if err != nil {
		t.Fatalf("Execute() error = %v", err)
	}
	if strings.Contains(res.Output, "not allowed") {
		t.Fatalf("auto mode should not reject coding: %+v", res)
	}
	if !res.OK && !strings.Contains(res.Output, "not configured") {
		t.Fatalf("coding result = %+v, want config failure after passing gate", res)
	}
}
