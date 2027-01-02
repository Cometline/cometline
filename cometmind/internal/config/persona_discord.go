package config

import (
	"os"
	"strings"
)

// DiscordConfigForPersona reads one persona's Discord gateway fields from
// desktop settings. It does not fall back to the shared gateway object.
func DiscordConfigForPersona(personaID string) (DiscordGatewayConfig, error) {
	id := strings.TrimSpace(personaID)
	desktop, err := readDesktopPersonas()
	if err != nil {
		return DiscordGatewayConfig{}, err
	}
	pref, ok := desktop.App.Personas.Preferences[id]
	if !ok {
		return DiscordGatewayConfig{}, os.ErrNotExist
	}
	return adaptDiscordJSON(pref.Discord), nil
}
