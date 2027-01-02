package spaces

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"

	"github.com/Cometline/cometline/cometmind/internal/paths"
	"github.com/Cometline/cometline/cometmind/internal/tools/toolkit"
)

type SavePersona struct {
	Sessions  Reader
	SessionID string
}

func (SavePersona) Spec() toolkit.ToolSpec {
	return toolkit.ToolSpec{
		Name: "save_persona",
		Description: "Create or edit another persona. Only Orb may call this. " +
			"Rejects a target id of orb. Does not delete a persona. " +
			"Writes SOUL.md. Omit job to keep it or pass an empty string to clear it.",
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
	if caller.Persona() != "orb" {
		return toolkit.Result{Output: "only orb can save a persona"}, nil
	}
	name := strings.TrimSpace(args.Name)
	soul := strings.TrimSpace(args.SoulMarkdown)
	if name == "" || soul == "" {
		return toolkit.Result{Output: "name and soul_markdown are required"}, nil
	}
	id := slug(args.ID)
	if id == "" {
		id = slug(name)
	}
	if id == "" || id == "orb" {
		return toolkit.Result{Output: "orb cannot be edited"}, nil
	}
	card, err := writePersona(id, name, args.Job, soul)
	return result(card, err)
}

func slug(value string) string {
	value = strings.ToLower(strings.TrimSpace(value))
	var b strings.Builder
	dash := false
	for _, r := range value {
		ok := (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9')
		if ok {
			b.WriteRune(r)
			dash = false
			continue
		}
		if b.Len() > 0 && !dash {
			b.WriteByte('-')
			dash = true
		}
	}
	out := strings.Trim(b.String(), "-")
	if len(out) > 48 {
		out = strings.Trim(out[:48], "-")
	}
	return out
}

type personaCard struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Job  string `json:"job"`
}

func writePersona(id, name string, requestedJob *string, soul string) (personaCard, error) {
	dir, err := paths.DataDir()
	if err != nil {
		return personaCard{}, err
	}
	personaDir := filepath.Join(dir, "personas", id)
	if err := os.MkdirAll(personaDir, 0o700); err != nil {
		return personaCard{}, err
	}
	soulPath := filepath.Join(personaDir, "SOUL.md")
	if err := os.WriteFile(soulPath, []byte(soul+"\n"), 0o600); err != nil {
		return personaCard{}, err
	}
	settingsPath := filepath.Join(dir, "cometline-desktop.json")
	desktop := map[string]any{}
	if raw, err := os.ReadFile(settingsPath); err == nil {
		if err := json.Unmarshal(raw, &desktop); err != nil {
			return personaCard{}, err
		}
	} else if !errors.Is(err, os.ErrNotExist) {
		return personaCard{}, err
	}
	app, _ := desktop["app"].(map[string]any)
	if app == nil {
		app = map[string]any{}
	}
	personas, _ := app["personas"].(map[string]any)
	if personas == nil {
		personas = map[string]any{}
	}
	custom, _ := personas["custom"].([]any)
	var kept map[string]any
	next := make([]any, 0, len(custom)+1)
	for _, item := range custom {
		row, ok := item.(map[string]any)
		if !ok || row["id"] == id {
			if ok && row["id"] == id {
				kept = row
			}
			continue
		}
		next = append(next, row)
	}
	if kept == nil {
		kept = map[string]any{"id": id}
	}
	kept["name"] = name
	job, _ := kept["job"].(string)
	if requestedJob != nil {
		job = strings.TrimSpace(*requestedJob)
	}
	kept["job"] = job
	kept["soulPath"] = soulPath
	next = append(next, kept)
	personas["custom"] = next
	app["personas"] = personas
	desktop["app"] = app
	raw, err := json.MarshalIndent(desktop, "", "  ")
	if err != nil {
		return personaCard{}, err
	}
	// Publish a complete document to the desktop settings watcher.
	tmp, err := os.CreateTemp(dir, ".persona-*")
	if err != nil {
		return personaCard{}, err
	}
	defer os.Remove(tmp.Name())
	_, writeErr := tmp.Write(append(raw, '\n'))
	if err := errors.Join(writeErr, tmp.Close()); err != nil {
		return personaCard{}, err
	}
	if err := os.Rename(tmp.Name(), settingsPath); err != nil {
		return personaCard{}, err
	}
	return personaCard{ID: id, Name: name, Job: job}, nil
}
