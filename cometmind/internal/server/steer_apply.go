package server

import (
	"context"
	"encoding/json"
	"net/http"

	"github.com/Cometline/cometline/cometmind/internal/agent"
	"github.com/Cometline/cometline/cometmind/internal/event"
	"github.com/Cometline/cometline/cometmind/internal/session"
	"github.com/gin-gonic/gin"
)

// consumeSteer pops one queued item and persists its visible effect.
// A user item becomes a user message. An other-agent reply becomes only the
// handoff boundary marker; the reply body stays in the model nudge.
func (a *App) consumeSteer(ctx context.Context, sessionID string) (agent.SteerConsumption, error) {
	item, ok := a.popSteer(sessionID)
	if !ok {
		return agent.SteerConsumption{}, nil
	}
	applied, err := a.applyPoppedSteer(ctx, sessionID, item)
	if err != nil {
		a.pushFrontSteer(sessionID, item)
		return agent.SteerConsumption{}, nil
	}
	if applied.Applied && applied.Event.Kind != "" && a.events != nil {
		applied.Event.SessionID = sessionID
		a.events.Publish(applied.Event)
	}
	return applied, nil
}

func (a *App) applyPoppedSteer(ctx context.Context, sessionID string, item steerItem) (agent.SteerConsumption, error) {
	switch item.Source {
	case steerSourceHandoff:
		r := item.Handoff
		reply := event.HandoffReply{HandoffID: r.HandoffID, PersonaID: r.PersonaID, SessionID: r.SessionID, Status: r.Status}
		data, err := json.Marshal(reply)
		if err != nil {
			return agent.SteerConsumption{}, err
		}
		if _, err := a.sessions.AppendSystemMessage(ctx, sessionID, handoffReplyBoundary+" "+string(data)); err != nil {
			return agent.SteerConsumption{}, err
		}
		return agent.SteerConsumption{
			Applied:      true,
			Event:        event.QueuePoppedHandoff(item.ID, reply),
			HandoffNudge: agent.FormatHandoffResultsBlock(a.formatHandoffResults([]handoffResult{item.Handoff})),
		}, nil
	default:
		display := item.DisplayText
		if display == "" {
			display = item.Text
		}
		msg, err := a.sessions.AppendUserMessageContent(ctx, sessionID, item.Blocks, display, item.Contexts)
		if err != nil {
			return agent.SteerConsumption{}, err
		}
		if item.AgentMode != "" {
			if mode, err := session.ParseAgentMode(item.AgentMode); err == nil {
				_, _ = a.sessions.UpdateSessionAgentMode(ctx, sessionID, mode)
			}
		}
		if item.Text != "" {
			_ = a.sessions.SetTitleIfEmpty(ctx, sessionID, handoffTitle(item.Text))
		}
		if item.notice != nil {
			item.notice <- steerPopNotice{QuestionID: msg.ID}
		}
		return agent.SteerConsumption{
			Applied: true,
			Event:   event.QueuePoppedUser(item.ID, item.Text, display),
		}, nil
	}
}

func (a *App) handlePostQueue(c *gin.Context) {
	prepared, ok := a.preparePostMessage(c)
	if !ok {
		return
	}
	if a.runs.Compacting(prepared.sess.ID) {
		writeError(c, http.StatusConflict, "session_compacting", "session is compacting context")
		return
	}
	if !a.runs.Running(prepared.sess.ID) {
		writeError(c, http.StatusConflict, "session_idle", "session is not running")
		return
	}
	item := steerItemFromPrepared(prepared)
	queuedID, accepted := a.enqueueUserSteer(prepared.sess.ID, item)
	if !accepted {
		c.JSON(http.StatusOK, gin.H{"status": "duplicate"})
		return
	}
	a.noteSteerEnqueued(prepared.sess.ID)
	c.JSON(http.StatusAccepted, gin.H{"status": "queued", "id": queuedID})
}

func (a *App) handleDeleteQueueItem(c *gin.Context) {
	sessID := c.Param("id")
	if _, _, ok := a.loadScopedSession(c, sessID); !ok {
		return
	}
	if !a.removeSteer(sessID, c.Param("itemId")) {
		writeError(c, http.StatusNotFound, "not_found", "queued prompt not found")
		return
	}
	c.Status(http.StatusNoContent)
}

func steerItemFromPrepared(prepared preparedPostMessage) steerItem {
	text := prepared.req.Text
	display := prepared.req.DisplayText
	if display == "" {
		display = text
	}
	item := steerItem{
		Text:        text,
		DisplayText: display,
		Blocks:      prepared.blocks,
		Contexts:    prepared.contexts,
		AgentMode:   string(prepared.mode),
	}
	item.Signature = steerSignature(item)
	return item
}
