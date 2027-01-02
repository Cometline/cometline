package server

import (
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/Cometline/cometline/cometmind/internal/event"
	"github.com/Cometline/cometline/cometmind/internal/logging"
	"github.com/Cometline/cometline/cometmind/internal/session"
	"github.com/Cometline/cometline/cometmind/internal/turn"
	"github.com/gin-gonic/gin"
	"go.uber.org/zap"
)

const (
	maxMessageImages     = 6
	maxMessageImageBytes = 10 * 1024 * 1024
	maxMessageFilePaths  = 32
	maxMessageFileBytes  = 256 * 1024
	// Workspace/wiki image preview (FilePreview + markdown embeds). Same cap as
	// chat attachments so a file that can be sent can also be opened in the panel.
	maxWorkspaceImagePreviewBytes = maxMessageImageBytes
	maxWebContextChars            = 50000
	maxWebContextTotal            = 100000
	runtimeWikiPrefix             = "@runtime/wiki/"
)

var supportedImageMediaTypes = map[string]bool{
	"image/png":  true,
	"image/jpeg": true,
	"image/gif":  true,
	"image/webp": true,
}

type postMessageRequest struct {
	Text            string               `json:"text"`
	DisplayText     string               `json:"display_text,omitempty"`
	Images          []messageImageInput  `json:"images,omitempty"`
	FilePaths       []string             `json:"file_paths,omitempty"`
	WebContext      *webPageContextInput `json:"web_context,omitempty"`
	WebContexts     []webContextInput    `json:"web_contexts,omitempty"`
	ReasoningEffort string               `json:"reasoning_effort,omitempty"`
	AgentMode       string               `json:"agent_mode,omitempty"`
}

type webPageContextInput struct {
	Title   string `json:"title,omitempty"`
	URL     string `json:"url"`
	Content string `json:"content"`
}

type webContextInput struct {
	Kind    string `json:"kind"`
	Title   string `json:"title,omitempty"`
	Source  string `json:"source"`
	Content string `json:"content"`
}

type messageImageInput struct {
	ID        string `json:"id,omitempty"`
	MediaType string `json:"media_type"`
	Data      string `json:"data,omitempty"`
	Alt       string `json:"alt,omitempty"`
	Name      string `json:"name,omitempty"`
	Size      int    `json:"size,omitempty"`
}

type preparedPostMessage struct {
	req      postMessageRequest
	sess     session.Session
	wsPath   string
	mode     session.AgentMode
	blocks   []session.ContentBlock
	contexts []session.MessageContextRef
	started  time.Time
}

func (a *App) handlePostMessage(c *gin.Context) {
	prepared, ok := a.preparePostMessage(c)
	if !ok {
		return
	}
	a.runPostMessage(c, prepared)
}

func (a *App) preparePostMessage(c *gin.Context) (preparedPostMessage, bool) {
	req, sess, wsPath, ok := a.bindPostMessage(c)
	if !ok {
		return preparedPostMessage{}, false
	}
	mode, ok := messageAgentMode(c, req.AgentMode, sess.AgentMode)
	if !ok {
		return preparedPostMessage{}, false
	}
	blocks, contexts, err := contentBlocksFromRequest(req, wsPath)
	if err != nil {
		writeError(c, http.StatusBadRequest, "bad_request", err.Error())
		return preparedPostMessage{}, false
	}
	if len(blocks) == 0 {
		writeError(c, http.StatusBadRequest, "bad_request", "text or image is required")
		return preparedPostMessage{}, false
	}
	logging.L().Info("message.received", zap.String("session", sess.ID), zap.String("provider", sess.ProviderID), zap.String("model", sess.ModelID), zap.Int("text_bytes", len(req.Text)), zap.Int("images", len(req.Images)), zap.Int("files", len(req.FilePaths)), zap.String("agent_mode", string(mode)))
	return preparedPostMessage{req: req, sess: sess, wsPath: wsPath, mode: mode, blocks: blocks, contexts: contexts, started: time.Now()}, true
}

func (a *App) bindPostMessage(c *gin.Context) (postMessageRequest, session.Session, string, bool) {
	var req postMessageRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		writeError(c, http.StatusBadRequest, "bad_request", "invalid JSON body")
		return postMessageRequest{}, session.Session{}, "", false
	}
	req.Text = strings.TrimSpace(req.Text)
	sess, wsPath, ok := a.loadScopedSession(c, c.Param("id"))
	if !ok {
		return postMessageRequest{}, session.Session{}, "", false
	}
	return req, sess, wsPath, true
}

// messageAgentMode prefers the per-message mode. When it is omitted, the
// session's persisted preference applies. New sessions default to auto.
func messageAgentMode(c *gin.Context, requested, persisted string) (session.AgentMode, bool) {
	raw := requested
	if strings.TrimSpace(raw) == "" {
		raw = persisted
	}
	mode, err := session.ParseAgentMode(raw)
	if err != nil {
		writeError(c, http.StatusBadRequest, "bad_request", err.Error())
		return "", false
	}
	return mode, true
}

func (p preparedPostMessage) message() turn.Message {
	return turn.Message{
		Text:        p.req.Text,
		DisplayText: p.req.DisplayText,
		Blocks:      p.blocks,
		Contexts:    p.contexts,
		Mode:        p.mode,
	}
}

func (a *App) runPostMessage(c *gin.Context, prepared preparedPostMessage) {
	// The turn belongs to the server, not the SSE request. A renderer
	// disconnect must not cancel the model/tool loop; DELETE /runs/current does.
	sub, err := a.turns.Submit(a.turns.Context(), turn.Request{
		Session:         prepared.sess,
		WorkspacePath:   prepared.wsPath,
		Kind:            turn.Chat,
		Message:         prepared.message(),
		ReasoningEffort: prepared.req.ReasoningEffort,
	})
	if sub.Turn == nil {
		writeAdmission(c, sub.QueuedID, err)
		return
	}
	a.streamMessageTurn(c, prepared, sub.Turn)
}

func (a *App) handlePostQueue(c *gin.Context) {
	prepared, ok := a.preparePostMessage(c)
	if !ok {
		return
	}
	queuedID, err := a.turns.Enqueue(prepared.sess.ID, prepared.message())
	writeAdmission(c, queuedID, err)
}

func (a *App) handleDeleteQueueItem(c *gin.Context) {
	sessID := c.Param("id")
	if _, _, ok := a.loadScopedSession(c, sessID); !ok {
		return
	}
	if !a.turns.Remove(sessID, c.Param("itemId")) {
		writeError(c, http.StatusNotFound, "not_found", "queued prompt not found")
		return
	}
	c.Status(http.StatusNoContent)
}

// writeAdmission answers a message that was queued or could not start.
func writeAdmission(c *gin.Context, queuedID string, err error) {
	switch {
	case err == nil:
		c.JSON(http.StatusAccepted, gin.H{"status": "queued", "id": queuedID})
	case errors.Is(err, turn.ErrDuplicate):
		c.JSON(http.StatusOK, gin.H{"status": "duplicate"})
	case errors.Is(err, turn.ErrCompacting):
		writeError(c, http.StatusConflict, "session_compacting", "session is compacting context")
	case errors.Is(err, turn.ErrIdle):
		writeError(c, http.StatusConflict, "session_idle", "session is not running")
	case turn.StageOf(err) == turn.StageRunner:
		writeError(c, http.StatusInternalServerError, "runner_init_failed", err.Error())
	case turn.StageOf(err) == turn.StageLease:
		writeError(c, http.StatusConflict, "session_busy", "session busy")
	default:
		writeError(c, http.StatusInternalServerError, "internal_error", err.Error())
	}
}

func (a *App) streamMessageTurn(c *gin.Context, prepared preparedPostMessage, t *turn.Turn) {
	flusher, ok := beginMessageSSE(c)
	if !ok {
		t.Close()
		return
	}
	clientGone := false
	runErr := t.Run(func(ev event.Event) {
		if clientGone {
			return
		}
		if err := writeSSE(c.Writer, ev); err != nil {
			logging.L().Info("message.sse_client_gone", zap.String("session", prepared.sess.ID), zap.Error(err))
			clientGone = true
			return
		}
		flusher.Flush()
	})
	fields := []zap.Field{zap.String("session", prepared.sess.ID), zap.Int64("duration_ms", time.Since(prepared.started).Milliseconds())}
	if runErr != nil {
		logging.L().Error("message.failed", append(fields, zap.Error(runErr))...)
		return
	}
	logging.L().Info("message.completed", fields...)
}

func beginMessageSSE(c *gin.Context) (http.Flusher, bool) {
	c.Status(http.StatusOK)
	c.Header("Content-Type", "text/event-stream")
	c.Header("Cache-Control", "no-cache")
	c.Header("Connection", "keep-alive")
	flusher, ok := c.Writer.(http.Flusher)
	if !ok {
		writeError(c, http.StatusInternalServerError, "streaming_unsupported", "response writer does not support streaming")
		return nil, false
	}
	return flusher, true
}

func (a *App) handleAbortSession(c *gin.Context) {
	sessID := c.Param("id")
	sess, _, ok := a.loadSessionWithWorkspace(c, sessID)
	if !ok {
		return
	}
	if a.acpMgr != nil && sess.ParentSessionID != "" {
		_ = a.acpMgr.Cancel(sessID)
		_ = a.sessions.UpdateDelegationState(c.Request.Context(), sessID, session.DelegationCancelled, "")
	}
	if a.subagentOrch != nil && sess.ParentSessionID != "" {
		a.subagentOrch.CancelChild(sessID)
	}
	if sess.ParentSessionID == "" {
		if a.subagentOrch != nil {
			a.subagentOrch.CancelForParent(sessID)
		}
		children, err := a.sessions.ListChildSessions(c.Request.Context(), sessID)
		if err == nil && a.acpMgr != nil {
			for _, child := range children {
				switch child.DelegationStatus {
				case session.DelegationRunning, session.DelegationPending:
					_ = a.acpMgr.Cancel(child.ID)
					_ = a.sessions.UpdateDelegationState(c.Request.Context(), child.ID, session.DelegationCancelled, "")
				}
			}
		}
	}
	a.handoffs.Cancel(sessID)
	if !a.turns.Cancel(sessID) {
		if sess.ParentSessionID != "" {
			c.JSON(http.StatusAccepted, statusResponse{Status: "aborting"})
			return
		}
		writeError(c, http.StatusConflict, "session_not_running", "session is not currently running")
		return
	}
	c.JSON(http.StatusAccepted, statusResponse{Status: "aborting"})
}
