package config

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"

	"github.com/Cometline/cometline/cometmind/internal/paths"
)

func loadCometlineSettingsJSON(path string) (*Config, error) {
	data, err := paths.ReadFile(path)
	if err != nil {
		return nil, err
	}
	var raw cometlineSettingsJSON
	if err := json.Unmarshal(data, &raw); err != nil {
		return nil, fmt.Errorf("parse cometline settings: %w", err)
	}
	if raw.Cometmind.SystemPromptPath != "" && desktopInstall(path, data) {
		raw.Cometmind.SystemPromptPath = ""
	}
	return adaptCometlineSettings(raw)
}

// desktopInstall reports whether the desktop app uses this data directory.
// There personas own every SOUL, and older desktop releases stamped
// cometmind.systemPromptPath themselves.
func desktopInstall(path string, data []byte) bool {
	if _, err := os.Lstat(filepath.Join(filepath.Dir(path), "cometline-desktop.json")); !errors.Is(err, fs.ErrNotExist) {
		return true
	}
	var doc map[string]json.RawMessage
	if json.Unmarshal(data, &doc) != nil {
		return false
	}
	for _, k := range []string{"app", "appearance", "shortcuts"} {
		if _, ok := doc[k]; ok {
			return true
		}
	}
	return false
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
	data, err := paths.ReadFile(path)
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
