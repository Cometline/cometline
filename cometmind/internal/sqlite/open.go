package sqlite

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"

	"github.com/Cometline/cometline/cometmind/internal/db"
	_ "modernc.org/sqlite" // SQLite driver (pure Go)
)

// Open opens the global CometMind database and ensures schema v1 is applied.
func Open(ctx context.Context, dbPath string) (*sql.DB, error) {
	// _txlock=immediate makes write transactions take the write lock up front
	// instead of lazily upgrading from a read lock. Without it, two connections
	// that both start as readers and then try to write can deadlock into an
	// immediate SQLITE_BUSY that busy_timeout cannot resolve.
	dsn := fmt.Sprintf(
		"file:%s?_txlock=immediate&_pragma=foreign_keys(1)&_pragma=busy_timeout(10000)&_pragma=journal_mode(WAL)",
		filepath.ToSlash(dbPath),
	)
	conn, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, fmt.Errorf("sql open: %w", err)
	}
	// SQLite allows one writer; cap the pool so database/sql does not open competing connections.
	conn.SetMaxOpenConns(1)
	conn.SetMaxIdleConns(1)
	if err := conn.PingContext(ctx); err != nil {
		_ = conn.Close()
		return nil, fmt.Errorf("sql ping: %w", err)
	}
	if err := applyPragmas(ctx, conn); err != nil {
		_ = conn.Close()
		return nil, err
	}
	if err := db.EnsureSchema(ctx, conn); err != nil {
		_ = conn.Close()
		return nil, err
	}
	return conn, nil
}

func applyPragmas(ctx context.Context, conn *sql.DB) error {
	pragmas := []string{
		"PRAGMA foreign_keys = ON",
		"PRAGMA busy_timeout = 10000",
		"PRAGMA journal_mode = WAL",
	}
	for _, stmt := range pragmas {
		if _, err := conn.ExecContext(ctx, stmt); err != nil {
			return fmt.Errorf("%s: %w", stmt, err)
		}
	}
	return nil
}

// ErrNeedsMigration means the database is missing or has another schema
// version, so only Open can prepare it.
var ErrNeedsMigration = errors.New("database needs migration")

// OpenReadOnly opens an up-to-date database without writing to it, so
// inspection works where writes are forbidden.
func OpenReadOnly(ctx context.Context, dbPath string) (*sql.DB, error) {
	if _, err := os.Stat(dbPath); errors.Is(err, os.ErrNotExist) {
		return nil, ErrNeedsMigration
	}
	abs, err := filepath.Abs(dbPath)
	if err != nil {
		return nil, fmt.Errorf("db path: %w", err)
	}
	uri := (&url.URL{Scheme: "file", Path: filepath.ToSlash(abs)}).String()
	conn, err := openReader(ctx, uri+"?mode=ro&_pragma=busy_timeout(10000)")
	if err != nil && !errors.Is(err, ErrNeedsMigration) {
		// A WAL database whose side files cannot be created is still
		// readable as an unchanging file when no writer left a log.
		if _, statErr := os.Stat(abs + "-wal"); errors.Is(statErr, os.ErrNotExist) {
			return openReader(ctx, uri+"?mode=ro&immutable=1")
		}
	}
	return conn, err
}

func openReader(ctx context.Context, dsn string) (*sql.DB, error) {
	conn, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, fmt.Errorf("sql open: %w", err)
	}
	conn.SetMaxOpenConns(1)
	current, err := db.SchemaCurrent(ctx, conn)
	if err == nil && !current {
		err = ErrNeedsMigration
	}
	if err != nil {
		_ = conn.Close()
		return nil, err
	}
	return conn, nil
}
