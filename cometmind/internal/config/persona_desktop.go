package config

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"strings"

	"github.com/Cometline/cometline/cometmind/internal/paths"
)

// desktopPersonas is the persona state Electron owns in cometline-desktop.json.
// CometMind only reads it.
type desktopPersonas struct {
	Paths map[string]string `json:"systemPromptPaths"`
	App   struct {
		Personas struct {
			Custom []struct {
				ID       string `json:"id"`
				Name     string `json:"name"`
				Job      string `json:"job"`
				SoulPath string `json:"soulPath"`
			} `json:"custom"`
			Preferences map[string]struct {
				Discord cometlineDiscordJSON `json:"discord"`
			} `json:"preferences"`
		} `json:"personas"`
	} `json:"app"`
}

var errDecodeDesktopPersonas = errors.New("decode persona settings")

// readDesktopPersonas reads the file on every call because Electron replaces
// it atomically without reloading the runtime.
func readDesktopPersonas() (desktopPersonas, error) {
	var desktop desktopPersonas
	path, err := paths.DesktopSettingsPath()
	if err != nil {
		return desktop, err
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		return desktop, err
	}
	if err := json.Unmarshal(raw, &desktop); err != nil {
		return desktop, fmt.Errorf("%w: %w", errDecodeDesktopPersonas, err)
	}
	return desktop, nil
}

// PersonaSoulPath returns the SOUL file a persona runs with, falling back to
// the roster entry when Electron has not published a path for it.
func PersonaSoulPath(personaID string) (string, error) {
	if override := strings.TrimSpace(os.Getenv("COMETMIND_SYSTEM_PROMPT_PATH")); override != "" {
		return override, nil
	}
	desktop, err := readDesktopPersonas()
	if err != nil && !errors.Is(err, os.ErrNotExist) && !errors.Is(err, errDecodeDesktopPersonas) {
		return "", err
	}
	if prompt := strings.TrimSpace(desktop.Paths[personaID]); prompt != "" {
		return prompt, nil
	}
	for _, row := range desktop.App.Personas.Custom {
		if soul := strings.TrimSpace(row.SoulPath); strings.TrimSpace(row.ID) == personaID && soul != "" {
			return soul, nil
		}
	}
	return "", errors.New("live SOUL could not be read")
}
