package config

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"

	"github.com/Cometline/cometline/cometmind/internal/paths"
)

func loadCometlineSettingsJSON(path string) (*Config, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	var raw cometlineSettingsJSON
	if err := json.Unmarshal(data, &raw); err != nil {
		return nil, fmt.Errorf("parse cometline settings: %w", err)
	}
	cfg, err := adaptCometlineSettings(raw)
	if err == nil && cfg.StoredPromptPath != "" && desktopStampedPrompt(path, data) {
		cfg.StoredPromptPath = ""
	}
	return cfg, err
}

// desktopStampedPrompt reports whether an older desktop release wrote
// cometmind.systemPromptPath. Those releases kept desktop keys in the same
// file or a copy of the path in cometline-desktop.json.
func desktopStampedPrompt(path string, data []byte) bool {
	has := func(raw []byte, keys ...string) bool {
		var doc map[string]json.RawMessage
		if json.Unmarshal(raw, &doc) != nil {
			return false
		}
		for _, k := range keys {
			if _, ok := doc[k]; ok {
				return true
			}
		}
		return false
	}
	if has(data, "app", "appearance", "shortcuts") {
		return true
	}
	desktop, err := os.ReadFile(filepath.Join(filepath.Dir(path), "cometline-desktop.json"))
	return err == nil && has(desktop, "systemPromptPath", "systemPromptPaths")
}

// ValidateCometlineSettingsJSON checks whether data can be used as Cometline's
// saved settings file without applying environment overrides.
func ValidateCometlineSettingsJSON(data []byte) error {
	var raw cometlineSettingsJSON
	if err := json.Unmarshal(data, &raw); err != nil {
		return fmt.Errorf("parse cometline settings: %w", err)
	}
	_, err := adaptCometlineSettings(raw)
	return err
}

func writeMinimalCometlineSettingsJSON(path string, def *Config) error {
	raw := cometlineSettingsJSON{
		Providers: []cometlineProviderJSON{
			{
				ID:            def.DefaultProviderID,
				Name:          def.DefaultProviderID,
				Method:        def.DefaultProviderID,
				Enabled:       true,
				BaseURL:       def.BaseURL,
				EnabledModels: []string{def.DefaultModelID},
				Models:        []string{def.DefaultModelID},
				SelectedModel: def.DefaultModelID,
			},
		},
		DefaultProviderID: def.DefaultProviderID,
		DefaultModelID:    def.DefaultModelID,
		Cometmind: cometlineCometmindJSON{
			ACP: cometlineACPJSON{
				Enabled:        boolPtr(false),
				DefaultHarness: "opencode",
			},
			Skills: cometlineSkillsJSON{
				Enabled:         true,
				IncludeOpenCode: true,
				IncludeClaude:   true,
			},
		},
	}
	data, err := json.MarshalIndent(raw, "", "  ")
	if err != nil {
		return err
	}
	return os.WriteFile(path, data, 0o600)
}

// SavedLogLevel returns cometmind.logLevel from the settings file without
// creating one.
func SavedLogLevel() string {
	path, err := paths.SettingsPath()
	if err != nil {
		return ""
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return ""
	}
	var raw struct {
		Cometmind struct {
			LogLevel string `json:"logLevel"`
		} `json:"cometmind"`
	}
	if json.Unmarshal(data, &raw) != nil {
		return ""
	}
	return raw.Cometmind.LogLevel
}
