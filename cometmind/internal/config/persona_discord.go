package config

import (
	"encoding/json"
	"os"
	"strings"

	"github.com/Cometline/cometline/cometmind/internal/paths"
)

// DiscordConfigForPersona reads one persona's Discord gateway fields from
// desktop settings. It does not fall back to the shared gateway object.
func DiscordConfigForPersona(personaID string) (DiscordGatewayConfig, error) {
	id := strings.TrimSpace(personaID)
	path, err := paths.DesktopSettingsPath()
	if err != nil {
		return DiscordGatewayConfig{}, err
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		return DiscordGatewayConfig{}, err
	}
	var desktop struct {
		App struct {
			Personas struct {
				Preferences map[string]struct {
					Discord cometlineDiscordJSON `json:"discord"`
				} `json:"preferences"`
			} `json:"personas"`
		} `json:"app"`
	}
	if err := json.Unmarshal(raw, &desktop); err != nil {
		return DiscordGatewayConfig{}, err
	}
	pref, ok := desktop.App.Personas.Preferences[id]
	if !ok {
		return DiscordGatewayConfig{}, os.ErrNotExist
	}
	return adaptDiscordJSON(pref.Discord), nil
}
