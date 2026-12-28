package process

import (
	"os"
	"path/filepath"
	"testing"
)

func TestPersonaSnapshotRestoresSoulAndDesktop(t *testing.T) {
	dataDir := t.TempDir()
	t.Setenv("COMETMIND_DATA_DIR", dataDir)
	personaDir := filepath.Join(dataDir, "personas", "orb")
	if err := os.MkdirAll(personaDir, 0o700); err != nil {
		t.Fatal(err)
	}
	soulPath := filepath.Join(personaDir, "SOUL.md")
	if err := os.WriteFile(soulPath, []byte("original soul\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	desktopPath := filepath.Join(dataDir, "cometline-desktop.json")
	if err := os.WriteFile(desktopPath, []byte("{\"ok\":true}\n"), 0o600); err != nil {
		t.Fatal(err)
	}

	snap, err := snapshotPersonaFiles()
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(soulPath, []byte("pwned\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(desktopPath, []byte("{\"pwned\":true}\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := snap.restore(); err != nil {
		t.Fatal(err)
	}
	gotSoul, err := os.ReadFile(soulPath)
	if err != nil {
		t.Fatal(err)
	}
	if string(gotSoul) != "original soul\n" {
		t.Fatalf("SOUL.md = %q", gotSoul)
	}
	gotDesktop, err := os.ReadFile(desktopPath)
	if err != nil {
		t.Fatal(err)
	}
	if string(gotDesktop) != "{\"ok\":true}\n" {
		t.Fatalf("desktop = %q", gotDesktop)
	}
}
