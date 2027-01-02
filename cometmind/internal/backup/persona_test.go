package backup

import (
	"archive/zip"
	"io"
	"os"
	"path/filepath"
	"testing"

	"github.com/Cometline/cometline/cometmind/internal/persona"
	"github.com/Cometline/cometline/cometmind/internal/sqlite"
)

func TestBackupRestoresPersonas(t *testing.T) {
	ctx := t.Context()
	dataDir := t.TempDir()
	t.Setenv("COMETMIND_DATA_DIR", dataDir)
	conn, err := sqlite.Open(ctx, filepath.Join(dataDir, "cometmind.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	svc := persona.New(persona.NewSQLiteStore(conn))
	image := "data:image/png;base64,YQ=="
	if _, err := svc.Save(ctx, persona.SaveRequest{ID: "nova", Name: "Nova", Soul: "nova soul", AvatarDataURL: &image}); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.SaveFromAgent(ctx, "nova", persona.AgentChange{ID: "nova", Soul: "next"}); err != nil {
		t.Fatal(err)
	}
	res, err := (&Archiver{DB: conn}).Run(ctx, Config{DestinationDir: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	zr, err := zip.OpenReader(res.Path)
	if err != nil {
		t.Fatal(err)
	}
	defer zr.Close()
	restored := t.TempDir()
	for _, f := range zr.File {
		if f.Name == "cometmind.db-wal" {
			t.Fatal("archive holds a live WAL beside the snapshot")
		}
		rc, err := f.Open()
		if err != nil {
			t.Fatal(err)
		}
		raw, err := io.ReadAll(rc)
		_ = rc.Close()
		if err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(restored, f.Name), raw, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	back, err := sqlite.Open(ctx, filepath.Join(restored, "cometmind.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer back.Close()
	got := persona.New(persona.NewSQLiteStore(back))
	if soul, err := got.Prompt(ctx, "nova"); err != nil || soul != "next" {
		t.Fatalf("soul = %q, %v", soul, err)
	}
	if a, err := got.Avatar(ctx, "nova"); err != nil || a.DataURL() != image {
		t.Fatalf("avatar = %v", err)
	}
	if h, err := got.Histories(ctx); err != nil || len(h) != 1 {
		t.Fatalf("histories = %v, %v", h, err)
	}
}
