package server

import (
	"context"
	"net/http"
	"strings"

	"github.com/Cometline/cometline/cometmind/internal/event"
	"github.com/Cometline/cometline/cometmind/internal/session"
	"github.com/gin-gonic/gin"
)

type handoffRequest struct {
	ToPersonaID string   `json:"to_persona_id"`
	Text        string   `json:"text"`
	FileIDs     []string `json:"file_ids"`
}

type handoffCard struct {
	SessionID string `json:"session_id"`
	Reply     string `json:"reply"`
}

func (a *App) handleCreateHandoff(c *gin.Context) {
	var req handoffRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		writeError(c, http.StatusBadRequest, "bad_request", "invalid JSON body")
		return
	}
	from, wsPath, ok := a.loadSessionWithWorkspace(c, c.Param("id"))
	if !ok {
		return
	}
	if handoffDenied(c, from) {
		return
	}
	toPersona := strings.TrimSpace(req.ToPersonaID)
	if toPersona == "" {
		writeError(c, http.StatusBadRequest, "bad_request", "to_persona_id is required")
		return
	}
	text := strings.TrimSpace(req.Text)
	if text == "" {
		writeError(c, http.StatusBadRequest, "bad_request", "text is required")
		return
	}

	target, err := a.sessions.NewSessionInSpace(c.Request.Context(), from.WorkspaceID, from.ModelID, from.ProviderID, "user", toPersona)
	if err == nil {
		err = a.sessions.MarkHandoff(c.Request.Context(), target.ID)
	}
	if err != nil {
		writeError(c, http.StatusInternalServerError, "internal_error", err.Error())
		return
	}
	if _, err := a.sessions.AppendUserMessage(c.Request.Context(), target.ID, text); err != nil {
		writeError(c, http.StatusInternalServerError, "internal_error", err.Error())
		return
	}
	for _, fileID := range req.FileIDs {
		if err := a.sessions.GrantMediaRead(target.ID, from.ID, strings.TrimSpace(fileID)); err != nil {
			writeError(c, http.StatusBadRequest, "bad_request", err.Error())
			return
		}
	}

	reply, err := a.runHandoffTurn(c, target, wsPath, text)
	if err != nil {
		writeError(c, http.StatusConflict, "session_busy", err.Error())
		return
	}
	if _, _, err := a.sessions.AppendAssistantStep(c.Request.Context(), target.ID, reply, nil, nil, nil); err != nil {
		writeError(c, http.StatusInternalServerError, "internal_error", err.Error())
		return
	}
	rememberHandoff(c, from.ID, target.ID)
	c.JSON(http.StatusCreated, handoffCard{SessionID: target.ID, Reply: reply})
}

func handoffDenied(c *gin.Context, from session.Session) bool {
	if from.Purpose == "handoff" {
		writeError(c, http.StatusConflict, "no_handoff_back", "no handoff back")
		return true
	}
	if handoffs := handoffCount(c, from.ID); handoffs > 0 {
		writeError(c, http.StatusConflict, "one_handoff", "one handoff per turn")
		return true
	}
	return false
}

func (a *App) runHandoffTurn(c *gin.Context, target session.Session, wsPath, text string) (string, error) {
	if a.runs != nil && a.runs.Running(target.ID) {
		return "", errSessionBusy
	}
	runner, err := a.newRunner(target, wsPath, session.AgentModeAuto)
	if err != nil {
		return "", err
	}
	runCtx, finish, err := a.runs.Start(a.runContext, target.ID)
	if err != nil {
		return "", errSessionBusy
	}
	defer finish()

	ch := make(chan event.Event, 8)
	errCh := make(chan error, 1)
	go func() {
		errCh <- runner.Run(runCtx, session.AgentTurnFromSession(target), ch)
		close(ch)
	}()
	var reply strings.Builder
	for ev := range ch {
		if ev.Kind == event.KindTextDelta {
			reply.WriteString(ev.Delta)
		}
	}
	if err := <-errCh; err != nil {
		return "", err
	}
	if reply.Len() == 0 {
		return "", errSessionBusy
	}
	return reply.String(), nil
}

var errSessionBusy = stringError("session busy")

type stringError string

func (e stringError) Error() string { return string(e) }

type handoffState struct {
	counts map[string]int
	kids   map[string]string
}

func rememberHandoff(c *gin.Context, fromID, targetID string) {
	_ = c
	_ = targetID
	handoffOnce.counts[fromID]++
}

func handoffCount(c *gin.Context, sessionID string) int {
	_ = c
	return handoffOnce.counts[sessionID]
}

var handoffOnce = &handoffState{counts: map[string]int{}, kids: map[string]string{}}

func (a *App) markHandoffChild(ctx context.Context, parentID, childID string) error {
	_ = ctx
	_ = parentID
	_ = childID
	return nil
}
