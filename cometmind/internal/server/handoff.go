package server

import (
	"context"
	"errors"
	"net/http"

	"github.com/Cometline/cometline/cometmind/internal/handoff"
	"github.com/Cometline/cometline/cometmind/internal/session"
	"github.com/gin-gonic/gin"
)

// Handoffs asks another persona for a session and cancels what it waits on.
type Handoffs interface {
	Ask(ctx context.Context, fromID string, req handoff.Request) (handoff.Card, error)
	Cancel(fromID string)
}

func (a *App) handleCreateHandoff(c *gin.Context) {
	var req handoff.Request
	if err := c.ShouldBindJSON(&req); err != nil {
		writeError(c, http.StatusBadRequest, "bad_request", "invalid JSON body")
		return
	}
	card, err := a.handoffs.Ask(c.Request.Context(), c.Param("id"), req)
	switch {
	case err == nil:
		c.JSON(http.StatusCreated, card)
	case errors.Is(err, handoff.ErrLimit):
		writeError(c, http.StatusConflict, "handoff_limit", err.Error())
	case errors.Is(err, session.ErrSessionNotFound):
		writeError(c, http.StatusNotFound, "session_not_found", "session was not found")
	case errors.Is(err, session.ErrWorkspaceNotFound):
		writeError(c, http.StatusNotFound, "workspace_not_found", "workspace was not found")
	case handoff.IsInvalid(err):
		writeError(c, http.StatusBadRequest, "bad_request", err.Error())
	default:
		writeError(c, http.StatusInternalServerError, "internal_error", err.Error())
	}
}
