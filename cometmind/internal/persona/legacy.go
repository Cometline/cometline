package persona

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"syscall"

	"github.com/Cometline/cometline/cometmind/internal/paths"

	"github.com/Cometline/cometline/cometmind/internal/logging"
	"go.uber.org/zap"
)

const stateLegacyImport = "legacy_import"

// LegacySource locates persona data written by desktop releases that owned it.
type LegacySource struct {
	// DataDir holds cometline-desktop.json, cometline-settings.json, and personas/.
	DataDir string
	// Home expands "~/" in recorded paths.
	Home string
}

type legacyGlowColors struct {
	GlowColor string `json:"glowColor"`
	RingColor string `json:"ringColor"`
}

type legacyGlow struct {
	PresetID string `json:"presetId"`
	legacyGlowColors
	CustomPreset *legacyGlowColors `json:"customPreset"`
}

func (g legacyGlow) glow() Glow {
	out := Glow{PresetID: g.PresetID, GlowColor: g.GlowColor, RingColor: g.RingColor}
	if g.CustomPreset != nil {
		c := GlowColors(*g.CustomPreset)
		out.CustomPreset = &c
	}
	return out
}

type legacyModel struct {
	ProviderID string `json:"providerId"`
	ModelID    string `json:"modelId"`
}

type legacyDiscord struct {
	Enabled         bool     `json:"enabled"`
	BotToken        string   `json:"botToken"`
	BotTokenEnv     string   `json:"botTokenEnv"`
	ProviderID      string   `json:"providerId"`
	ModelID         string   `json:"modelId"`
	AllowedUsers    []string `json:"allowedUsers"`
	AllowedChannels []string `json:"allowedChannels"`
	RequireMention  bool     `json:"requireMention"`
	WorkspacePath   string   `json:"workspacePath"`
}

type legacyPreferences struct {
	DefaultModel  *legacyModel   `json:"defaultModel"`
	HeroComposer  *legacyGlow    `json:"heroComposer"`
	Discord       *legacyDiscord `json:"discord"`
	LegacyModelID string         `json:"legacyModelId"`
	ModelImported bool           `json:"modelImported"`
}

func (l legacyPreferences) preferences() Preferences {
	out := Preferences{LegacyModelID: l.LegacyModelID, ModelImported: l.ModelImported}
	if l.DefaultModel != nil {
		m := Model(*l.DefaultModel)
		out.DefaultModel = &m
	}
	if l.HeroComposer != nil {
		g := l.HeroComposer.glow()
		out.Glow = &g
	}
	if l.Discord != nil {
		d := Discord(*l.Discord).normalized()
		out.Discord = &d
	}
	return out
}

type legacyProfile struct {
	ID          string  `json:"id"`
	Name        string  `json:"name"`
	Job         string  `json:"job"`
	AvatarPath  string  `json:"avatarPath"`
	AvatarToken string  `json:"avatarToken"`
	SoulPath    string  `json:"soulPath"`
	CreatedAt   float64 `json:"createdAt"`
}

type legacyApp struct {
	PersonaID string `json:"personaId"`
	Personas  struct {
		Custom      []legacyProfile              `json:"custom"`
		Preferences map[string]legacyPreferences `json:"preferences"`
	} `json:"personas"`
}

type legacyAppearance struct {
	HeroComposer          *legacyGlow           `json:"heroComposer"`
	HeroComposerByPersona map[string]legacyGlow `json:"heroComposerByPersona"`
}

type legacyDoc struct {
	App        json.RawMessage   `json:"app"`
	Appearance json.RawMessage   `json:"appearance"`
	Paths      map[string]string `json:"systemPromptPaths"`
}

func readLegacyDoc(path string) (legacyDoc, error) {
	var doc legacyDoc
	raw, err := paths.ReadFile(path)
	if errors.Is(err, fs.ErrNotExist) {
		return doc, nil
	}
	if err != nil {
		return doc, fmt.Errorf("read %s: %w", path, err)
	}
	if len(strings.TrimSpace(string(raw))) == 0 {
		return doc, nil
	}
	if err := json.Unmarshal(raw, &doc); err != nil {
		return doc, fmt.Errorf("parse %s: %w", path, err)
	}
	return doc, nil
}

func decodeLegacy(primary, fallback json.RawMessage, dst any) error {
	raw := primary
	if len(raw) == 0 {
		raw = fallback
	}
	if len(raw) == 0 {
		return nil
	}
	return json.Unmarshal(raw, dst)
}

// readLegacyFile returns ok=false for a file that is absent or not a file.
// Other failures abort the import so it runs again later.
func readLegacyFile(path string) (data []byte, ok bool, err error) {
	if path == "" {
		return nil, false, nil
	}
	info, err := os.Stat(path)
	if errors.Is(err, fs.ErrNotExist) || errors.Is(err, syscall.ENOTDIR) {
		return nil, false, nil
	}
	if err != nil {
		return nil, false, err
	}
	if !info.Mode().IsRegular() || paths.IsSecretPath(path) {
		return nil, false, nil
	}
	data, err = paths.ReadFile(path)
	if err != nil {
		return nil, false, err
	}
	return data, true, nil
}

func (src LegacySource) expand(path string) string {
	path = strings.TrimSpace(path)
	if path == "~" {
		return src.Home
	}
	if rest, ok := strings.CutPrefix(path, "~/"); ok {
		return filepath.Join(src.Home, rest)
	}
	return path
}

func (src LegacySource) dir(id string) string {
	return filepath.Join(src.DataDir, "personas", id)
}

// firstFile reads the recorded path, then the same file under this data
// directory, which covers a data directory restored somewhere else.
func firstFile(candidates ...string) ([]byte, string, error) {
	for _, path := range candidates {
		data, ok, err := readLegacyFile(path)
		if err != nil {
			return nil, "", fmt.Errorf("read %s: %w", path, err)
		}
		if ok {
			return data, path, nil
		}
	}
	return nil, "", nil
}

var legacyImageTypes = map[string]string{".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp"}

type legacyImport struct {
	profiles    []Profile
	avatars     map[string]Avatar
	preferences map[string]Preferences
	history     map[string][]HistoryEntry
}

// ImportLegacy copies persona data from the desktop files once. The copy and
// its completion mark commit together, and the source files stay untouched.
// Records already in the store win over imported ones.
func (s *Service) ImportLegacy(ctx context.Context, src LegacySource) error {
	var done int64
	if err := s.store.View(ctx, func(r Reader) (err error) {
		done, err = r.State(stateLegacyImport)
		return err
	}); err != nil {
		return err
	}
	if done != 0 {
		return nil
	}
	data, err := s.readLegacy(src)
	if err != nil {
		return fmt.Errorf("import personas: %w", err)
	}
	err = s.store.Update(ctx, func(tx Tx) error {
		done, err := tx.State(stateLegacyImport)
		if err != nil || done != 0 {
			return err
		}
		if err := data.write(tx); err != nil {
			return err
		}
		return tx.SetState(stateLegacyImport, s.now().Unix())
	})
	if err != nil {
		return fmt.Errorf("import personas: %w", err)
	}
	return nil
}

func (s *Service) readLegacy(src LegacySource) (legacyImport, error) {
	out := legacyImport{avatars: map[string]Avatar{}, preferences: map[string]Preferences{}, history: map[string][]HistoryEntry{}}
	desktop, err := readLegacyDoc(filepath.Join(src.DataDir, "cometline-desktop.json"))
	if err != nil {
		return out, err
	}
	combined, err := readLegacyDoc(filepath.Join(src.DataDir, "cometline-settings.json"))
	if err != nil {
		return out, err
	}
	var app legacyApp
	var appearance legacyAppearance
	if err := decodeLegacy(desktop.App, combined.App, &app); err != nil {
		return out, fmt.Errorf("parse stored personas: %w", err)
	}
	if err := decodeLegacy(desktop.Appearance, combined.Appearance, &appearance); err != nil {
		return out, fmt.Errorf("parse stored appearance: %w", err)
	}

	for _, row := range app.Personas.Custom {
		id, name := strings.TrimSpace(row.ID), strings.TrimSpace(row.Name)
		if id == "" || name == "" || findProfile(out.profiles, id) != nil {
			continue
		}
		if id != filepath.Base(id) || id == "." || id == ".." {
			logging.L().Warn("persona.import_skipped_id", zap.String("id", id))
			continue
		}
		soul, from, err := firstFile(src.expand(row.SoulPath), src.expand(desktop.Paths[id]), filepath.Join(src.dir(id), "SOUL.md"))
		if err != nil {
			return out, err
		}
		if from == "" {
			logging.L().Warn("persona.import_missing_soul", zap.String("id", id))
			if b, ok := findBuiltin(id); ok {
				soul = []byte(b.soul())
			}
		}
		created := int64(row.CreatedAt)
		if created == 0 {
			created = s.now().UnixMilli()
		}
		profile := Profile{ID: id, Name: name, Job: row.Job, AvatarToken: sanitizeAvatarToken(row.AvatarToken), Soul: string(soul), CreatedAt: created}
		if path := src.expand(row.AvatarPath); path != "" {
			mediaType := legacyImageTypes[strings.ToLower(filepath.Ext(path))]
			image, _, err := firstFile(path, filepath.Join(src.dir(id), filepath.Base(path)))
			if err != nil {
				return out, err
			}
			if mediaType != "" && len(image) > 0 && len(image) <= MaxAvatarBytes {
				out.avatars[id] = newAvatar(mediaType, image)
			} else {
				logging.L().Warn("persona.import_missing_avatar", zap.String("id", id))
			}
		}
		out.profiles = append(out.profiles, profile)
	}

	for id, prefs := range app.Personas.Preferences {
		if id != "" {
			out.preferences[id] = prefs.preferences()
		}
	}
	if app.Personas.Preferences == nil || appearance.HeroComposerByPersona != nil {
		glows := map[string]legacyGlow{}
		for id, g := range appearance.HeroComposerByPersona {
			glows[id] = g
		}
		active := strings.TrimSpace(app.PersonaID)
		if _, ok := buildRoster(out.profiles).FindSpace(active); !ok {
			active = DefaultID
		}
		if _, ok := glows[active]; !ok && appearance.HeroComposer != nil {
			glows[active] = *appearance.HeroComposer
		}
		for id, g := range glows {
			prefs := out.preferences[id]
			if id == "" || prefs.Glow != nil {
				continue
			}
			glow := normalizeGlow(g.glow())
			prefs.Glow = &glow
			out.preferences[id] = prefs
		}
	}

	entries, err := os.ReadDir(filepath.Join(src.DataDir, "personas"))
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return out, err
	}
	for _, entry := range entries {
		if !entry.IsDir() || strings.HasPrefix(entry.Name(), ".") {
			continue
		}
		if err := out.readReview(src, entry.Name()); err != nil {
			return out, err
		}
	}
	return out, nil
}

func (l *legacyImport) readReview(src LegacySource, id string) error {
	dir := src.dir(id)
	historyDir := filepath.Join(dir, "history")
	entries, err := os.ReadDir(historyDir)
	if errors.Is(err, fs.ErrNotExist) || errors.Is(err, syscall.ENOTDIR) {
		return l.readProposal(dir, id)
	}
	if err != nil {
		return err
	}
	for _, entry := range entries {
		entryID, isMarkdown := strings.CutSuffix(entry.Name(), ".md")
		if !isMarkdown || !entry.Type().IsRegular() {
			continue
		}
		info, err := entry.Info()
		if err != nil {
			return err
		}
		soul, err := paths.ReadFileNoFollow(filepath.Join(historyDir, entry.Name()))
		if err != nil {
			return err
		}
		l.history[id] = append(l.history[id], HistoryEntry{ID: entryID, CreatedAt: info.ModTime().Unix(), Soul: string(soul)})
	}
	return l.readProposal(dir, id)
}

// readProposal keeps a pending proposal in history, where the user can
// still apply it.
func (l *legacyImport) readProposal(dir, id string) error {
	meta, ok, err := readLegacyFile(filepath.Join(dir, "SOUL.proposal.json"))
	if err != nil || !ok {
		return err
	}
	var m struct {
		ProposedAt int64  `json:"proposed_at"`
		BaseHash   string `json:"base_hash"`
	}
	if json.Unmarshal(meta, &m) != nil || m.BaseHash == "" {
		return nil
	}
	soul, ok, err := readLegacyFile(filepath.Join(dir, "SOUL.proposed.md"))
	if err != nil || !ok {
		return err
	}
	l.history[id] = append(l.history[id], HistoryEntry{ID: "proposal-" + strconv.FormatInt(m.ProposedAt, 10), CreatedAt: m.ProposedAt, Soul: string(soul), Proposed: true})
	return nil
}

func sortedKeys[T any](m map[string]T) []string {
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	slices.Sort(keys)
	return keys
}

func (l legacyImport) write(tx Tx) error {
	existing, err := tx.Profiles()
	if err != nil {
		return err
	}
	for _, p := range l.profiles {
		if findProfile(existing, p.ID) != nil {
			continue
		}
		if err := tx.PutProfile(p); err != nil {
			return err
		}
		if a, ok := l.avatars[p.ID]; ok {
			if err := tx.PutAvatar(p.ID, a); err != nil {
				return err
			}
		}
	}
	prefs, err := tx.Preferences()
	if err != nil {
		return err
	}
	for _, id := range sortedKeys(l.preferences) {
		if _, ok := prefs[id]; ok {
			continue
		}
		if err := tx.PutPreferences(id, l.preferences[id]); err != nil {
			return err
		}
	}
	for _, id := range sortedKeys(l.history) {
		for _, h := range l.history[id] {
			if err := tx.PutHistory(id, h); err != nil {
				return err
			}
		}
	}
	return nil
}
