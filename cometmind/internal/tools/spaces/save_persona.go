package spaces

import (
	"context"
	"encoding/json"
	"strings"

	"github.com/Cometline/cometline/cometmind/internal/persona"
	"github.com/Cometline/cometline/cometmind/internal/tools/toolkit"
)

// Personas is the part of the persona module agents may use.
type Personas interface {
	SaveFromAgent(ctx context.Context, id, name string, job *string, soul string) (persona.Person, error)
	Propose(ctx context.Context, id, soul, reason string) (persona.Proposal, error)
}

const personasUnavailable = "personas are unavailable on this runtime"

type SavePersona struct {
	Sessions  Reader
	SessionID string
	Personas  Personas
}

func (SavePersona) Spec() toolkit.ToolSpec {
	return toolkit.ToolSpec{
		Name: "save_persona",
		Description: "Create or edit another persona. Only Orb may call this. " +
			"Rejects a target id of orb. Does not delete a persona. " +
			"Omit job to keep it or pass an empty string to clear it.",
		Parameters: json.RawMessage(`{"type":"object","properties":{
			"id":{"type":"string"},
			"name":{"type":"string","minLength":1},
			"job":{"type":"string"},
			"soul_markdown":{"type":"string","minLength":1}
		},"required":["name","soul_markdown"],"additionalProperties":false}`),
	}
}

func (t SavePersona) Execute(ctx context.Context, input json.RawMessage) (toolkit.Result, error) {
	var args struct {
		ID           string  `json:"id"`
		Name         string  `json:"name"`
		Job          *string `json:"job"`
		SoulMarkdown string  `json:"soul_markdown"`
	}
	if err := decode(ctx, t.SessionID, input, &args); err != nil {
		return toolkit.InvalidToolInputResult("save_persona", input, err), nil
	}
	if t.Sessions == nil {
		return toolkit.Result{Output: "session is required"}, nil
	}
	caller, err := t.Sessions.GetSession(ctx, t.SessionID)
	if err != nil {
		return toolkit.Result{Output: err.Error()}, nil
	}
	if caller.Persona() != persona.DefaultID {
		return toolkit.Result{Output: "only orb can save a persona"}, nil
	}
	name := strings.TrimSpace(args.Name)
	soul := strings.TrimSpace(args.SoulMarkdown)
	if name == "" || soul == "" {
		return toolkit.Result{Output: "name and soul_markdown are required"}, nil
	}
	if t.Personas == nil {
		return toolkit.Result{Output: personasUnavailable}, nil
	}
	return result(t.Personas.SaveFromAgent(ctx, args.ID, name, args.Job, soul))
}
