package spaces

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/Cometline/cometline/cometmind/internal/paths"
)

const (
	orbPersonaID           = "orb"
	proposedSoulFilename   = "SOUL.proposed.md"
	proposalMetaFilename   = "SOUL.proposal.json"
	maxProposedSoulBytes   = 16 << 10
	maxProposalReasonRunes = 500
)

var errProposalTooLarge = errors.New("proposed SOUL exceeds size limit")

type proposalMeta struct {
	Reason     string `json:"reason"`
	ProposedAt int64  `json:"proposed_at"`
	BaseHash   string `json:"base_hash"`
}

func hashBytes(raw []byte) string {
	sum := sha256.Sum256(raw)
	return hex.EncodeToString(sum[:])
}

func personaProposalDir(personaID string) (string, error) {
	data, err := paths.DataDir()
	if err != nil {
		return "", err
	}
	id := strings.TrimSpace(personaID)
	if id == "" {
		return "", errors.New("persona is required")
	}
	dir := filepath.Join(data, "personas", id)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return "", err
	}
	return dir, nil
}

func liveSoulPathFor(personaID string) (string, error) {
	if override := strings.TrimSpace(os.Getenv("COMETMIND_SYSTEM_PROMPT_PATH")); override != "" {
		return override, nil
	}
	path, err := paths.DesktopSettingsPath()
	if err != nil {
		return "", err
	}
	raw, err := os.ReadFile(path)
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		return "", err
	}
	var desktop struct {
		Paths map[string]string `json:"systemPromptPaths"`
		App   struct {
			Personas struct {
				Custom []struct {
					ID       string `json:"id"`
					SoulPath string `json:"soulPath"`
				} `json:"custom"`
			} `json:"personas"`
		} `json:"app"`
	}
	if len(raw) > 0 {
		_ = json.Unmarshal(raw, &desktop)
	}
	if prompt := strings.TrimSpace(desktop.Paths[personaID]); prompt != "" {
		return prompt, nil
	}
	for _, row := range desktop.App.Personas.Custom {
		if strings.TrimSpace(row.ID) == personaID && strings.TrimSpace(row.SoulPath) != "" {
			return strings.TrimSpace(row.SoulPath), nil
		}
	}
	return "", errors.New("live SOUL could not be read")
}

func liveSoulHashFor(personaID string) (string, error) {
	soulPath, err := liveSoulPathFor(personaID)
	if err != nil {
		return "", err
	}
	raw, err := os.ReadFile(soulPath)
	if err != nil {
		return "", err
	}
	return hashBytes(raw), nil
}

// writeOrbSoulProposal stores a pending SOUL edit for Settings review.
func writePersonaSoulProposal(personaID, proposedSoul, reason string) (proposalMeta, error) {
	trimmed := strings.TrimSpace(proposedSoul)
	if trimmed == "" {
		return proposalMeta{}, errors.New("soul_markdown is required")
	}
	if len(trimmed) > maxProposedSoulBytes {
		return proposalMeta{}, errProposalTooLarge
	}
	reason = strings.TrimSpace(reason)
	if reason == "" {
		return proposalMeta{}, errors.New("reason is required")
	}
	if utf8.RuneCountInString(reason) > maxProposalReasonRunes {
		return proposalMeta{}, errors.New("reason is too long")
	}
	baseHash, err := liveSoulHashFor(personaID)
	if err != nil {
		return proposalMeta{}, err
	}
	dir, err := personaProposalDir(personaID)
	if err != nil {
		return proposalMeta{}, err
	}
	proposedPath := filepath.Join(dir, proposedSoulFilename)
	metaPath := filepath.Join(dir, proposalMetaFilename)
	meta := proposalMeta{
		Reason:     reason,
		ProposedAt: time.Now().Unix(),
		BaseHash:   baseHash,
	}
	rawMeta, err := json.MarshalIndent(meta, "", "  ")
	if err != nil {
		return proposalMeta{}, err
	}
	if err := os.WriteFile(proposedPath, []byte(trimmed+"\n"), 0o600); err != nil {
		return proposalMeta{}, err
	}
	if err := os.WriteFile(metaPath, append(rawMeta, '\n'), 0o600); err != nil {
		_ = os.Remove(proposedPath)
		return proposalMeta{}, err
	}
	return meta, nil
}
