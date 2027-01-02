package server

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/Cometline/cometline/cometmind/internal/agent"
	"github.com/Cometline/cometline/cometmind/internal/config"
	"github.com/Cometline/cometline/cometmind/internal/event"
	"github.com/Cometline/cometline/cometmind/internal/id"
	"github.com/Cometline/cometline/cometmind/internal/session"
	"github.com/Cometline/cometline/cometmind/internal/tools/spaces"
	"github.com/Cometline/cometline/cometmind/internal/turn"
	"github.com/gin-gonic/gin"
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
	HandoffID string `json:"handoff_id"`
	PersonaID string `json:"persona_id"`
	SessionID string `json:"session_id"`
	Status    string `json:"status"`
	Reply     string `json:"reply,omitempty"`
	Error     string `json:"error,omitempty"`
}

type pendingHandoff struct {
	callerID  string
	card      spaces.Card
	personaID string
	dialogue  *dialogue
	done      chan struct{}
	cancel    context.CancelFunc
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
	card := spaces.Card{HandoffID: id.New(), SessionID: target.ID, Status: handoffPending}
	// The accepting turn's context is cancelled when that run finishes normally.
	// Delivery outlives that turn. Abort stops it through cancelHandoffs.
	runCtx, stop := context.WithCancel(a.turns.Context())
	item := a.trackHandoff(from.ID, card, req.ToPersonaID, d, stop)
	taken := make(chan string, 1)
	msg := handoffQuestion(from, req, d)
	msg.OnTaken = func(messageID string) { taken <- messageID }

	var reply string
	sub, err := a.turns.Submit(runCtx, turn.Request{
		Session: target,
		Kind:    turn.Delegated,
		Message: msg,
		Settle: func(ctx context.Context, out turn.Outcome) error {
			if out.Err != nil {
				return out.Err
			}
			var err error
			reply, err = a.collectHandoffReply(ctx, target.ID, out.MessageID, out.Streamed)
			return err
		},
	})
	if err != nil {
		stop()
		a.untrackHandoff(from.ID, item)
		return spaces.Card{}, err
	}
	go func() {
		defer stop()
		defer close(item.done)
		if sub.Turn == nil {
			a.finishHandoff(from.ID, item, a.waitSteeredHandoff(runCtx, target.ID, taken))
			return
		}
		runErr := sub.Turn.Run(nil)
		if runCtx.Err() != nil {
			a.finishHandoff(from.ID, item, cancelledHandoff(target.ID))
			return
		}
		a.finishHandoff(from.ID, item, handoffOutcome(target.ID, reply, runErr))
	}()
	return card, nil
}

func handoffQuestion(from session.Session, req spaces.HandoffRequest, d *dialogue) turn.Message {
	name := config.PersonName(spaces.Persona(from))
	text := name + " asks: " + req.Text
	if len(req.FileIDs) > 0 {
		text += "\n\nAttached file IDs: " + strings.Join(req.FileIDs, ", ")
	}
	title := strings.TrimSpace(req.Text)
	if title == "" {
		title = "Handoff"
	}
	return turn.Message{
		Text:        text,
		DisplayText: name + ": " + req.Text,
		Title:       title,
		Carry:       d.carry,
	}
}

func (d *dialogue) carry(ctx context.Context) context.Context {
	return context.WithValue(ctx, dialogueKey{}, d)
}

func cancelledHandoff(targetID string) handoffResult {
	return handoffResult{SessionID: targetID, Status: handoffCancelled, Error: "handoff cancelled"}
}

func handoffOutcome(targetID, reply string, err error) handoffResult {
	if err != nil {
		return handoffResult{SessionID: targetID, Status: handoffFailed, Error: err.Error()}
	}
	return handoffResult{SessionID: targetID, Status: handoffCompleted, Reply: reply}
}

func (a *App) waitSteeredHandoff(ctx context.Context, targetID string, taken <-chan string) handoffResult {
	var questionID string
	select {
	case questionID = <-taken:
	case <-ctx.Done():
		return cancelledHandoff(targetID)
	}
	if !a.waitUntilIdle(ctx, targetID) {
		return cancelledHandoff(targetID)
	}
	reply, err := a.replyAfterQuestion(a.turns.Context(), targetID, questionID)
	return handoffOutcome(targetID, reply, err)
}

func (a *App) trackHandoff(callerID string, card spaces.Card, personaID string, d *dialogue, cancel context.CancelFunc) *pendingHandoff {
	item := &pendingHandoff{
		callerID:  callerID,
		card:      card,
		personaID: personaID,
		dialogue:  d,
		done:      make(chan struct{}),
		cancel:    cancel,
	}
	a.handoffs.Lock()
	defer a.handoffs.Unlock()
	if a.handoffRuns == nil {
		a.handoffRuns = map[string][]*pendingHandoff{}
	}
	a.handoffRuns[callerID] = append(a.handoffRuns[callerID], item)
	return item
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

func (a *App) waitUntilIdle(ctx context.Context, targetID string) bool {
	ticker := time.NewTicker(5 * time.Millisecond)
	defer ticker.Stop()
	for a.turns.Running(targetID) {
		select {
		case <-ctx.Done():
			return false
		case <-ticker.C:
		}
	}
	return ctx.Err() == nil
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
	if req.NewSession {
		return a.openHandoffChat(ctx, from, req.ToPersonaID)
	}
	if req.TargetSessionID != "" {
		target, err := a.sessions.GetSession(ctx, req.TargetSessionID)
		if err != nil {
			return session.Session{}, err
		}
		if !spaces.IsChat(target) || spaces.Persona(target) != req.ToPersonaID {
			return session.Session{}, spaces.ErrSpaceMismatch
		}
		a.rememberHandoffChat(ctx, from.ID, req.ToPersonaID, target.ID)
		return target, nil
	}
	if remembered := a.lookupHandoffChat(ctx, from.ID, req.ToPersonaID); remembered.ID != "" {
		return remembered, nil
	}
	if waiting := a.waitingSession(ctx, req.ToPersonaID, d); waiting.ID != "" {
		a.rememberHandoffChat(ctx, from.ID, req.ToPersonaID, waiting.ID)
		return waiting, nil
	}
	if prior := a.dialogueSession(ctx, req.ToPersonaID, d); prior.ID != "" {
		a.rememberHandoffChat(ctx, from.ID, req.ToPersonaID, prior.ID)
		return prior, nil
	}
	return a.openHandoffChat(ctx, from, req.ToPersonaID)
}

func (a *App) openHandoffChat(ctx context.Context, from session.Session, personaID string) (session.Session, error) {
	sess, err := a.sessions.NewSessionInSpace(ctx, from.WorkspaceID, from.ModelID, from.ProviderID, "user", personaID)
	if err != nil {
		return session.Session{}, err
	}
	a.rememberHandoffChat(ctx, from.ID, personaID, sess.ID)
	return sess, nil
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
		if spaces.Persona(sess) == personaID && a.turns.Running(sess.ID) {
			return sess
		}
	}
	return session.Session{}
}

func (a *App) collectHandoffReply(ctx context.Context, targetID, questionID, streamed string) (string, error) {
	// The agent persists each step. Only the final visible answer belongs on
	// the card, never earlier steps or an older answer from a continued chat.
	rows, err := a.sessions.ListMessageRows(ctx, targetID)
	if err != nil {
		return "", err
	}
	span := transcriptSpan(len(rows), func(i int) handoffTranscriptRow {
		return handoffTranscriptRow{ID: rows[i].ID, Role: rows[i].Role, Content: rows[i].Content}
	})
	if reply, ok := assistantReplyBetweenQuestion(span, questionID); ok {
		return reply, nil
	}
	if laterUserAfterQuestion(span, questionID) {
		return "", errors.New("handoff returned no reply")
	}
	// A stream-only runner leaves persistence to the host.
	if strings.TrimSpace(streamed) == "" {
		return "", errors.New("handoff returned no reply")
	}
	_, _, err = a.sessions.AppendAssistantStep(ctx, targetID, streamed, nil, nil, nil)
	return streamed, err
}

func (a *App) replyAfterQuestion(ctx context.Context, sessionID, questionID string) (string, error) {
	rows, err := a.sessions.ListMessageRows(ctx, sessionID)
	if err != nil {
		return "", err
	}
	reply, ok := assistantReplyBetweenQuestion(transcriptSpan(len(rows), func(i int) handoffTranscriptRow {
		return handoffTranscriptRow{ID: rows[i].ID, Role: rows[i].Role, Content: rows[i].Content}
	}), questionID)
	if !ok {
		return "", errors.New("handoff returned no reply")
	}
	return reply, nil
}

type handoffTranscriptRow struct {
	ID      string
	Role    string
	Content string
}

func transcriptSpan(n int, at func(i int) handoffTranscriptRow) []handoffTranscriptRow {
	out := make([]handoffTranscriptRow, n)
	for i := 0; i < n; i++ {
		out[i] = at(i)
	}
	return out
}

func laterUserAfterQuestion(rows []handoffTranscriptRow, questionID string) bool {
	start := -1
	for i, row := range rows {
		if row.ID == questionID {
			start = i
			break
		}
	}
	if start < 0 {
		return false
	}
	for _, row := range rows[start+1:] {
		if row.Role == "user" {
			return true
		}
	}
	return false
}

func assistantReplyBetweenQuestion(rows []handoffTranscriptRow, questionID string) (string, bool) {
	start := -1
	for i, row := range rows {
		if row.ID == questionID {
			start = i
			break
		}
	}
	if start < 0 {
		return "", false
	}
	reply := ""
	for _, row := range rows[start+1:] {
		if row.Role == "user" {
			break
		}
		if row.Role != "assistant" {
			continue
		}
		if text := strings.TrimSpace(session.DisplayTextFromStoredContent(row.Content)); text != "" {
			reply = text
		}
	}
	return reply, reply != ""
}

func (a *App) untrackHandoff(callerID string, done *pendingHandoff) {
	a.handoffs.Lock()
	defer a.handoffs.Unlock()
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
}

func (a *App) finishHandoff(callerID string, done *pendingHandoff, result handoffResult) {
	a.untrackHandoff(callerID, done)
	result.HandoffID = done.card.HandoffID
	result.PersonaID = done.personaID
	reply := event.HandoffReply{HandoffID: result.HandoffID, PersonaID: result.PersonaID, SessionID: result.SessionID, Status: result.Status}
	// Marshalling a struct of strings cannot fail.
	data, _ := json.Marshal(reply)
	a.turns.Notify(callerID, turn.Notice{
		Marker: handoffReplyBoundary + " " + string(data),
		Reply:  reply,
		Nudge:  agent.FormatHandoffResultsBlock(a.formatHandoffResults([]handoffResult{result})),
		Carry:  done.dialogue.carry,
	})
}

func (a *App) takeHandoffResults(callerID string) []handoffResult {
	a.handoffs.Lock()
	defer a.handoffs.Unlock()
	out := a.handoffInbox[callerID]
	delete(a.handoffInbox, callerID)
	return out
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
