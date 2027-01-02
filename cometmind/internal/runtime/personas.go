package runtime

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/Cometline/cometline/cometmind/internal/gatewaysup"
	"github.com/Cometline/cometline/cometmind/internal/logging"

	"go.uber.org/zap"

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
	r.syncFallbackSoul()
	// Retention may prune the evidence before starters are considered.
	used, err := r.Personas.UsedBefore(ctx)
	r.usedBefore = used || err != nil
	if err := r.Personas.ImportLegacy(ctx, persona.LegacySource{DataDir: dir, Home: home}); err != nil {
		return err
	}
	r.Personas.OnChange(func(c persona.Change) {
		r.Events.Publish(event.PersonasChanged(c.PersonaID))
	})
	return nil
}

// syncFallbackSoul tells persona edits which SOUL a headless runtime uses.
func (r *Runtime) syncFallbackSoul() {
	if r.Personas == nil {
		return
	}
	soul, _ := loadSystemPrompt(r.Config.StoredPromptPath)
	r.Personas.SetFallbackSoul(soul)
}

// InstallStarterPersonas gives a new profile its shipped companions. A
// failure leaves the roster as it is and does not stop startup.
func (r *Runtime) InstallStarterPersonas(ctx context.Context, desktopCreated bool) {
	dir, err := paths.DataDir()
	if err == nil {
		err = r.Personas.InstallStarters(ctx, persona.ProfileSource{DataDir: dir, DesktopCreated: desktopCreated, UsedBefore: r.usedBefore})
	}
	if err != nil {
		logging.L().Error("persona.starters_failed", zap.Error(err))
	}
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
	fallback, err := loadSystemPrompt(r.Config.StoredPromptPath)
	if err != nil || r.Personas == nil {
		return fallback, err
	}
	return r.Personas.PromptOr(context.Background(), personaID, fallback)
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

// StartGateways runs the Discord gateways personas enabled and keeps them in
// step with later changes until Close. Only serve starts them. Call it before
// serving requests.
func (r *Runtime) StartGateways(ctx context.Context, serveURL string) (*gatewaysup.Supervisor, error) {
	binary, err := os.Executable()
	if err != nil {
		return nil, fmt.Errorf("locate cometmind binary: %w", err)
	}
	dir, err := paths.DataDir()
	if err != nil {
		return nil, fmt.Errorf("data dir: %w", err)
	}
	r.startGateways(ctx, gatewaysup.ExecLauncher{Binary: binary, ServeURL: serveURL, LogPath: filepath.Join(dir, "logs", "cometline-gateway.log"), Desktop: r.options.Desktop})
	return r.gateways, nil
}

func (r *Runtime) startGateways(ctx context.Context, launcher gatewaysup.Launcher) {
	sup := gatewaysup.New(r.Personas, launcher)
	r.gateways = sup
	sync := func() {
		if err := sup.Sync(context.WithoutCancel(ctx)); err != nil {
			logging.L().Warn("gateway.sync_failed", zap.Error(err))
		}
	}
	r.Personas.OnChange(func(c persona.Change) {
		if c.Discord {
			sync()
		}
	})
	sync()
	r.workers.Go(ctx, func(ctx context.Context) { r.Personas.Watch(ctx, 2*time.Second) })
}
