package persona

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"

	"github.com/Cometline/cometline/cometmind/internal/paths"
)

const stateStarters = "starters"

// ProfileSource describes the profile a runtime starts with.
type ProfileSource struct {
	DataDir string
	// DesktopCreated says the desktop app created cometline-desktop.json
	// during this launch, just before starting the runtime.
	DesktopCreated bool
	// UsedBefore says the runtime held content before startup cleanup.
	UsedBefore bool
}

// isNewProfile reports whether no desktop settings were stored before this
// launch, neither in their own file nor in an old combined one.
func isNewProfile(src ProfileSource) (bool, error) {
	if !src.DesktopCreated {
		_, err := os.Lstat(filepath.Join(src.DataDir, "cometline-desktop.json"))
		if err == nil {
			return false, nil
		}
		if !errors.Is(err, fs.ErrNotExist) {
			return false, err
		}
	}
	raw, err := paths.ReadFile(filepath.Join(src.DataDir, "cometline-settings.json"))
	if errors.Is(err, fs.ErrNotExist) {
		return true, nil
	}
	if err != nil {
		return false, err
	}
	var doc map[string]json.RawMessage
	if json.Unmarshal(raw, &doc) != nil {
		return true, nil
	}
	for _, k := range []string{"app", "appearance", "shortcuts"} {
		if _, ok := doc[k]; ok {
			return false, nil
		}
	}
	return true, nil
}

// UsedBefore reports whether the runtime holds content from earlier use.
func (s *Service) UsedBefore(ctx context.Context) (bool, error) {
	var used bool
	err := s.store.View(ctx, func(r Reader) (err error) {
		used, err = r.Used()
		return err
	})
	return used, err
}

// InstallStarters installs the shipped companions once, on a new profile
// without earlier content.
// The decision is recorded either way, so existing profiles keep their
// roster and later deletions stick. Call it after ImportLegacy.
func (s *Service) InstallStarters(ctx context.Context, src ProfileSource) error {
	var done int64
	if err := s.store.View(ctx, func(r Reader) (err error) {
		done, err = r.State(stateStarters)
		return err
	}); err != nil || done != 0 {
		return err
	}
	fresh, err := isNewProfile(src)
	if err != nil {
		return fmt.Errorf("inspect profile: %w", err)
	}
	return s.store.Update(ctx, func(tx Tx) error {
		done, err := tx.State(stateStarters)
		if err != nil || done != 0 {
			return err
		}
		// Any earlier write means someone already shaped this roster.
		rev, err := tx.State(stateRevision)
		if err != nil {
			return err
		}
		used, err := tx.Used()
		if err != nil {
			return err
		}
		if fresh && rev == 0 && !used && !src.UsedBefore {
			profiles, err := tx.Profiles()
			if err != nil {
				return err
			}
			for _, p := range buildRoster(profiles).Spaces {
				b, ok := findBuiltin(p.ID)
				if !ok || !p.CanInstall {
					continue
				}
				req := installRequest(b)
				if s.fallbackSoul() != "" {
					req.Soul, req.inheritSoul = "", true
				}
				if _, err := s.save(tx, req); err != nil {
					return fmt.Errorf("install persona %s: %w", b.id, err)
				}
			}
		}
		return tx.SetState(stateStarters, s.now().Unix())
	})
}
