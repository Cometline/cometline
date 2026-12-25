package server

import (
	"errors"
	"net/http"
	"strings"

	"github.com/Cometline/cometline/cometmind/internal/session"
	"github.com/Cometline/cometline/cometmind/internal/tools/spaces"
	"github.com/gin-gonic/gin"
)

func (a *App) handleSearchSpace(c *gin.Context) {
	personaID := strings.TrimSpace(c.Query("persona_id"))
	query := strings.TrimSpace(c.Query("q"))
	if personaID == "" || query == "" {
		writeError(c, http.StatusBadRequest, "bad_request", "persona_id and q are required")
		return
	}
	fromID := strings.TrimSpace(c.Query("from_session_id"))
	hits, err := spaces.Search(c.Request.Context(), a.sessions, fromID, personaID, query)
	switch {
	case errors.Is(err, session.ErrSessionNotFound):
		writeError(c, http.StatusNotFound, "session_not_found", "session was not found")
	case errors.Is(err, spaces.ErrSpaceMismatch):
		writeError(c, http.StatusBadRequest, "bad_request", err.Error())
	case err != nil:
		writeError(c, http.StatusInternalServerError, "internal_error", err.Error())
	default:
		c.JSON(http.StatusOK, gin.H{"hits": hits})
	}
}
