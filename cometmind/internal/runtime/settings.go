package runtime

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/Cometline/cometline/cometmind/internal/event"
	"github.com/Cometline/cometline/cometmind/internal/paths"
	"github.com/Cometline/cometline/cometmind/internal/processctl"
	"github.com/Cometline/cometline/cometmind/internal/runtimesettings"
	"github.com/Cometline/cometline/cometmind/internal/tools"
)

func (r *Runtime) openSettings() error {
	path, err := paths.SettingsPath()
	if err != nil {
		return fmt.Errorf("settings path: %w", err)
	}
	home, _ := paths.Home()
	r.Settings = runtimesettings.New(runtimesettings.Deps{
		Store:            runtimesettings.FileStore{Path: path},
		Applier:          settingsApplier{r},
		Changed:          func(rev string) { r.Events.Publish(event.SettingsChanged(rev)) },
		DefaultWorkspace: defaultWorkspace(filepath.Dir(path), home),
		CursorConfig:     filepath.Join(home, ".cursor", "mcp.json"),
	})
	return nil
}

// defaultWorkspace is the workspace the desktop app last opened on this
// machine, or ~/Cometline.
func defaultWorkspace(dataDir, home string) string {
	var store struct {
		WorkspacePath string `json:"workspacePath"`
	}
	if raw, err := paths.ReadFile(filepath.Join(dataDir, "cometline-workspace.json")); err == nil && json.Unmarshal(raw, &store) == nil {
		if path := strings.TrimSpace(store.WorkspacePath); path != "" {
			if info, err := os.Stat(path); err == nil && info.IsDir() {
				return path
			}
		}
	}
	if home == "" {
		return ""
	}
	return filepath.Join(home, "Cometline")
}

// SeedSettings writes the full default settings document on a fresh install,
// so the first client sees no half-configured provider.
func SeedSettings() error {
	path, err := paths.SettingsPath()
	if err != nil {
		return err
	}
	return runtimesettings.FileStore{Path: path}.Seed()
}

// OnRestartRequest sets how the hosting process restarts itself. Call it
// before serving requests.
func (r *Runtime) OnRestartRequest(fn func()) { r.restart = fn }

func (r *Runtime) settingsTools() tools.SettingsRuntime {
	if r.Settings == nil {
		return nil
	}
	return r.Settings
}

type settingsApplier struct{ r *Runtime }

func (a settingsApplier) Reload(ctx context.Context) error { return a.r.Reload(ctx) }

func (a settingsApplier) Restart() {
	if a.r.restart != nil {
		a.r.restart()
	}
}

func (a settingsApplier) RestartGateways(ctx context.Context) error {
	var errs []error
	if a.r.gateways != nil {
		errs = append(errs, a.r.gateways.Restart(ctx))
	}
	// Gateways started by hand from the CLI.
	for _, mode := range processctl.GatewayModes() {
		state, err := processctl.ReadState(mode)
		if err != nil {
			errs = append(errs, err)
			continue
		}
		if !state.Running && !state.Present {
			continue
		}
		if err := processctl.Restart(mode, 10*time.Second); err != nil {
			errs = append(errs, fmt.Errorf("restart %s: %w", mode, err))
		}
	}
	return errors.Join(errs...)
}
