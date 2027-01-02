package settingsapply_test

import (
	"testing"

	"github.com/Cometline/cometline/cometmind/internal/settingsapply"
)

func TestStripDesktopKeys(t *testing.T) {
	doc := map[string]any{
		"providers":  []any{map[string]any{"id": "openai"}},
		"appearance": map[string]any{},
		"shortcuts":  map[string]any{},
		"app":        map[string]any{"personaId": "minako"},
		"cometmind":  map[string]any{"systemPromptPath": "/tmp/SOUL.md"},
	}
	stripped := settingsapply.StripDesktopKeys(doc)
	for _, key := range []string{"appearance", "shortcuts", "app"} {
		if _, ok := stripped[key]; ok {
			t.Errorf("%s should be stripped", key)
		}
		if _, ok := doc[key]; !ok {
			t.Errorf("%s was removed from the input", key)
		}
	}
	if stripped["cometmind"].(map[string]any)["systemPromptPath"] != "/tmp/SOUL.md" {
		t.Error("runtime settings should keep the systemPromptPath stamp")
	}
	if _, ok := stripped["providers"]; !ok {
		t.Error("providers were dropped")
	}
}

func TestDesktopKeysInPatch(t *testing.T) {
	keys := settingsapply.DesktopKeysInPatch(map[string]any{
		"appearance": map[string]any{},
		"cometmind":  map[string]any{"maxTokens": 1},
	})
	if len(keys) != 1 || keys[0] != "appearance" {
		t.Fatalf("keys=%v", keys)
	}
}
