package server

import (
	"errors"
	"net/http"

	"github.com/Cometline/cometline/cometmind/internal/event"
	"github.com/Cometline/cometline/cometmind/internal/logging"
	"github.com/Cometline/cometline/cometmind/internal/turn"
	"github.com/gin-gonic/gin"
	"go.uber.org/zap"
)

type ingestSessionEventRequest struct {
	RunID    string       `json:"run_id"`
	Sequence uint64       `json:"sequence,omitempty"`
	Start    bool         `json:"start,omitempty"`
	Finish   bool         `json:"finish,omitempty"`
	Event    *event.Event `json:"event,omitempty"`
}

func (a *App) handleSessionEvents(c *gin.Context) {
	sessionID := c.Param("id")
	if _, _, ok := a.loadSessionWithWorkspace(c, sessionID); !ok {
		return
	}
	sub, err := a.turns.Watch(c.Request.Context(), sessionID)
	if errors.Is(err, turn.ErrNotRunning) {
		writeError(c, http.StatusConflict, "session_not_running", "session is not currently running")
		return
	}
	if err != nil {
		writeError(c, http.StatusConflict, "session_run_mismatch", "session run changed before subscription")
		return
	}
	defer sub.Close()
	c.Status(http.StatusOK)
	c.Header("Content-Type", "text/event-stream")
	c.Header("Cache-Control", "no-cache")
	c.Header("Connection", "keep-alive")
	flusher, ok := c.Writer.(http.Flusher)
	if !ok {
		writeError(c, http.StatusInternalServerError, "streaming_unsupported", "response writer does not support streaming")
		return
	}
	write := func(ev event.Event) bool {
		if err := writeSSE(c.Writer, ev); err != nil {
			logging.L().Info("session_events.sse_client_gone", zap.String("session", sessionID), zap.Error(err))
			return false
		}
		flusher.Flush()
		return true
	}
	for _, ev := range sub.Replay {
		if !write(ev) || ev.Kind == event.KindDone {
			return
		}
	}
	for {
		select {
		case <-c.Request.Context().Done():
			return
		case ev, ok := <-sub.Events:
			if !ok {
				return
			}
			if !write(ev) || ev.Kind == event.KindDone {
				return
			}
		}
	}
}

func (a *App) handleIngestSessionEvent(c *gin.Context) {
	sessionID := c.Param("id")
	if _, _, ok := a.loadSessionWithWorkspace(c, sessionID); !ok {
		return
	}
	var req ingestSessionEventRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		writeError(c, http.StatusBadRequest, "bad_request", "run_id and a valid event payload are required")
		return
	}
	actions := 0
	if req.Start {
		actions++
	}
	if req.Finish {
		actions++
	}
	if req.Event != nil {
		actions++
	}
	if req.RunID == "" || actions != 1 || (req.Event != nil && req.Sequence == 0) {
		writeError(c, http.StatusBadRequest, "bad_request", "run_id and a valid event payload are required")
		return
	}
	err := a.turns.ApplyRemote(c.Request.Context(), sessionID, turn.RemoteUpdate{
		RunID:    req.RunID,
		Start:    req.Start,
		Finish:   req.Finish,
		Sequence: req.Sequence,
		Event:    req.Event,
	})
	switch {
	case err == nil:
		c.Status(http.StatusNoContent)
	case errors.Is(err, turn.ErrStaleRun):
		writeError(c, http.StatusConflict, "session_run_mismatch", "gateway run is no longer current")
	case errors.Is(err, turn.ErrNoStream):
		writeError(c, http.StatusConflict, "session_run_mismatch", "session event stream is not current")
	default:
		writeError(c, http.StatusInternalServerError, "internal_error", "failed to release gateway run")
	}
}
