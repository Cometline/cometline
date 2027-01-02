package persona

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"strconv"
	"strings"
)

// SoulHistory lists the earlier SOUL versions of one persona.
type SoulHistory struct {
	PersonaID   string        `json:"persona_id"`
	PersonaName string        `json:"persona_name"`
	History     []HistoryItem `json:"history"`
}

// HistoryItem names an earlier SOUL version.
type HistoryItem struct {
	ID        string `json:"id"`
	CreatedAt int64  `json:"created_at"`
	Proposed  bool   `json:"proposed,omitempty"`
}

func hashText(s string) string {
	sum := sha256.Sum256([]byte(s))
	return hex.EncodeToString(sum[:])
}

func member(r Reader, id string) (Persona, []Profile, error) {
	profiles, err := r.Profiles()
	if err != nil {
		return Persona{}, nil, err
	}
	m, ok := buildRoster(profiles).FindMember(id)
	if !ok {
		return Persona{}, nil, notFound("Persona not found.")
	}
	return m, profiles, nil
}

// Histories lists installed personas that have SOUL history.
func (s *Service) Histories(ctx context.Context) ([]SoulHistory, error) {
	out := []SoulHistory{}
	err := s.store.View(ctx, func(r Reader) error {
		profiles, err := r.Profiles()
		if err != nil {
			return err
		}
		for _, m := range buildRoster(profiles).Members {
			history, err := r.History(m.ID)
			if err != nil {
				return err
			}
			if len(history) == 0 {
				continue
			}
			h := SoulHistory{PersonaID: m.ID, PersonaName: m.Name, History: make([]HistoryItem, 0, len(history))}
			for _, e := range history {
				h.History = append(h.History, HistoryItem{ID: e.ID, CreatedAt: e.CreatedAt, Proposed: e.Proposed})
			}
			out = append(out, h)
		}
		return nil
	})
	return out, err
}

// keepSoul stores live in history when next would replace it.
func (s *Service) keepSoul(tx Tx, id, live, next string) error {
	if strings.TrimSpace(live) == "" || strings.TrimSpace(live) == strings.TrimSpace(next) {
		return nil
	}
	now := s.now()
	entry := HistoryEntry{ID: strconv.FormatInt(now.UnixMilli(), 10) + "-" + hashText(live)[:12], CreatedAt: now.Unix(), Soul: live}
	if err := tx.PutHistory(id, entry); err != nil {
		return fmt.Errorf("keep SOUL history: %w", err)
	}
	return nil
}

// Restore makes an earlier SOUL version live again.
func (s *Service) Restore(ctx context.Context, id, entryID string) (Persona, error) {
	var saved Persona
	err := s.update(ctx, func(tx Tx) (Change, error) {
		m, profiles, err := member(tx, id)
		if err != nil {
			return Change{}, err
		}
		entryID = strings.TrimSpace(entryID)
		if entryID == "" {
			return Change{}, invalid("Invalid history entry.")
		}
		entry, ok, err := tx.HistoryEntry(id, entryID)
		if err != nil {
			return Change{}, err
		}
		if !ok {
			return Change{}, notFound("History entry not found.")
		}
		if strings.TrimSpace(entry.Soul) == "" {
			return Change{}, invalid("History entry is empty.")
		}
		live, _ := liveSoul(profiles, id)
		if err := s.keepSoul(tx, id, live, entry.Soul); err != nil {
			return Change{}, err
		}
		saved, err = s.save(tx, SaveRequest{ID: id, Name: m.Name, Soul: entry.Soul, RequireExisting: m.CanDelete})
		return Change{PersonaID: id}, err
	})
	return saved, err
}
