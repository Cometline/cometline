package server

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"sync"

	"github.com/Cometline/cometline/cometmind/internal/agent"
	"github.com/Cometline/cometline/cometmind/internal/config"
	"github.com/Cometline/cometline/cometmind/internal/event"
	"github.com/Cometline/cometline/cometmind/internal/runstate"
	"github.com/Cometline/cometline/cometmind/internal/session"
	"github.com/Cometline/cometline/cometmind/internal/tools/spaces"
	"github.com/gin-gonic/gin"
)

const maxHandoffHops = 6

var (
	errHandoffFile  = errors.New("file is not owned by the calling session")
	errSameSpace    = errors.New("handoff requires another space")
	errHandoffLimit = errors.New("handoff limit reached")
)

type dialogueKey struct{}

type dialogue struct {
	mu       sync.Mutex
	sessions []string
	hops     int
}

// Handoff asks another persona on this runtime.
func (a *App) Handoff(ctx context.Context, fromID string, req spaces.HandoffRequest) (spaces.Card, error) {
	return a.handoff(ctx, fromID, req)
}

func (a *App) handleCreateHandoff(c *gin.Context) {
	var req spaces.HandoffRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		writeError(c, http.StatusBadRequest, "bad_request", "invalid JSON body")
		return
	}
	if err := req.Validate(); err != nil {
		writeError(c, http.StatusBadRequest, "bad_request", err.Error())
		return
	}
	card, err := a.handoff(c.Request.Context(), c.Param("id"), req)
	switch {
	case errors.Is(err, errHandoffLimit):
		writeError(c, http.StatusConflict, "handoff_limit", err.Error())
	case errors.Is(err, runstate.ErrAlreadyRunning):
		writeError(c, http.StatusConflict, "session_busy", "session busy")
	case errors.Is(err, session.ErrSessionNotFound):
		writeError(c, http.StatusNotFound, "session_not_found", "session was not found")
	case errors.Is(err, session.ErrWorkspaceNotFound):
		writeError(c, http.StatusNotFound, "workspace_not_found", "workspace was not found")
	case errors.Is(err, errHandoffFile), errors.Is(err, errSameSpace), errors.Is(err, spaces.ErrSpaceMismatch):
		writeError(c, http.StatusBadRequest, "bad_request", err.Error())
	case err != nil:
		writeError(c, http.StatusInternalServerError, "internal_error", err.Error())
	default:
		c.JSON(http.StatusCreated, card)
	}
}

func dialogueFrom(ctx context.Context) *dialogue {
	d, _ := ctx.Value(dialogueKey{}).(*dialogue)
	return d
}

func (d *dialogue) has(id string) bool {
	for _, sessionID := range d.sessions {
		if sessionID == id {
			return true
		}
	}
	return false
}

func (a *App) handoff(ctx context.Context, fromID string, req spaces.HandoffRequest) (spaces.Card, error) {
	from, err := a.sessions.GetSession(ctx, fromID)
	if err != nil {
		return spaces.Card{}, err
	}
	if req.ToPersonaID == spaces.Persona(from) {
		return spaces.Card{}, errSameSpace
	}
	for _, id := range req.FileIDs {
		file, err := a.sessions.GetMedia(ctx, id)
		if err != nil || file.SessionID != from.ID || file.Status != "ready" {
			return spaces.Card{}, errHandoffFile
		}
	}
	d := dialogueFrom(ctx)
	if d == nil {
		d = &dialogue{sessions: []string{from.ID}}
		ctx = context.WithValue(ctx, dialogueKey{}, d)
	}
	d.mu.Lock()
	if !d.has(from.ID) {
		d.sessions = append(d.sessions, from.ID)
	}
	d.hops++
	over := d.hops > maxHandoffHops
	d.mu.Unlock()
	if over {
		return spaces.Card{}, errHandoffLimit
	}
	target, err := a.handoffTarget(ctx, from, req, d)
	if err != nil {
		return spaces.Card{}, err
	}
	if a.runs.Running(target.ID) {
		d.mu.Lock()
		onChain := d.has(target.ID)
		d.mu.Unlock()
		if !onChain {
			return spaces.Card{}, runstate.ErrAlreadyRunning
		}
		return a.reenterHandoff(ctx, from, target, req)
	}
	return a.hostHandoff(ctx, from, target, req, d)
}

func (a *App) hostHandoff(ctx context.Context, from, target session.Session, req spaces.HandoffRequest, d *dialogue) (spaces.Card, error) {
	runCtx, finish, err := a.runs.Start(ctx, target.ID)
	if err != nil {
		return spaces.Card{}, err
	}
	defer finish()
	d.mu.Lock()
	if !d.has(target.ID) {
		d.sessions = append(d.sessions, target.ID)
	}
	d.mu.Unlock()
	runCtx = context.WithValue(runCtx, dialogueKey{}, d)
	return a.runHandoffQuestion(runCtx, from, target, req, true)
}

func (a *App) reenterHandoff(ctx context.Context, from, target session.Session, req spaces.HandoffRequest) (spaces.Card, error) {
	return a.runHandoffQuestion(ctx, from, target, req, false)
}

func (a *App) runHandoffQuestion(ctx context.Context, from, target session.Session, req spaces.HandoffRequest, hosted bool) (spaces.Card, error) {
	wsPath, err := a.sessions.WorkspacePath(ctx, target.WorkspaceID)
	if err != nil {
		return spaces.Card{}, err
	}
	mode, err := session.ParseAgentMode(target.AgentMode)
	if err != nil {
		return spaces.Card{}, err
	}
	runner, err := a.newRunner(target, wsPath, mode)
	if err != nil {
		return spaces.Card{}, err
	}
	for _, id := range req.FileIDs {
		if err := a.sessions.GrantMediaRead(target.ID, from.ID, id); err != nil {
			return spaces.Card{}, errHandoffFile
		}
	}
	msg, err := a.appendHandoffQuestion(ctx, from, target.ID, req)
	if err != nil {
		return spaces.Card{}, err
	}
	reply, err := a.runHandoffTurn(ctx, runner, target, msg.ID, hosted)
	if err != nil {
		return spaces.Card{}, err
	}
	return spaces.Card{SessionID: target.ID, Reply: reply}, nil
}

func (a *App) handoffTarget(ctx context.Context, from session.Session, req spaces.HandoffRequest, d *dialogue) (session.Session, error) {
	if req.TargetSessionID == "" {
		if waiting := a.waitingSession(ctx, req.ToPersonaID, d); waiting.ID != "" {
			return waiting, nil
		}
		return a.sessions.NewSessionInSpace(ctx, from.WorkspaceID, from.ModelID, from.ProviderID, "user", req.ToPersonaID)
	}
	target, err := a.sessions.GetSession(ctx, req.TargetSessionID)
	if err != nil {
		return session.Session{}, err
	}
	if !spaces.IsChat(target) || spaces.Persona(target) != req.ToPersonaID {
		return session.Session{}, spaces.ErrSpaceMismatch
	}
	return target, nil
}

func (a *App) waitingSession(ctx context.Context, personaID string, d *dialogue) session.Session {
	d.mu.Lock()
	ids := append([]string(nil), d.sessions...)
	d.mu.Unlock()
	for i := len(ids) - 1; i >= 0; i-- {
		sess, err := a.sessions.GetSession(ctx, ids[i])
		if err != nil {
			continue
		}
		if spaces.Persona(sess) == personaID && a.runs.Running(sess.ID) {
			return sess
		}
	}
	return session.Session{}
}

func (a *App) appendHandoffQuestion(ctx context.Context, from session.Session, id string, req spaces.HandoffRequest) (session.Message, error) {
	name := config.PersonName(spaces.Persona(from))
	text := name + " asks: " + req.Text
	display := name + ": " + req.Text
	if len(req.FileIDs) > 0 {
		text += "\n\nAttached file IDs: " + strings.Join(req.FileIDs, ", ")
	}
	return a.sessions.AppendUserMessageContent(ctx, id, []session.ContentBlock{{Type: "text", Text: text}}, display, nil)
}

func (a *App) runHandoffTurn(ctx context.Context, runner Runner, target session.Session, questionID string, hosted bool) (string, error) {
	runID, _, ok := a.runs.Current(ctx, target.ID)
	if !ok {
		return "", errors.New("failed to read the active session run")
	}
	if hosted {
		a.sessionEvents.Start(target.ID, runID)
		if a.events != nil {
			a.events.Publish(event.RunStarted(target.ID))
		}
	}
	var streamed strings.Builder
	err := agent.RunHostedTurn(ctx, runner, session.AgentTurnFromSession(target), func(ev event.Event) {
		if ev.Kind == event.KindTextDelta {
			streamed.WriteString(ev.Delta)
		}
		if ev.Kind != event.KindDone {
			a.sessionEvents.Publish(target.ID, runID, ev)
		}
	})
	if err != nil {
		return "", err
	}
	// The agent persists each step. Only the final visible answer belongs on
	// the card, never earlier steps or an older answer from a continued chat.
	rows, err := a.sessions.ListMessageRows(ctx, target.ID)
	if err != nil {
		return "", err
	}
	for i := len(rows) - 1; i >= 0 && rows[i].ID != questionID; i-- {
		if rows[i].Role == "assistant" {
			if text := session.DisplayTextFromStoredContent(rows[i].Content); strings.TrimSpace(text) != "" {
				return text, nil
			}
		}
	}
	// A stream-only runner leaves persistence to the host.
	reply := streamed.String()
	if strings.TrimSpace(reply) == "" {
		return "", errors.New("handoff returned no reply")
	}
	_, _, err = a.sessions.AppendAssistantStep(ctx, target.ID, reply, nil, nil, nil)
	return reply, err
}
