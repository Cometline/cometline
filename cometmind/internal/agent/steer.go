package agent

import (
	"context"
	"fmt"

	cometsdk "github.com/Cometline/cometline/comet-sdk"
	"github.com/Cometline/cometline/cometmind/internal/event"
)

// SteerSkipToolResult is the tool result written for a call that has not
// started because a queued item is waiting. The in-flight tool is not cancelled.
const SteerSkipToolResult = "Skipped: read the new message first."

// SteerConsumption is one popped queue item, already persisted by the turn lifecycle.
// HandoffNudge is model context only. It is not a chat message.
type SteerConsumption struct {
	Applied      bool
	Event        event.Event
	HandoffNudge string
}

// ConsumeSteerFunc pops one queued item for the session and persists its
// visible effect. It must not pop a second item.
type ConsumeSteerFunc func(ctx context.Context, sessionID string) (SteerConsumption, error)

// HasSteerFunc reports whether the session queue has an item that has not been popped.
type HasSteerFunc func(sessionID string) bool

func (r *Runner) hasQueuedSteer(sessionID string) bool {
	return r.HasSteer != nil && r.HasSteer(sessionID)
}

// consumeQueuedSteer pops one item and emits its event on the current turn.
// A handoff nudge is applied after the caller has cleared step nudges.
func (r *Runner) consumeQueuedSteer(ctx context.Context, s *turnState) (bool, error) {
	if r.ConsumeSteer == nil {
		return false, nil
	}
	if r.HasSteer != nil && !r.HasSteer(s.turn.ID) {
		return false, nil
	}
	got, err := r.ConsumeSteer(ctx, s.turn.ID)
	if err != nil || !got.Applied {
		return false, err
	}
	if got.Event.Kind != "" {
		s.ch <- got.Event
	}
	if got.HandoffNudge != "" {
		s.nudges.handoffResults = got.HandoffNudge
	}
	return true, nil
}

func skipUnstartedTools(
	ctx context.Context,
	store TurnStore,
	sessionID string,
	calls []cometsdk.ToolCallBlock,
	persistedToolIDs map[string]string,
	ch chan<- event.Event,
) error {
	for _, tc := range calls {
		persistedID := persistedToolIDs[tc.ID]
		if persistedID == "" {
			return fmt.Errorf("missing persisted tool call id for %s", tc.ID)
		}
		if err := persistToolResult(ctx, store, sessionID, persistedID, SteerSkipToolResult, true, 0, nil); err != nil {
			return err
		}
		if ch != nil {
			ch <- event.ToolResult(tc.ID, tc.Name, SteerSkipToolResult, SteerSkipToolResult)
		}
	}
	return nil
}
