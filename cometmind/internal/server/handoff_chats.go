package server

import (
	"context"
	"strings"

	"github.com/Cometline/cometline/cometmind/internal/session"
	"github.com/Cometline/cometline/cometmind/internal/tools/spaces"
)

// handoffChatMarkerPrefix marks a caller transcript row that remembers the
// continuing handoff chat for one persona. It is not a chat message.
// Must match the desktop skip in chat-transcript.ts.
const handoffChatMarkerPrefix = "cometmind:handoff-chat:v1"

func handoffChatKey(callerID, personaID string) string {
	return callerID + "\x00" + personaID
}

func handoffChatMarker(personaID, sessionID string) string {
	return handoffChatMarkerPrefix + "\npersona: " + personaID + "\nsession: " + sessionID
}

func parseHandoffChatMarker(text, personaID string) string {
	if !strings.HasPrefix(text, handoffChatMarkerPrefix) {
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
	if persona != personaID || sessionID == "" {
		return ""
	}
	return sessionID
}

func (a *App) rememberHandoffChat(ctx context.Context, callerID, personaID, sessionID string) {
	if callerID == "" || personaID == "" || sessionID == "" {
		return
	}
	a.handoffs.Lock()
	if a.handoffChats == nil {
		a.handoffChats = map[string]string{}
	}
	a.handoffChats[handoffChatKey(callerID, personaID)] = sessionID
	a.handoffs.Unlock()
	_, _ = a.sessions.AppendSystemMessage(ctx, callerID, handoffChatMarker(personaID, sessionID))
	_ = a.sessions.MarkHandoff(ctx, sessionID)
}

func (a *App) lookupHandoffChat(ctx context.Context, callerID, personaID string) session.Session {
	a.handoffs.Lock()
	sessionID := ""
	if a.handoffChats != nil {
		sessionID = a.handoffChats[handoffChatKey(callerID, personaID)]
	}
	a.handoffs.Unlock()
	if sessionID == "" {
		sessionID = a.handoffChatFromTranscript(ctx, callerID, personaID)
	}
	if sessionID == "" {
		return session.Session{}
	}
	sess, err := a.sessions.GetSession(ctx, sessionID)
	if err != nil || !spaces.IsChat(sess) || spaces.Persona(sess) != personaID {
		return session.Session{}
	}
	return sess
}

func (a *App) handoffChatFromTranscript(ctx context.Context, callerID, personaID string) string {
	rows, err := a.sessions.ListMessageRows(ctx, callerID)
	if err != nil {
		return ""
	}
	for i := len(rows) - 1; i >= 0; i-- {
		if rows[i].Role != "system" {
			continue
		}
		if id := parseHandoffChatMarker(rows[i].Content, personaID); id != "" {
			return id
		}
	}
	return ""
}
