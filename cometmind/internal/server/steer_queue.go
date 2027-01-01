package server

import (
	"strings"

	"github.com/Cometline/cometline/cometmind/internal/id"
	"github.com/Cometline/cometline/cometmind/internal/session"
)

const (
	steerSourceUser    = "user"
	steerSourceHandoff = "handoff"
)

// steerPopNotice tells a waiting handoff that its question was persisted.
type steerPopNotice struct {
	QuestionID string
}

// steerItem is one entry on the single per-session queue. User prompts and
// other-agent replies share arrival order. The composer panel shows only user
// items that have not been popped.
type steerItem struct {
	ID          string
	Source      string
	Text        string
	DisplayText string
	Blocks      []session.ContentBlock
	Contexts    []session.MessageContextRef
	AgentMode   string
	Signature   string
	Handoff     handoffResult
	// dialogue keeps the hop counter when a queued handoff question is delivered later.
	dialogue *dialogue
	// notice is set when this user item is a question for a running handoff target.
	notice chan steerPopNotice
}

func (a *App) enqueueUserSteer(sessionID string, item steerItem) (string, bool) {
	item.Source = steerSourceUser
	item.ID = id.New()
	if item.Signature == "" {
		item.Signature = steerSignature(item)
	}
	a.handoffs.Lock()
	defer a.handoffs.Unlock()
	// Each handoff question has its own waiter, even when the text is identical.
	if item.notice == nil && steerDuplicateLocked(a.steerQueue[sessionID], item.Signature) {
		return "", false
	}
	if a.steerQueue == nil {
		a.steerQueue = map[string][]steerItem{}
	}
	a.steerQueue[sessionID] = append(a.steerQueue[sessionID], item)
	return item.ID, true
}

func (a *App) enqueueHandoffSteer(sessionID string, result handoffResult) {
	a.handoffs.Lock()
	defer a.handoffs.Unlock()
	if a.steerQueue == nil {
		a.steerQueue = map[string][]steerItem{}
	}
	a.steerQueue[sessionID] = append(a.steerQueue[sessionID], steerItem{
		ID:      id.New(),
		Source:  steerSourceHandoff,
		Handoff: result,
	})
}

func (a *App) pushFrontSteer(sessionID string, item steerItem) {
	a.handoffs.Lock()
	defer a.handoffs.Unlock()
	if a.steerQueue == nil {
		a.steerQueue = map[string][]steerItem{}
	}
	a.steerQueue[sessionID] = append([]steerItem{item}, a.steerQueue[sessionID]...)
}

func (a *App) popSteer(sessionID string) (steerItem, bool) {
	a.handoffs.Lock()
	defer a.handoffs.Unlock()
	items := a.steerQueue[sessionID]
	if len(items) == 0 {
		return steerItem{}, false
	}
	item := items[0]
	items = items[1:]
	if len(items) == 0 {
		delete(a.steerQueue, sessionID)
	} else {
		a.steerQueue[sessionID] = items
	}
	return item, true
}

func (a *App) steerDialogue(sessionID string) *dialogue {
	a.handoffs.Lock()
	defer a.handoffs.Unlock()
	for _, item := range a.steerQueue[sessionID] {
		if item.dialogue != nil {
			return item.dialogue
		}
	}
	return nil
}

func (a *App) hasSteer(sessionID string) bool {
	a.handoffs.Lock()
	defer a.handoffs.Unlock()
	return len(a.steerQueue[sessionID]) > 0
}

func (a *App) removeSteer(sessionID, itemID string) bool {
	a.handoffs.Lock()
	defer a.handoffs.Unlock()
	items := a.steerQueue[sessionID]
	for i, item := range items {
		if item.ID != itemID || item.Source != steerSourceUser {
			continue
		}
		items = append(items[:i], items[i+1:]...)
		if len(items) == 0 {
			delete(a.steerQueue, sessionID)
		} else {
			a.steerQueue[sessionID] = items
		}
		return true
	}
	return false
}

func (a *App) clearSteer(sessionID string) {
	a.handoffs.Lock()
	defer a.handoffs.Unlock()
	delete(a.steerQueue, sessionID)
}

func steerDuplicateLocked(items []steerItem, signature string) bool {
	if signature == "" {
		return false
	}
	for _, item := range items {
		if item.Source == steerSourceUser && item.Signature == signature {
			return true
		}
	}
	return false
}

func steerSignature(item steerItem) string {
	var b strings.Builder
	b.WriteString(item.Text)
	b.WriteByte(0)
	b.WriteString(item.DisplayText)
	b.WriteByte(0)
	b.WriteString(item.AgentMode)
	for _, block := range item.Blocks {
		b.WriteByte(0)
		b.WriteString(block.Type)
		b.WriteByte(0)
		b.WriteString(block.Text)
		b.WriteByte(0)
		b.WriteString(block.Data)
	}
	for _, ref := range item.Contexts {
		b.WriteByte(0)
		b.WriteString(ref.Kind)
		b.WriteByte(0)
		b.WriteString(ref.Source)
	}
	return b.String()
}
