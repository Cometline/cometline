package runtime

import (
	"context"
	"fmt"
	"strings"

	"github.com/Cometline/cometline/cometmind/internal/config"
	"github.com/Cometline/cometline/cometmind/internal/event"
	"github.com/Cometline/cometline/cometmind/internal/paths"
	"github.com/Cometline/cometline/cometmind/internal/persona"
	"github.com/Cometline/cometline/cometmind/internal/tools"
)

func (r *Runtime) openPersonas(ctx context.Context) error {
	dir, err := paths.DataDir()
	if err != nil {
		return fmt.Errorf("data dir: %w", err)
	}
	home, _ := paths.Home()
	r.Personas = persona.New(persona.NewSQLiteStore(r.DB))
	if err := r.Personas.ImportLegacy(ctx, persona.LegacySource{DataDir: dir, Home: home}); err != nil {
		return err
	}
	r.Personas.OnChange(func(c persona.Change) {
		r.Events.Publish(event.PersonasChanged(c.PersonaID))
	})
	return nil
}

func (r *Runtime) people() []persona.Person {
	if r.Personas == nil {
		return persona.DefaultPeople()
	}
	return r.Personas.People()
}

func (r *Runtime) personaTools() tools.Personas {
	if r.Personas == nil {
		return nil
	}
	return r.Personas
}

func (r *Runtime) soulFor(personaID string) (string, error) {
	if r.Config.SystemPromptPath != "" {
		return loadSystemPrompt(r.Config.SystemPromptPath)
	}
	if r.Personas == nil {
		return "", nil
	}
	return r.Personas.Prompt(context.Background(), personaID)
}

// DiscordConfigForPersona returns one persona's Discord gateway settings. It
// does not fall back to the shared gateway settings.
func (r *Runtime) DiscordConfigForPersona(ctx context.Context, personaID string) (config.DiscordGatewayConfig, error) {
	d, err := r.Personas.DiscordConfig(ctx, personaID)
	if err != nil {
		return config.DiscordGatewayConfig{}, err
	}
	cfg := config.DiscordGatewayConfig{
		Enabled:         d.Enabled,
		BotToken:        strings.TrimSpace(d.BotToken),
		BotTokenEnv:     strings.TrimSpace(d.BotTokenEnv),
		AllowedUsers:    append([]string(nil), d.AllowedUsers...),
		AllowedChannels: append([]string(nil), d.AllowedChannels...),
		RequireMention:  d.RequireMention,
		WorkspacePath:   strings.TrimSpace(d.WorkspacePath),
		Provider:        strings.TrimSpace(d.ProviderID),
		Model:           strings.TrimSpace(d.ModelID),
	}
	if cfg.BotTokenEnv == "" {
		cfg.BotTokenEnv = "DISCORD_BOT_TOKEN"
	}
	return cfg, nil
}
