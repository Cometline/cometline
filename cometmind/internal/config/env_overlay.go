package config

import (
	"os"
	"strings"
)

// overlayProviderEnv applies one-off environment overrides to the default
// provider entry. They are never written to the settings file.
func overlayProviderEnv(c *Config) {
	entry := c.FindProvider(c.DefaultProviderID)
	if entry == nil {
		return
	}
	if base := strings.TrimSpace(os.Getenv("COMETMIND_BASE_URL")); base != "" {
		entry.BaseURL = base
	}
	if model := strings.TrimSpace(os.Getenv("COMETMIND_MODEL")); model != "" {
		entry.Model = model
	}
	if key := strings.TrimSpace(os.Getenv("COMETMIND_API_KEY")); key != "" {
		entry.APIKey = key
		return
	}
	if entry.APIKey != "" {
		return
	}
	switch entry.Method {
	case ProviderAnthropic:
		entry.APIKey = strings.TrimSpace(os.Getenv("ANTHROPIC_API_KEY"))
	case ProviderOpenAI:
		entry.APIKey = strings.TrimSpace(os.Getenv("OPENAI_API_KEY"))
	}
}
