package spaces

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func setupOrbLiveSoul(t *testing.T, soul string) string {
	t.Helper()
	dir := t.TempDir()
	t.Setenv("COMETMIND_DATA_DIR", dir)
	soulPath := filepath.Join(dir, "live-soul.md")
	if err := os.WriteFile(soulPath, []byte(soul), 0o600); err != nil {
		t.Fatal(err)
	}
	desktop, err := json.Marshal(map[string]any{
		"systemPromptPaths": map[string]string{orbPersonaID: soulPath},
	})
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "cometline-desktop.json"), desktop, 0o600); err != nil {
		t.Fatal(err)
	}
	return dir
}

func TestWriteOrbSoulProposalRejectsOversize(t *testing.T) {
	setupOrbLiveSoul(t, "x\n")
	_, err := writePersonaSoulProposal("orb", strings.Repeat("a", maxProposedSoulBytes+1), "ok")
	if !errors.Is(err, errProposalTooLarge) {
		t.Fatalf("writeOrbSoulProposal large = %v", err)
	}
}

func TestWriteOrbSoulProposalAllowsExactSizeLimit(t *testing.T) {
	dir := setupOrbLiveSoul(t, "x\n")
	body := strings.Repeat("a", maxProposedSoulBytes)
	if _, err := writePersonaSoulProposal("orb", body, "fits"); err != nil {
		t.Fatalf("writeOrbSoulProposal at limit = %v", err)
	}
	proposed, err := os.ReadFile(filepath.Join(dir, "personas", orbPersonaID, proposedSoulFilename))
	if err != nil {
		t.Fatal(err)
	}
	if len(strings.TrimRight(string(proposed), "\n")) != maxProposedSoulBytes {
		t.Fatalf("proposed len = %d want %d", len(strings.TrimRight(string(proposed), "\n")), maxProposedSoulBytes)
	}
}

func TestWriteOrbSoulProposalRejectsLongReason(t *testing.T) {
	setupOrbLiveSoul(t, "x\n")
	_, err := writePersonaSoulProposal("orb", "ok", strings.Repeat("r", maxProposalReasonRunes+1))
	if err == nil || err.Error() != "reason is too long" {
		t.Fatalf("writeOrbSoulProposal long reason = %v", err)
	}
}
