package spaces

import (
	"context"
	"encoding/json"
	"errors"
	"strings"

	"github.com/Cometline/cometline/cometmind/internal/personasoul"
	"github.com/Cometline/cometline/cometmind/internal/tools/toolkit"
)

type ProposeSoulUpdate struct {
	Sessions  Reader
	SessionID string
}

func (ProposeSoulUpdate) Spec() toolkit.ToolSpec {
	return toolkit.ToolSpec{
		Name: "propose_soul_update",
		Description: "Propose a new SOUL for Orb itself. Only main-session Orb may call this. " +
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
	if Persona(caller) != "orb" || !IsChat(caller) {
		return toolkit.Result{Output: "only main-session orb can propose a SOUL update"}, nil
	}
	meta, err := personasoul.WriteProposal(args.SoulMarkdown, args.Reason)
	if err != nil {
		if errors.Is(err, personasoul.ErrProposalTooLarge) {
			return toolkit.Result{Output: "proposed SOUL exceeds size limit"}, nil
		}
		return toolkit.Result{Output: err.Error()}, nil
	}
	out := map[string]any{
		"status":      "proposed",
		"reason":      meta.Reason,
		"proposed_at": meta.ProposedAt,
		"base_hash":   meta.BaseHash,
	}
	if soul := strings.TrimSpace(args.SoulMarkdown); soul != "" {
		out["bytes"] = len(soul)
	}
	return result(out, nil)
}
