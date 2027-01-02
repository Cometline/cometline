package settings

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"strings"

	"github.com/Cometline/cometline/cometmind/internal/paths"
	"github.com/Cometline/cometline/cometmind/internal/settingsapply"
)

// AddSettingsTools registers the parent-agent settings tools.
func AddSettingsTools(add func(Tool), runtime SettingsRuntime) {
	if add == nil {
		return
	}
	add(listSettingsTool{})
	add(getSettingsTool{})
	add(patchSettingsTool{Runtime: runtime})
}

// SettingsRuntime applies settings changes without killing the current agent
// turn. It shares one queue with changes made by clients.
type SettingsRuntime interface {
	AgentPatch(ctx context.Context, patch map[string]any) ([]string, error)
}

type listSettingsTool struct{}

func (listSettingsTool) Spec() ToolSpec {
	return ToolSpec{
		Name: "list_settings",
		Description: "List agent-editable paths in ~/.cometmind/cometline-settings.json (runtime). " +
			"Client preferences (appearance, shortcuts, app) and personas are unsupported here. " +
			"Apply classes: reload, gateway, or unsupported.",
		Parameters: json.RawMessage(`{"type":"object","properties":{}}`),
	}
}

func (listSettingsTool) Execute(_ context.Context, _ json.RawMessage) (Result, error) {
	b, err := json.MarshalIndent(settingsapply.Catalog(), "", "  ")
	if err != nil {
		return Result{OK: false, Output: err.Error()}, nil
	}
	return Result{OK: true, Output: string(b)}, nil
}

type getSettingsTool struct{}

func (getSettingsTool) Spec() ToolSpec {
	return ToolSpec{
		Name: "get_settings",
		Description: "Read ~/.cometmind/cometline-settings.json (runtime only; not desktop UI). " +
			"Optional dotted path subtree. Secret fields are redacted to " +
			settingsapply.SecretSentinel + " with a sibling <field>_has_value boolean. Never expect raw API keys.",
		Parameters: json.RawMessage(`{
			"type":"object",
			"properties":{
				"path":{"type":"string","description":"Optional dotted path such as cometmind.memory or providers. Empty returns the full document."}
			}
		}`),
	}
}

func (getSettingsTool) Execute(_ context.Context, input json.RawMessage) (Result, error) {
	var in struct {
		Path string `json:"path"`
	}
	if len(input) > 0 {
		if err := json.Unmarshal(input, &in); err != nil {
			return Result{OK: false, Output: "invalid tool input: " + err.Error()}, nil
		}
	}
	doc, err := readSettingsDoc()
	if err != nil {
		return Result{OK: false, Output: err.Error()}, nil
	}
	doc = settingsapply.StripDesktopKeys(doc)
	redacted := settingsapply.RedactSecrets(doc)
	view := any(redacted)
	if p := strings.TrimSpace(in.Path); p != "" {
		view, err = valueAtPath(redacted, p)
		if err != nil {
			return Result{OK: false, Output: err.Error()}, nil
		}
	}
	b, err := json.MarshalIndent(view, "", "  ")
	if err != nil {
		return Result{OK: false, Output: err.Error()}, nil
	}
	return Result{OK: true, Output: string(b)}, nil
}

type patchSettingsTool struct {
	Runtime SettingsRuntime
}

func (patchSettingsTool) Spec() ToolSpec {
	return ToolSpec{
		Name: "patch_settings",
		Description: "Deep-merge a JSON patch into ~/.cometmind/cometline-settings.json (mode 0600), then apply: " +
			"in-place Runtime.Reload for almost all fields, or gateway process restart when cometmind.gateway changes. " +
			"Secret fields set to " + settingsapply.SecretSentinel + " or *** keep the previous value. " +
			"Rejects appearance/shortcuts/app, personas, systemPromptPath, and host/port. " +
			"Does not restart the main CometMind serve process.",
		Parameters: json.RawMessage(`{
			"type":"object",
			"properties":{
				"patch":{"type":"object","description":"Partial settings object to deep-merge"}
			},
			"required":["patch"]
		}`),
	}
}

func (t patchSettingsTool) Execute(ctx context.Context, input json.RawMessage) (Result, error) {
	var in struct {
		Patch map[string]any `json:"patch"`
	}
	if err := json.Unmarshal(input, &in); err != nil {
		return Result{OK: false, Output: "invalid tool input: " + err.Error()}, nil
	}
	if in.Patch == nil {
		return Result{OK: false, Output: "patch is required"}, nil
	}
	if desktopKeys := settingsapply.DesktopKeysInPatch(in.Patch); len(desktopKeys) > 0 {
		return Result{OK: false, Output: settingsapply.FormatUnsupported(desktopKeys)}, nil
	}

	if t.Runtime == nil {
		return Result{OK: false, Output: "settings runtime is not wired"}, nil
	}
	applied, err := t.Runtime.AgentPatch(ctx, in.Patch)
	if err != nil {
		return Result{OK: false, Output: err.Error()}, nil
	}
	settingsPath, err := paths.SettingsPath()
	if err != nil {
		return Result{OK: false, Output: err.Error()}, nil
	}

	out := map[string]any{
		"ok":           true,
		"apply":        applied,
		"settingsPath": settingsPath,
		"note":         "Secrets were preserved when patch used " + settingsapply.SecretSentinel + "/****. Main serve process was not restarted.",
	}
	b, _ := json.MarshalIndent(out, "", "  ")
	return Result{OK: true, Output: string(b)}, nil
}

func readSettingsDoc() (map[string]any, error) {
	settingsPath, err := paths.SettingsPath()
	if err != nil {
		return nil, err
	}
	data, err := paths.ReadFile(settingsPath)
	if err != nil {
		if os.IsNotExist(err) {
			return nil, fmt.Errorf("settings file does not exist at %s", settingsPath)
		}
		return nil, err
	}
	var doc map[string]any
	if err := json.Unmarshal(data, &doc); err != nil {
		return nil, fmt.Errorf("parse settings: %w", err)
	}
	return doc, nil
}

func valueAtPath(doc map[string]any, path string) (any, error) {
	parts := strings.Split(path, ".")
	var cur any = doc
	for _, part := range parts {
		m, ok := cur.(map[string]any)
		if !ok {
			return nil, fmt.Errorf("path %q not found", path)
		}
		next, ok := m[part]
		if !ok {
			return nil, fmt.Errorf("path %q not found", path)
		}
		cur = next
	}
	return cur, nil
}
