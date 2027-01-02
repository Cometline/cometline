package config

import (
	"os"
	"path/filepath"
	"testing"
)

func TestPersonaSoulPath(t *testing.T) {
	for _, tc := range []struct {
		name, desktop, override, want string
	}{
		{"override", `{"systemPromptPaths":{"kitty":"/a"}}`, "/env", "/env"},
		{"published", `{"systemPromptPaths":{"kitty":"/a"},"app":{"personas":{"custom":[{"id":"kitty","soulPath":"/b"}]}}}`, "", "/a"},
		{"roster fallback", `{"app":{"personas":{"custom":[{"id":"kitty","soulPath":"/b"}]}}}`, "", "/b"},
		{"unknown", `{"systemPromptPaths":{"orb":"/a"}}`, "", ""},
		{"malformed", `{`, "", ""},
		{"missing", "", "", ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			dir := t.TempDir()
			t.Setenv("COMETMIND_DATA_DIR", dir)
			t.Setenv("COMETMIND_SYSTEM_PROMPT_PATH", tc.override)
			if tc.desktop != "" {
				if err := os.WriteFile(filepath.Join(dir, "cometline-desktop.json"), []byte(tc.desktop), 0o600); err != nil {
					t.Fatal(err)
				}
			}
			got, err := PersonaSoulPath("kitty")
			if got != tc.want || (err != nil) != (tc.want == "") {
				t.Fatalf("PersonaSoulPath = %q, %v; want %q", got, err, tc.want)
			}
		})
	}
}

func TestDiscordConfigForPersona(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("COMETMIND_DATA_DIR", dir)
	raw := `{"app":{"personas":{"preferences":{"kitty":{"discord":{"enabled":true,"botToken":"tok"}}}}}}`
	if err := os.WriteFile(filepath.Join(dir, "cometline-desktop.json"), []byte(raw), 0o600); err != nil {
		t.Fatal(err)
	}
	cfg, err := DiscordConfigForPersona("kitty")
	if err != nil || !cfg.Enabled || cfg.BotToken != "tok" {
		t.Fatalf("DiscordConfigForPersona = %#v, %v", cfg, err)
	}
	if _, err := DiscordConfigForPersona("orb"); !os.IsNotExist(err) {
		t.Fatalf("missing persona err = %v", err)
	}
}
