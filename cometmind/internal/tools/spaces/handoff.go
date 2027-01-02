package spaces

import (
	"context"
	"encoding/json"

	"github.com/Cometline/cometline/cometmind/internal/handoff/contract"
	"github.com/Cometline/cometline/cometmind/internal/tools/toolkit"
)

// HandoffFunc hands a question from session fromID to another persona.
type HandoffFunc func(ctx context.Context, fromID string, req contract.Request) (contract.Card, error)

// HandoffSpace exposes persona handoff to the agent. Register it only when
// Handoff is set.
type HandoffSpace struct {
	SessionID string
	Handoff   HandoffFunc
}

func (HandoffSpace) Spec() toolkit.ToolSpec {
	return toolkit.ToolSpec{
		Name: "handoff_space",
		Description: "Ask another persona on this runtime. A turn may hand off more than once, including asking back. " +
			"Omit target_session_id to continue the existing handoff chat for that persona. Set new_session to open another chat. " +
			"Optionally share only explicitly selected owned file IDs. " +
			"Returns when that persona has the question, not when they have answered. Do not poll. " +
			"A later run brings session_id, status, and reply. Do not treat the handoff as accepted work until that run has seen the result. " +
			"Reply to the user with the persona name, not the id.",
		Parameters: json.RawMessage(`{"type":"object","properties":{
			"to_persona_id":{"type":"string","minLength":1},
			"text":{"type":"string","minLength":1},
			"target_session_id":{"type":"string"},
			"new_session":{"type":"boolean"},
			"file_ids":{"type":"array","items":{"type":"string","minLength":1}}
		},"required":["to_persona_id","text"],"additionalProperties":false}`),
	}
}

func (t HandoffSpace) Execute(ctx context.Context, input json.RawMessage) (toolkit.Result, error) {
	var req contract.Request
	if err := decode(ctx, t.SessionID, input, &req); err != nil {
		return toolkit.InvalidToolInputResult("handoff_space", input, err), nil
	}
	card, err := t.Handoff(ctx, t.SessionID, req)
	return result(card, err)
}
