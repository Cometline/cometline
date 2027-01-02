package handoff

import (
	"context"
	"slices"
	"strings"
	"sync"

	"github.com/Cometline/cometline/cometmind/internal/session"
)

const (
	maxHops = 6
	// chatMarkerPrefix marks a caller transcript row that remembers the
	// continuing handoff chat for one persona. It is not a chat message.
	// Must match the desktop skip in chat-transcript.ts.
	chatMarkerPrefix = "cometmind:handoff-chat:v1"
)

type dialogueKey struct{}

// dialogue is a chain of handoffs that grew out of one request.
type dialogue struct {
	mu       sync.Mutex
	sessions []string
	hops     int
}

func dialogueFrom(ctx context.Context) *dialogue {
	if d, ok := ctx.Value(dialogueKey{}).(*dialogue); ok {
		return d
	}
	return &dialogue{}
}

func (d *dialogue) carry(ctx context.Context) context.Context {
	return context.WithValue(ctx, dialogueKey{}, d)
}

func (d *dialogue) hop(fromID string) error {
	d.mu.Lock()
	defer d.mu.Unlock()
	d.joinLocked(fromID)
	d.hops++
	if d.hops > maxHops {
		return ErrLimit
	}
	return nil
}

func (d *dialogue) join(sessionID string) {
	d.mu.Lock()
	defer d.mu.Unlock()
	d.joinLocked(sessionID)
}

func (d *dialogue) joinLocked(sessionID string) {
	if !slices.Contains(d.sessions, sessionID) {
		d.sessions = append(d.sessions, sessionID)
	}
}

func (d *dialogue) members() []string {
	d.mu.Lock()
	defer d.mu.Unlock()
	return slices.Clone(d.sessions)
}

type chatKey struct{ callerID, personaID string }

// target picks the chat that receives the question: the one named, the one
// remembered, one already in the dialogue, or a new one.
func (s *Service) target(ctx context.Context, from session.Session, req Request, d *dialogue) (session.Session, error) {
	key := chatKey{from.ID, req.ToPersonaID}
	var target session.Session
	var err error
	switch {
	case req.NewSession:
	case req.TargetSessionID != "":
		if target, err = s.sessions.GetSession(ctx, req.TargetSessionID); err != nil {
			return session.Session{}, err
		}
		if !isChatOf(target, req.ToPersonaID) {
			return session.Session{}, session.ErrSpaceMismatch
		}
	default:
		if target = s.remembered(ctx, key); target.ID != "" {
			return target, nil
		}
		target = s.inDialogue(ctx, req.ToPersonaID, d)
	}
	if target.ID == "" {
		if target, err = s.sessions.NewSessionInSpace(ctx, from.WorkspaceID, from.ModelID, from.ProviderID, "user", req.ToPersonaID); err != nil {
			return session.Session{}, err
		}
	}
	s.remember(ctx, key, target.ID)
	return target, nil
}

func isChatOf(sess session.Session, personaID string) bool {
	return sess.IsChat() && sess.Persona() == personaID
}

// inDialogue returns the persona's most recent chat in the dialogue,
// preferring one that is running.
func (s *Service) inDialogue(ctx context.Context, personaID string, d *dialogue) session.Session {
	var found session.Session
	ids := d.members()
	for i := len(ids) - 1; i >= 0; i-- {
		sess, err := s.sessions.GetSession(ctx, ids[i])
		if err != nil || sess.Persona() != personaID {
			continue
		}
		if s.turns.Running(sess.ID) {
			return sess
		}
		if found.ID == "" {
			found = sess
		}
	}
	return found
}

func (s *Service) remember(ctx context.Context, key chatKey, sessionID string) {
	s.mu.Lock()
	s.chats[key] = sessionID
	s.mu.Unlock()
	marker := chatMarkerPrefix + "\npersona: " + key.personaID + "\nsession: " + sessionID
	_, _ = s.sessions.AppendSystemMessage(ctx, key.callerID, marker)
	_ = s.sessions.MarkHandoff(ctx, sessionID)
}

// remembered returns the chat last used for this caller and persona. The
// in-memory copy keeps that choice after the caller's transcript is cleared.
func (s *Service) remembered(ctx context.Context, key chatKey) session.Session {
	s.mu.Lock()
	sessionID := s.chats[key]
	s.mu.Unlock()
	if sessionID == "" {
		sessionID = s.storedChat(ctx, key)
	}
	if sessionID == "" {
		return session.Session{}
	}
	sess, err := s.sessions.GetSession(ctx, sessionID)
	if err != nil || !isChatOf(sess, key.personaID) {
		return session.Session{}
	}
	return sess
}

func (s *Service) storedChat(ctx context.Context, key chatKey) string {
	rows, err := s.sessions.ListMessageRows(ctx, key.callerID)
	if err != nil {
		return ""
	}
	for i := len(rows) - 1; i >= 0; i-- {
		if rows[i].Role != "system" {
			continue
		}
		if sessionID := parseChatMarker(rows[i].Content, key.personaID); sessionID != "" {
			return sessionID
		}
	}
	return ""
}

func parseChatMarker(text, personaID string) string {
	if !strings.HasPrefix(text, chatMarkerPrefix) {
		return ""
	}
	var persona, sessionID string
	for _, line := range strings.Split(text, "\n") {
		switch {
		case strings.HasPrefix(line, "persona: "):
			persona = strings.TrimSpace(strings.TrimPrefix(line, "persona: "))
		case strings.HasPrefix(line, "session: "):
			sessionID = strings.TrimSpace(strings.TrimPrefix(line, "session: "))
		}
	}
	if persona != personaID {
		return ""
	}
	return sessionID
}
