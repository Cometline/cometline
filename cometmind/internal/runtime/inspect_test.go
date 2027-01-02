package runtime

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/Cometline/cometline/cometmind/internal/session"
	"github.com/Cometline/cometline/cometmind/internal/sqlite"
)

func TestOpenSessionsForReading(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "with space")
	t.Setenv("HOME", t.TempDir())
	t.Setenv("COMETMIND_DATA_DIR", dir)
	ctx := t.Context()

	// A missing database is created.
	_, closeDB, err := OpenSessionsForReading(ctx)
	if err != nil {
		t.Fatal(err)
	}
	closeDB()

	path := filepath.Join(dir, "cometmind.db")
	conn, err := sqlite.Open(ctx, path)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	if _, err := session.New(conn).EnsureWorkspace(ctx, dir); err != nil {
		t.Fatal(err)
	}
	svc, closeDB, err := OpenSessionsForReading(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer closeDB()
	if list, err := svc.ListWorkspaces(ctx); err != nil || len(list) != 1 {
		t.Fatalf("workspaces = %v, %v", list, err)
	}
	if _, err := svc.EnsureWorkspace(ctx, filepath.Join(dir, "other")); err == nil {
		t.Fatal("read-only database accepted a write")
	}
}

func TestDiscoverSkillsSkipsDatabase(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("HOME", dir)
	t.Setenv("COMETMIND_DATA_DIR", dir)
	reg, err := DiscoverSkills(t.TempDir())
	if err != nil || len(reg.Skills) == 0 {
		t.Fatalf("skills = %d, %v", len(reg.Skills), err)
	}
	if _, err := os.Stat(filepath.Join(dir, "cometmind.db")); !os.IsNotExist(err) {
		t.Fatalf("database touched: %v", err)
	}
}
