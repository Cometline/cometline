package spaces

import (
	"context"
	"encoding/json"
	"strings"

	"github.com/Cometline/cometline/cometmind/internal/persona"
	"github.com/Cometline/cometline/cometmind/internal/tools/toolkit"
)

// Personas is the part of the persona module agents may use. It offers no
// way to delete a persona.
type Personas interface {
	Installed(ctx context.Context, id string) bool
	SaveFromAgent(ctx context.Context, caller string, change persona.AgentChange) (persona.Person, error)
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
		Description: "Create a persona, or edit yourself or another persona. Changes apply at once, so use this when the user asks for it. " +
			"Pass your own id to edit yourself. Only Orb can edit Orb. Does not delete a persona or change avatars. " +
			"A new persona needs name and soul_markdown. When editing, omitted fields keep their values and an empty job clears it. " +
			"soul_markdown replaces the whole SOUL; the previous one is kept in history for the user to restore.",
		Parameters: json.RawMessage(`{"type":"object","properties":{
			"id":{"type":"string","description":"Persona to edit. Omit to derive it from name."},
			"name":{"type":"string","minLength":1},
			"job":{"type":"string"},
			"soul_markdown":{"type":"string","minLength":1}
		},"additionalProperties":false}`),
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
	if !caller.IsChat() {
		return toolkit.Result{Output: "only a persona's main chat can save a persona"}, nil
	}
	change := persona.AgentChange{ID: strings.TrimSpace(args.ID), Name: strings.TrimSpace(args.Name), Job: args.Job, Soul: strings.TrimSpace(args.SoulMarkdown)}
	if change.ID == "" && change.Name == "" {
		return toolkit.Result{Output: "id or name is required"}, nil
	}
	if t.Personas == nil {
		return toolkit.Result{Output: personasUnavailable}, nil
	}
	return result(t.Personas.SaveFromAgent(ctx, caller.Persona(), change))
}
