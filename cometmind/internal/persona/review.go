package persona

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"unicode/utf8"
)

// Review is one persona's pending SOUL proposal and earlier versions.
type Review struct {
	PersonaID   string           `json:"persona_id"`
	PersonaName string           `json:"persona_name"`
	Proposal    *PendingProposal `json:"proposal,omitempty"`
	History     []HistoryItem    `json:"history"`
}

// PendingProposal is a proposal as a reviewer sees it.
type PendingProposal struct {
	Reason          string `json:"reason"`
	ProposedAt      int64  `json:"proposed_at"`
	BaseHash        string `json:"base_hash"`
	CurrentContent  string `json:"current_content"`
	ProposedContent string `json:"proposed_content"`
	Stale           bool   `json:"stale"`
	Oversized       bool   `json:"oversized"`
}

// HistoryItem names an earlier SOUL version.
type HistoryItem struct {
	ID        string `json:"id"`
	CreatedAt int64  `json:"created_at"`
}

func hashText(s string) string {
	sum := sha256.Sum256([]byte(s))
	return hex.EncodeToString(sum[:])
}

func display(raw string) string { return strings.TrimSuffix(raw, "\n") }

func pending(p Proposal, live string) *PendingProposal {
	proposed := display(p.Soul)
	return &PendingProposal{
		Reason:          p.Reason,
		ProposedAt:      p.ProposedAt,
		BaseHash:        p.BaseHash,
		CurrentContent:  display(live),
		ProposedContent: proposed,
		Stale:           hashText(live) != p.BaseHash,
		Oversized:       len(proposed) > MaxProposalBytes,
	}
}

func reviewTarget(r Reader, id string) (Persona, []Profile, error) {
	profiles, err := r.Profiles()
	if err != nil {
		return Persona{}, nil, err
	}
	member, ok := buildRoster(profiles).FindMember(id)
	if !ok {
		return Persona{}, nil, notFound("Persona not found.")
	}
	return member, profiles, nil
}

// Propose stores a SOUL edit for review. It never changes the live SOUL.
func (s *Service) Propose(ctx context.Context, id, soul, reason string) (Proposal, error) {
	soul, reason = strings.TrimSpace(soul), strings.TrimSpace(reason)
	switch {
	case soul == "":
		return Proposal{}, invalid("soul_markdown is required")
	case len(soul) > MaxProposalBytes:
		return Proposal{}, ErrProposalTooLarge
	case reason == "":
		return Proposal{}, invalid("reason is required")
	case utf8.RuneCountInString(reason) > maxReasonRunes:
		return Proposal{}, invalid("reason is too long")
	}
	var p Proposal
	err := s.update(ctx, func(tx Tx) (Change, error) {
		_, profiles, err := reviewTarget(tx, id)
		if errors.Is(err, ErrNotFound) {
			return Change{}, notFound("only an installed persona can propose a SOUL update")
		}
		if err != nil {
			return Change{}, err
		}
		live, _ := liveSoul(profiles, id)
		p = Proposal{Soul: soul + "\n", Reason: reason, BaseHash: hashText(live), ProposedAt: s.now().Unix()}
		return Change{PersonaID: id}, tx.PutProposal(id, p)
	})
	return p, err
}

// Reviews lists installed personas that have a proposal or history.
func (s *Service) Reviews(ctx context.Context) ([]Review, error) {
	out := []Review{}
	err := s.store.View(ctx, func(r Reader) error {
		profiles, err := r.Profiles()
		if err != nil {
			return err
		}
		for _, m := range buildRoster(profiles).Members {
			review := Review{PersonaID: m.ID, PersonaName: m.Name, History: []HistoryItem{}}
			p, ok, err := r.Proposal(m.ID)
			if err != nil {
				return err
			}
			if ok {
				live, _ := liveSoul(profiles, m.ID)
				review.Proposal = pending(p, live)
			}
			history, err := r.History(m.ID)
			if err != nil {
				return err
			}
			for _, h := range history {
				review.History = append(review.History, HistoryItem{ID: h.ID, CreatedAt: h.CreatedAt})
			}
			if review.Proposal != nil || len(review.History) > 0 {
				out = append(out, review)
			}
		}
		return nil
	})
	return out, err
}

// replaceSoul keeps the live SOUL in history and installs soul.
func (s *Service) replaceSoul(tx Tx, member Persona, profiles []Profile, soul string) (Persona, error) {
	live, _ := liveSoul(profiles, member.ID)
	now := s.now().Unix()
	entry := HistoryEntry{ID: strconv.FormatInt(now, 10) + "-" + hashText(live)[:12], CreatedAt: now, Soul: live}
	if err := tx.PutHistory(member.ID, entry); err != nil {
		return Persona{}, fmt.Errorf("keep SOUL history: %w", err)
	}
	req := SaveRequest{ID: member.ID, Name: member.Name, Soul: soul, RequireExisting: member.CanDelete}
	// A permanent member stores its default face; others keep what they have.
	saved := findProfile(profiles, member.ID)
	if !member.CanDelete && (saved == nil || (saved.AvatarToken == "" && saved.AvatarRevision == "")) {
		req.AvatarToken = &member.AvatarToken
	}
	return s.save(tx, req)
}

// Approve makes the pending proposal the live SOUL.
func (s *Service) Approve(ctx context.Context, id string) (Persona, error) {
	var saved Persona
	err := s.update(ctx, func(tx Tx) (Change, error) {
		member, profiles, err := reviewTarget(tx, id)
		if err != nil {
			return Change{}, err
		}
		p, ok, err := tx.Proposal(id)
		if err != nil {
			return Change{}, err
		}
		if !ok {
			return Change{}, notFound("No pending SOUL proposal.")
		}
		live, _ := liveSoul(profiles, id)
		view := pending(p, live)
		if view.Stale {
			return Change{}, conflict("This proposal is stale because the live SOUL changed. Reject it and ask " + member.Name + " to propose again.")
		}
		if view.Oversized {
			return Change{}, invalid("Proposed SOUL exceeds size limit.")
		}
		if saved, err = s.replaceSoul(tx, member, profiles, view.ProposedContent); err != nil {
			return Change{}, err
		}
		return Change{PersonaID: id}, tx.DeleteProposal(id)
	})
	return saved, err
}

// Reject discards the pending proposal.
func (s *Service) Reject(ctx context.Context, id string) error {
	return s.update(ctx, func(tx Tx) (Change, error) {
		if _, _, err := reviewTarget(tx, id); err != nil {
			return Change{}, err
		}
		return Change{PersonaID: id}, tx.DeleteProposal(id)
	})
}

// Restore makes an earlier SOUL version live again.
func (s *Service) Restore(ctx context.Context, id, entryID string) (Persona, error) {
	var saved Persona
	err := s.update(ctx, func(tx Tx) (Change, error) {
		member, profiles, err := reviewTarget(tx, id)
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
		saved, err = s.replaceSoul(tx, member, profiles, entry.Soul)
		return Change{PersonaID: id}, err
	})
	return saved, err
}
