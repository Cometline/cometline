package server

import (
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
)

type spaceSearchHit struct {
	SessionID string `json:"session_id"`
	Title     string `json:"title"`
	Excerpt   string `json:"excerpt"`
}

func (a *App) handleSearchSpace(c *gin.Context) {
	personaID := strings.TrimSpace(c.Query("persona_id"))
	query := strings.TrimSpace(c.Query("q"))
	if personaID == "" || query == "" {
		writeError(c, http.StatusBadRequest, "bad_request", "persona_id and q are required")
		return
	}
	sessions, err := a.sessions.ListSessionsInSpace(c.Request.Context(), "", personaID)
	if err != nil {
		writeError(c, http.StatusInternalServerError, "internal_error", err.Error())
		return
	}
	hits := make([]spaceSearchHit, 0)
	for _, sess := range sessions {
		page, err := a.sessions.LoadTranscriptPage(c.Request.Context(), sess.ID, 0, "")
		if err != nil {
			writeError(c, http.StatusInternalServerError, "internal_error", err.Error())
			return
		}
		for _, item := range page.Items {
			if strings.Contains(item.Text, query) || strings.Contains(sess.Title, query) {
				hits = append(hits, spaceSearchHit{SessionID: sess.ID, Title: sess.Title, Excerpt: item.Text})
				break
			}
		}
	}
	c.JSON(http.StatusOK, gin.H{"hits": hits})
}
