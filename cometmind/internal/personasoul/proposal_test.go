package personasoul

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func setupOrbSoul(t *testing.T, soul string) string {
	t.Helper()
	dir := t.TempDir()
	t.Setenv("COMETMIND_DATA_DIR", dir)
	soulPath := filepath.Join(dir, "live-soul.md")
	if err := os.WriteFile(soulPath, []byte(soul), 0o600); err != nil {
		t.Fatal(err)
	}
	desktopPath := filepath.Join(dir, "cometline-desktop.json")
	raw, err := json.Marshal(map[string]any{
		"systemPromptPaths": map[string]string{OrbPersonaID: soulPath},
	})
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(desktopPath, append(raw, '\n'), 0o600); err != nil {
		t.Fatal(err)
	}
	return soulPath
}

func TestWriteProposalAndReject(t *testing.T) {
	setupOrbSoul(t, "live orb soul\n")
	meta, err := WriteProposal("proposed soul", "tighter tone")
	if err != nil {
		t.Fatal(err)
	}
	if meta.Reason != "tighter tone" || meta.BaseHash == "" {
		t.Fatalf("meta = %#v", meta)
	}
	proposal, err := ReadProposal()
	if err != nil {
		t.Fatal(err)
	}
	if proposal.ProposedContent != "proposed soul" {
		t.Fatalf("proposed = %q", proposal.ProposedContent)
	}
	orbDir, err := OrbDir()
	if err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(orbDir, "SOUL.md")); !os.IsNotExist(err) {
		t.Fatal("live SOUL must not be created by propose")
	}
	if err := RejectProposal(); err != nil {
		t.Fatal(err)
	}
	if _, err := ReadProposal(); !errors.Is(err, ErrProposalMissing) {
		t.Fatalf("ReadProposal after reject = %v", err)
	}
}

func TestProposalSizeCap(t *testing.T) {
	setupOrbSoul(t, "x")
	_, err := WriteProposal(strings.Repeat("a", MaxProposedSoulBytes+1), "too big")
	if !errors.Is(err, ErrProposalTooLarge) {
		t.Fatalf("WriteProposal large = %v", err)
	}
}

func TestValidateProposalFreshRefusesStaleHash(t *testing.T) {
	soulPath := setupOrbSoul(t, "version one\n")
	if _, err := WriteProposal("version two", "update"); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(soulPath, []byte("version one edited\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := ValidateProposalFresh(); !errors.Is(err, ErrProposalStale) {
		t.Fatalf("ValidateProposalFresh = %v", err)
	}
}

func TestBackupLiveSoulAndListHistory(t *testing.T) {
	setupOrbSoul(t, "snapshot soul\n")
	entry, err := BackupLiveSoul()
	if err != nil {
		t.Fatal(err)
	}
	if entry.ID == "" {
		t.Fatal("missing history id")
	}
	entries, err := ListHistory()
	if err != nil || len(entries) != 1 {
		t.Fatalf("ListHistory = %#v, %v", entries, err)
	}
	content, err := ReadHistory(entry.ID)
	if err != nil {
		t.Fatal(err)
	}
	if content != "snapshot soul\n" {
		t.Fatalf("history content = %q", content)
	}
}
