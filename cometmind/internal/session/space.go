package session

import (
	"context"
	"errors"
	"strings"
	"unicode/utf8"
)

// ErrSpaceMismatch means a session belongs to another persona's space.
var ErrSpaceMismatch = errors.New("session does not belong to this space")

// Persona returns the persona whose space holds the session. Chats created
// before persona stamps were introduced belong to the default persona.
func (s Session) Persona() string {
	if s.PersonaID == "" {
		return defaultPersonaID
	}
	return s.PersonaID
}

// IsChat reports whether the session is a top-level chat, as opposed to a
// delegated child or an unattended autonomy or inbox run.
func (s Session) IsChat() bool {
	return s.ParentSessionID == "" && s.Origin != "autonomy" && s.Origin != "inbox"
}

// SpaceReader reads the chats of a persona space and their messages.
type SpaceReader interface {
	MessageRowsReader
	GetSession(context.Context, string) (Session, error)
	ListSessionsInSpace(context.Context, string, string) ([]Session, error)
}

// SpaceHit is one chat that matched a space search.
type SpaceHit struct {
	SessionID string `json:"session_id"`
	Title     string `json:"title"`
	Excerpt   string `json:"excerpt"`
}

// SearchSpace finds chats in a space by title or message. It uses the caller's
// persisted persona when available. The desktop can also search a selected
// persona before opening a chat.
func SearchSpace(ctx context.Context, store SpaceReader, fromID, personaID, query string) ([]SpaceHit, error) {
	if fromID != "" {
		from, err := store.GetSession(ctx, fromID)
		if err != nil {
			return nil, err
		}
		if personaID != "" && personaID != from.Persona() {
			return nil, ErrSpaceMismatch
		}
		personaID = from.Persona()
	}
	sessions, err := store.ListSessionsInSpace(ctx, "", personaID)
	if err != nil {
		return nil, err
	}
	needle := strings.ToLower(query)
	hits := make([]SpaceHit, 0)
	for _, sess := range sessions {
		if sess.ID == fromID || !sess.IsChat() || sess.Persona() != personaID {
			continue
		}
		excerpt := matchExcerpt(sess.Title, needle)
		if excerpt == "" {
			rows, err := store.ListMessageRows(ctx, sess.ID)
			if err != nil {
				return nil, err
			}
			for _, row := range rows {
				if row.Role != "user" && row.Role != "assistant" {
					continue
				}
				excerpt = matchExcerpt(DisplayTextFromStoredContent(row.Content), needle)
				if excerpt != "" {
					break
				}
			}
		}
		if excerpt != "" {
			hits = append(hits, SpaceHit{SessionID: sess.ID, Title: sess.Title, Excerpt: excerpt})
		}
	}
	return hits, nil
}

func matchExcerpt(text, needle string) string {
	lower := strings.ToLower(text)
	i := strings.Index(lower, needle)
	if i < 0 {
		return ""
	}
	const padding = 100
	start := utf8.RuneCountInString(lower[:i])
	end := start + utf8.RuneCountInString(needle)
	runes := []rune(text)
	return string(runes[max(0, start-padding):min(len(runes), end+padding)])
}
