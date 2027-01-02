package spaces

import (
	"context"
	"encoding/json"
	"strings"

	"github.com/Cometline/cometline/cometmind/internal/tools/toolkit"
)

type ProposeSoulUpdate struct {
	Sessions  Reader
	SessionID string
	Personas  Personas
}

func (ProposeSoulUpdate) Spec() toolkit.ToolSpec {
	return toolkit.ToolSpec{
		Name: "propose_soul_update",
		Description: "Propose a new SOUL for the calling persona. Any installed persona may call this from its own main chat. " +
			"The user reviews the proposal in Settings; this tool never changes the live SOUL.",
		Parameters: json.RawMessage(`{"type":"object","properties":{
			"soul_markdown":{"type":"string","minLength":1},
			"reason":{"type":"string","minLength":1,"maxLength":500}
		},"required":["soul_markdown","reason"],"additionalProperties":false}`),
	}
}

func (t ProposeSoulUpdate) Execute(ctx context.Context, input json.RawMessage) (toolkit.Result, error) {
	var args struct {
		SoulMarkdown string `json:"soul_markdown"`
		Reason       string `json:"reason"`
	}
	if err := decode(ctx, t.SessionID, input, &args); err != nil {
		return toolkit.InvalidToolInputResult("propose_soul_update", input, err), nil
	}
	if t.Sessions == nil {
		return toolkit.Result{Output: "session is required"}, nil
	}
	caller, err := t.Sessions.GetSession(ctx, t.SessionID)
	if err != nil {
		return toolkit.Result{Output: err.Error()}, nil
	}
	if !caller.IsChat() {
		return toolkit.Result{Output: "only an installed persona main chat can propose a SOUL update"}, nil
	}
	if t.Personas == nil {
		return toolkit.Result{Output: personasUnavailable}, nil
	}
	p, err := t.Personas.Propose(ctx, caller.Persona(), args.SoulMarkdown, args.Reason)
	if err != nil {
		return toolkit.Result{Output: err.Error()}, nil
	}
	return result(map[string]any{
		"status":      "proposed",
		"reason":      p.Reason,
		"proposed_at": p.ProposedAt,
		"base_hash":   p.BaseHash,
		"bytes":       len(strings.TrimSpace(args.SoulMarkdown)),
	}, nil)
}
