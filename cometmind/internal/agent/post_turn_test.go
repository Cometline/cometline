package agent

import (
	"context"
	"slices"
	"testing"

	cometsdk "github.com/Cometline/cometline/comet-sdk"
	"github.com/Cometline/cometline/cometmind/internal/session"
	"github.com/Cometline/cometline/cometmind/internal/tools"
)

func TestRunner_NotifiesOnlyCompletedTurns(t *testing.T) {
	var notified []string
	r := &Runner{
		Provider: &fakeProvider{events: []cometsdk.Event{
			cometsdk.TextDeltaEvent{Text: "hello"},
			cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishStop},
			cometsdk.DoneEvent{},
		}},
		Sessions:       &fakeStore{},
		Registry:       tools.NewRegistry(t.TempDir()),
		OnTurnFinished: func(id string) { notified = append(notified, id) },
	}

	canceled, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := runAndDrainWithContext(t, canceled, r, session.AgentTurn{ID: "canceled", ModelID: "m"}); err != nil {
		t.Fatal(err)
	}
	if _, err := runAndDrain(t, r, session.AgentTurn{ID: "s1", ModelID: "m"}); err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(notified, []string{"s1"}) {
		t.Fatalf("notified = %v, want [s1]", notified)
	}
}
