package server

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/Cometline/cometline/cometmind/internal/agent"
	"github.com/Cometline/cometline/cometmind/internal/config"
	"github.com/Cometline/cometline/cometmind/internal/event"
	"github.com/Cometline/cometline/cometmind/internal/logging"
	"github.com/Cometline/cometline/cometmind/internal/session"
	"github.com/Cometline/cometline/cometmind/internal/tools/spaces"
	"github.com/gin-gonic/gin"
	"go.uber.org/zap"
)

const (
	maxHandoffHops   = 6
	handoffPending   = "pending"
	handoffCompleted = "completed"
	handoffFailed    = "failed"
	handoffCancelled = "cancelled"
	// handoffReplyBoundary is a transcript-only split. The desktop starts a
	// reply bubble here. It is not model history and not a user message.
	// Must match cometline handoffReplyBoundary.
	handoffReplyBoundary = "cometmind:handoff-reply:v1"
)

var (
	errHandoffFile  = errors.New("file is not owned by the calling session")
	errSameSpace    = errors.New("handoff requires another space")
	errHandoffLimit = errors.New("handoff limit reached")
	errUnknownSpace = errors.New("persona is not installed")
)

type dialogueKey struct{}

type dialogue struct {
	mu       sync.Mutex
	sessions []string
	hops     int
	caller   context.Context
}

type handoffResult struct {
	SessionID string `json:"session_id"`
	Status    string `json:"status"`
	Reply     string `json:"reply,omitempty"`
	Error     string `json:"error,omitempty"`
}

type pendingHandoff struct {
	callerID   string
	targetID   string
	dialogue   *dialogue
	questionID string
	done       chan struct{}
	cancel     context.CancelFunc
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
	case errors.Is(err, session.ErrSessionNotFound):
		writeError(c, http.StatusNotFound, "session_not_found", "session was not found")
	case errors.Is(err, session.ErrWorkspaceNotFound):
		writeError(c, http.StatusNotFound, "workspace_not_found", "workspace was not found")
	case errors.Is(err, errHandoffFile), errors.Is(err, errSameSpace), errors.Is(err, errUnknownSpace), errors.Is(err, spaces.ErrSpaceMismatch):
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
	if !installedPersona(req.ToPersonaID) {
		return spaces.Card{}, errUnknownSpace
	}
	for _, id := range req.FileIDs {
		file, err := a.sessions.GetMedia(ctx, id)
		if err != nil || file.SessionID != from.ID || file.Status != "ready" {
			return spaces.Card{}, errHandoffFile
		}
	}
	d := dialogueFrom(ctx)
	if d == nil {
		d = &dialogue{sessions: []string{from.ID}, caller: ctx}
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
	d.mu.Lock()
	if !d.has(target.ID) {
		d.sessions = append(d.sessions, target.ID)
	}
	d.mu.Unlock()
	return a.acceptHandoff(ctx, from, target, req, d)
}

func (a *App) acceptHandoff(ctx context.Context, from, target session.Session, req spaces.HandoffRequest, d *dialogue) (spaces.Card, error) {
	if err := ctx.Err(); err != nil {
		return spaces.Card{}, err
	}
	for _, id := range req.FileIDs {
		if err := a.sessions.GrantMediaRead(target.ID, from.ID, id); err != nil {
			return spaces.Card{}, errHandoffFile
		}
	}
	msg, err := a.appendHandoffQuestion(context.WithoutCancel(ctx), from, target.ID, req)
	if err != nil {
		return spaces.Card{}, err
	}
	item := a.trackHandoff(from.ID, target.ID, d, msg.ID)
	go a.deliverHandoff(from, target, d, item)
	return spaces.Card{SessionID: target.ID, Status: handoffPending}, nil
}

func (a *App) trackHandoff(callerID, targetID string, d *dialogue, questionID string) *pendingHandoff {
	item := &pendingHandoff{
		callerID:   callerID,
		targetID:   targetID,
		dialogue:   d,
		questionID: questionID,
		done:       make(chan struct{}),
	}
	a.handoffs.Lock()
	defer a.handoffs.Unlock()
	if a.handoffRuns == nil {
		a.handoffRuns = map[string][]*pendingHandoff{}
	}
	a.handoffRuns[callerID] = append(a.handoffRuns[callerID], item)
	return item
}

func (a *App) deliverHandoff(from, target session.Session, d *dialogue, item *pendingHandoff) {
	result := handoffResult{SessionID: target.ID, Status: handoffFailed, Error: "the run did not finish"}
	defer func() {
		a.finishHandoff(from.ID, item, result)
		close(item.done)
	}()

	parent := a.runContext
	if parent == nil {
		parent = context.Background()
	}
	caller := context.Background()
	if d.caller != nil && dialogueFrom(d.caller) != nil {
		caller = d.caller
	}
	runParent, stop := context.WithCancel(parent)
	defer stop()
	a.setHandoffCancel(item, stop)
	if caller != context.Background() {
		go func() {
			select {
			case <-caller.Done():
				stop()
			case <-item.done:
			}
		}()
	}
	for {
		if caller.Err() != nil || runParent.Err() != nil {
			result.Status = handoffCancelled
			result.Error = "handoff cancelled"
			return
		}
		if a.runs.Running(target.ID) {
			if !a.waitUntilIdle(runParent, caller, target.ID) {
				result.Status = handoffCancelled
				result.Error = "handoff cancelled"
				return
			}
		}
		runCtx, finish, err := a.runs.Start(runParent, target.ID)
		if err != nil {
			if a.runs.Running(target.ID) {
				continue
			}
			if caller.Err() != nil || runParent.Err() != nil {
				result.Status = handoffCancelled
				result.Error = "handoff cancelled"
				return
			}
			result.Error = err.Error()
			return
		}
		runCtx = context.WithValue(runCtx, dialogueKey{}, d)
		reply, runErr := a.runAcceptedHandoff(runCtx, target, item.questionID, finish)
		if caller.Err() != nil || runParent.Err() != nil {
			result.Status = handoffCancelled
			result.Error = "handoff cancelled"
			return
		}
		if runErr != nil {
			result.Error = runErr.Error()
			return
		}
		result = handoffResult{SessionID: target.ID, Status: handoffCompleted, Reply: reply}
		return
	}
}

func (a *App) setHandoffCancel(item *pendingHandoff, cancel context.CancelFunc) {
	a.handoffs.Lock()
	item.cancel = cancel
	a.handoffs.Unlock()
}

func (a *App) cancelHandoffs(callerID string) {
	a.handoffs.Lock()
	runs := append([]*pendingHandoff(nil), a.handoffRuns[callerID]...)
	a.handoffs.Unlock()
	for _, item := range runs {
		if item.cancel != nil {
			item.cancel()
		}
	}
}

func (a *App) waitUntilIdle(parent, caller context.Context, targetID string) bool {
	ticker := time.NewTicker(5 * time.Millisecond)
	defer ticker.Stop()
	for a.runs.Running(targetID) {
		select {
		case <-parent.Done():
			return false
		case <-caller.Done():
			return false
		case <-ticker.C:
		}
	}
	return parent.Err() == nil && caller.Err() == nil
}

func (a *App) runAcceptedHandoff(ctx context.Context, target session.Session, questionID string, finish func()) (string, error) {
	defer finish()
	wsPath, err := a.sessions.WorkspacePath(ctx, target.WorkspaceID)
	if err != nil {
		return "", err
	}
	mode, err := session.ParseAgentMode(target.AgentMode)
	if err != nil {
		return "", err
	}
	runner, err := a.newRunner(target, wsPath, mode)
	if err != nil {
		return "", err
	}
	return a.runHandoffTurn(ctx, runner, target, questionID, true)
}

func installedPersona(id string) bool {
	for _, person := range config.People() {
		if person.ID == id {
			return true
		}
	}
	return false
}

func (a *App) handoffTarget(ctx context.Context, from session.Session, req spaces.HandoffRequest, d *dialogue) (session.Session, error) {
	if req.TargetSessionID == "" {
		if waiting := a.waitingSession(ctx, req.ToPersonaID, d); waiting.ID != "" {
			return waiting, nil
		}
		if prior := a.dialogueSession(ctx, req.ToPersonaID, d); prior.ID != "" {
			return prior, nil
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

func (a *App) dialogueSession(ctx context.Context, personaID string, d *dialogue) session.Session {
	d.mu.Lock()
	ids := append([]string(nil), d.sessions...)
	d.mu.Unlock()
	for i := len(ids) - 1; i >= 0; i-- {
		sess, err := a.sessions.GetSession(ctx, ids[i])
		if err != nil {
			continue
		}
		if spaces.Persona(sess) == personaID {
			return sess
		}
	}
	return session.Session{}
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
	msg, err := a.sessions.AppendUserMessageContent(ctx, id, []session.ContentBlock{{Type: "text", Text: text}}, display, nil)
	if err != nil {
		return session.Message{}, err
	}
	if err := a.sessions.SetTitleIfEmpty(ctx, id, handoffTitle(req.Text)); err != nil {
		return session.Message{}, err
	}
	return msg, nil
}

func handoffTitle(text string) string {
	title := strings.TrimSpace(text)
	if len(title) > 80 {
		title = title[:80] + "…"
	}
	if title == "" {
		return "Handoff"
	}
	return title
}

func (a *App) runHandoffTurn(ctx context.Context, runner Runner, target session.Session, questionID string, hosted bool) (string, error) {
	runID, _, ok := a.runs.Current(ctx, target.ID)
	if !ok {
		return "", errors.New("failed to read the active session run")
	}
	if questionID == "" {
		questionID = a.latestUserMessageID(ctx, target.ID)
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
		a.publishSpacePhase(target.ID, ev)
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

func (a *App) latestUserMessageID(ctx context.Context, sessionID string) string {
	rows, err := a.sessions.ListMessageRows(ctx, sessionID)
	if err != nil {
		return ""
	}
	for i := len(rows) - 1; i >= 0; i-- {
		if rows[i].Role == "user" {
			return rows[i].ID
		}
	}
	return ""
}

func (a *App) finishHandoff(callerID string, done *pendingHandoff, result handoffResult) {
	a.handoffs.Lock()
	runs := a.handoffRuns[callerID]
	kept := runs[:0]
	for _, item := range runs {
		if item == done {
			continue
		}
		kept = append(kept, item)
	}
	if len(kept) == 0 {
		delete(a.handoffRuns, callerID)
	} else {
		a.handoffRuns[callerID] = kept
	}
	if a.handoffInbox == nil {
		a.handoffInbox = map[string][]handoffResult{}
	}
	a.handoffInbox[callerID] = append(a.handoffInbox[callerID], result)
	a.handoffs.Unlock()
	a.wakeCaller(callerID, done.dialogue)
}

func (a *App) takeHandoffResults(callerID string) []handoffResult {
	a.handoffs.Lock()
	defer a.handoffs.Unlock()
	out := a.handoffInbox[callerID]
	delete(a.handoffInbox, callerID)
	return out
}

func (a *App) publishSpacePhase(sessionID string, ev event.Event) {
	if a.events == nil {
		return
	}
	switch ev.Kind {
	case event.KindTurnStatus:
		ev.SessionID = sessionID
		a.events.Publish(ev)
	case event.KindReasoningDelta:
		a.events.Publish(event.Event{Kind: event.KindTurnStatus, SessionID: sessionID, Phase: "thinking"})
	case event.KindTextDelta:
		a.events.Publish(event.Event{Kind: event.KindTurnStatus, SessionID: sessionID, Phase: event.PhaseComposingResponse})
	}
}

func (a *App) handoffResultBlock(callerID string) string {
	return a.formatHandoffResults(a.takeHandoffResults(callerID))
}

func (a *App) formatHandoffResults(results []handoffResult) string {
	var b strings.Builder
	for _, result := range results {
		if b.Len() > 0 {
			b.WriteString("\n\n")
		}
		fmt.Fprintf(&b, "session_id: %s\nstatus: %s", result.SessionID, result.Status)
		if result.Reply != "" {
			fmt.Fprintf(&b, "\nreply: %s", result.Reply)
		}
		if result.Error != "" {
			fmt.Fprintf(&b, "\nerror: %s", result.Error)
		}
	}
	return b.String()
}

func (a *App) wakeCaller(callerID string, d *dialogue) {
	if a.runs.Running(callerID) {
		return
	}
	go a.startHandoffFollowUp(callerID, d)
}

func (a *App) deliverPendingHandoff(callerID string) {
	a.handoffs.Lock()
	pending := len(a.handoffInbox[callerID]) > 0
	a.handoffs.Unlock()
	if !pending || a.runs.Running(callerID) {
		return
	}
	go a.startHandoffFollowUp(callerID, nil)
}

func (a *App) startHandoffFollowUp(callerID string, d *dialogue) {
	parent := a.runContext
	if parent == nil {
		parent = context.Background()
	}
	sess, err := a.sessions.GetSession(parent, callerID)
	if err != nil {
		logging.L().Warn("handoff.follow_up", zap.String("session", callerID), zap.Error(err))
		return
	}
	wsPath, err := a.sessions.WorkspacePath(parent, sess.WorkspaceID)
	if err != nil {
		logging.L().Warn("handoff.follow_up", zap.String("session", callerID), zap.Error(err))
		return
	}
	mode, err := session.ParseAgentMode(sess.AgentMode)
	if err != nil {
		logging.L().Warn("handoff.follow_up", zap.String("session", callerID), zap.Error(err))
		return
	}
	runner, err := a.newRunner(sess, wsPath, mode)
	if err != nil {
		logging.L().Warn("handoff.follow_up", zap.String("session", callerID), zap.Error(err))
		return
	}
	runCtx, finish, err := a.runs.Start(parent, callerID)
	if err != nil {
		if a.runs.Running(callerID) {
			a.deliverPendingHandoff(callerID)
			return
		}
		logging.L().Warn("handoff.follow_up", zap.String("session", callerID), zap.Error(err))
		return
	}
	defer func() {
		finish()
		a.deliverPendingHandoff(callerID)
	}()
	if d != nil {
		runCtx = context.WithValue(runCtx, dialogueKey{}, d)
	}
	// Take the result once. The runner reads it from the run context, so it is
	// not stored as a user message and is not drained again.
	if block := a.handoffResultBlock(callerID); block != "" {
		runCtx = context.WithValue(runCtx, agent.HandoffResultContextKey{}, block)
		if _, err := a.sessions.AppendSystemMessage(runCtx, callerID, handoffReplyBoundary); err != nil {
			logging.L().Warn("handoff.follow_up", zap.String("session", callerID), zap.Error(err))
		}
	}
	runID, _, ok := a.runs.Current(runCtx, callerID)
	if !ok {
		return
	}
	a.sessionEvents.Start(callerID, runID)
	if a.events != nil {
		a.events.Publish(event.RunStarted(callerID))
	}
	err = agent.RunHostedTurn(runCtx, runner, session.AgentTurnFromSession(sess), func(ev event.Event) {
		if ev.Kind != event.KindDone {
			a.sessionEvents.Publish(callerID, runID, ev)
		}
		a.publishSpacePhase(callerID, ev)
	})
	if err != nil {
		logging.L().Warn("handoff.follow_up", zap.String("session", callerID), zap.Error(err))
	}
}
