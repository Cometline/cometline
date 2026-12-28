package personasoul

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"github.com/Cometline/cometline/cometmind/internal/paths"
)

const (
	OrbPersonaID = "orb"

	ProposedSoulFilename = "SOUL.proposed.md"
	ProposalMetaFilename = "SOUL.proposal.json"
	HistoryDirName       = "history"

	// MaxProposedSoulBytes caps agent-proposed SOUL text. Shipped SOUL_ORB.md is
	// about 3.5 KiB; 16 KiB allows a much larger prompt while bounding disk and
	// review cost.
	MaxProposedSoulBytes = 16 << 10
)

var (
	ErrProposalTooLarge = errors.New("proposed SOUL exceeds size limit")
	ErrProposalMissing  = errors.New("no pending SOUL proposal")
	ErrProposalStale    = errors.New("SOUL changed since this proposal was created")
	ErrLiveSoulMissing  = errors.New("live SOUL could not be read")
)

type ProposalMeta struct {
	Reason     string `json:"reason"`
	ProposedAt int64  `json:"proposed_at"`
	BaseHash   string `json:"base_hash"`
}

type Proposal struct {
	Meta            ProposalMeta `json:"meta"`
	ProposedContent string       `json:"proposed_content"`
}

type HistoryEntry struct {
	ID        string `json:"id"`
	CreatedAt int64  `json:"created_at"`
}

func OrbDir() (string, error) {
	data, err := paths.DataDir()
	if err != nil {
		return "", err
	}
	dir := filepath.Join(data, "personas", OrbPersonaID)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return "", err
	}
	return dir, nil
}

func HashBytes(raw []byte) string {
	sum := sha256.Sum256(raw)
	return hex.EncodeToString(sum[:])
}

func HashContent(text string) string {
	return HashBytes([]byte(text))
}

// LiveSoulPath resolves the on-disk path for Orb's active system prompt.
func LiveSoulPath() (string, error) {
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
	if prompt := strings.TrimSpace(desktop.Paths[OrbPersonaID]); prompt != "" {
		return prompt, nil
	}
	for _, row := range desktop.App.Personas.Custom {
		if strings.TrimSpace(row.ID) == OrbPersonaID && strings.TrimSpace(row.SoulPath) != "" {
			return strings.TrimSpace(row.SoulPath), nil
		}
	}
	return "", ErrLiveSoulMissing
}

func ReadLiveSoul() (content string, hash string, err error) {
	soulPath, err := LiveSoulPath()
	if err != nil {
		return "", "", err
	}
	raw, err := os.ReadFile(soulPath)
	if err != nil {
		return "", "", err
	}
	return string(raw), HashBytes(raw), nil
}

func proposalPaths(dir string) (proposed, meta string) {
	return filepath.Join(dir, ProposedSoulFilename), filepath.Join(dir, ProposalMetaFilename)
}

func WriteProposal(proposedSoul, reason string) (ProposalMeta, error) {
	trimmed := strings.TrimSpace(proposedSoul)
	if trimmed == "" {
		return ProposalMeta{}, errors.New("soul_markdown is required")
	}
	if len(trimmed) > MaxProposedSoulBytes {
		return ProposalMeta{}, ErrProposalTooLarge
	}
	reason = strings.TrimSpace(reason)
	if reason == "" {
		return ProposalMeta{}, errors.New("reason is required")
	}
	_, baseHash, err := ReadLiveSoul()
	if err != nil {
		return ProposalMeta{}, err
	}
	dir, err := OrbDir()
	if err != nil {
		return ProposalMeta{}, err
	}
	proposedPath, metaPath := proposalPaths(dir)
	meta := ProposalMeta{
		Reason:     reason,
		ProposedAt: time.Now().Unix(),
		BaseHash:   baseHash,
	}
	rawMeta, err := json.MarshalIndent(meta, "", "  ")
	if err != nil {
		return ProposalMeta{}, err
	}
	if err := os.WriteFile(proposedPath, []byte(trimmed+"\n"), 0o600); err != nil {
		return ProposalMeta{}, err
	}
	if err := os.WriteFile(metaPath, append(rawMeta, '\n'), 0o600); err != nil {
		_ = os.Remove(proposedPath)
		return ProposalMeta{}, err
	}
	return meta, nil
}

func ReadProposal() (Proposal, error) {
	dir, err := OrbDir()
	if err != nil {
		return Proposal{}, err
	}
	proposedPath, metaPath := proposalPaths(dir)
	rawMeta, err := os.ReadFile(metaPath)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return Proposal{}, ErrProposalMissing
		}
		return Proposal{}, err
	}
	var meta ProposalMeta
	if err := json.Unmarshal(rawMeta, &meta); err != nil {
		return Proposal{}, err
	}
	rawSoul, err := os.ReadFile(proposedPath)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return Proposal{}, ErrProposalMissing
		}
		return Proposal{}, err
	}
	return Proposal{
		Meta:            meta,
		ProposedContent: strings.TrimRight(string(rawSoul), "\n"),
	}, nil
}

func RejectProposal() error {
	dir, err := OrbDir()
	if err != nil {
		return err
	}
	proposedPath, metaPath := proposalPaths(dir)
	_ = os.Remove(proposedPath)
	err = os.Remove(metaPath)
	if errors.Is(err, os.ErrNotExist) {
		return ErrProposalMissing
	}
	return err
}

func ValidateProposalFresh() error {
	proposal, err := ReadProposal()
	if err != nil {
		return err
	}
	_, liveHash, err := ReadLiveSoul()
	if err != nil {
		return err
	}
	if liveHash != proposal.Meta.BaseHash {
		return ErrProposalStale
	}
	return nil
}

func BackupLiveSoul() (HistoryEntry, error) {
	soulPath, err := LiveSoulPath()
	if err != nil {
		return HistoryEntry{}, err
	}
	raw, err := os.ReadFile(soulPath)
	if err != nil {
		return HistoryEntry{}, err
	}
	dir, err := OrbDir()
	if err != nil {
		return HistoryEntry{}, err
	}
	historyDir := filepath.Join(dir, HistoryDirName)
	if err := os.MkdirAll(historyDir, 0o700); err != nil {
		return HistoryEntry{}, err
	}
	createdAt := time.Now().Unix()
	id := fmt.Sprintf("%d-%s", createdAt, HashBytes(raw)[:12])
	backupPath := filepath.Join(historyDir, id+".md")
	if err := os.WriteFile(backupPath, raw, 0o600); err != nil {
		return HistoryEntry{}, err
	}
	_ = soulPath
	return HistoryEntry{ID: id, CreatedAt: createdAt}, nil
}

func ListHistory() ([]HistoryEntry, error) {
	dir, err := OrbDir()
	if err != nil {
		return nil, err
	}
	historyDir := filepath.Join(dir, HistoryDirName)
	entries, err := os.ReadDir(historyDir)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil, nil
		}
		return nil, err
	}
	out := make([]HistoryEntry, 0, len(entries))
	for _, entry := range entries {
		if entry.IsDir() || !strings.HasSuffix(entry.Name(), ".md") {
			continue
		}
		id := strings.TrimSuffix(entry.Name(), ".md")
		info, err := entry.Info()
		if err != nil {
			continue
		}
		out = append(out, HistoryEntry{ID: id, CreatedAt: info.ModTime().Unix()})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].CreatedAt > out[j].CreatedAt })
	return out, nil
}

func ReadHistory(id string) (string, error) {
	id = strings.TrimSpace(id)
	if id == "" || strings.Contains(id, "/") || strings.Contains(id, "..") {
		return "", errors.New("invalid history id")
	}
	dir, err := OrbDir()
	if err != nil {
		return "", err
	}
	raw, err := os.ReadFile(filepath.Join(dir, HistoryDirName, id+".md"))
	if err != nil {
		return "", err
	}
	return string(raw), nil
}
