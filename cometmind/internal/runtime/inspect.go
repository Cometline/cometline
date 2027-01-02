package runtime

import (
	"context"
	"errors"
	"fmt"

	"github.com/Cometline/cometline/cometmind/internal/config"
	"github.com/Cometline/cometline/cometmind/internal/paths"
	"github.com/Cometline/cometline/cometmind/internal/session"
	"github.com/Cometline/cometline/cometmind/internal/skills"
	"github.com/Cometline/cometline/cometmind/internal/sqlite"
)

// OpenSessionsForReading returns a session service over a read-only
// database and a function that closes it. Commands an agent runs cannot
// write the database. A missing or outdated database is opened normally so
// it gets created or migrated.
func OpenSessionsForReading(ctx context.Context) (*session.Service, func(), error) {
	path, err := paths.DBPath()
	if err != nil {
		return nil, nil, fmt.Errorf("db path: %w", err)
	}
	conn, err := sqlite.OpenReadOnly(ctx, path)
	if errors.Is(err, sqlite.ErrNeedsMigration) {
		conn, err = sqlite.Open(ctx, path)
	}
	if err != nil {
		return nil, nil, fmt.Errorf("open sqlite: %w", err)
	}
	return session.New(conn), func() { _ = conn.Close() }, nil
}

// DiscoverSkills lists the skills of a workspace without opening the
// database or starting background work.
func DiscoverSkills(workspacePath string) (skills.Registry, error) {
	cfg, err := config.Load()
	if err != nil {
		return skills.Registry{}, fmt.Errorf("load config: %w", err)
	}
	return skills.Discover(workspacePath, cfg.SkillSettings()), nil
}
