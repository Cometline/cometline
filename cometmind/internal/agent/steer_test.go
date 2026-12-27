package agent

import (
	"context"
	"testing"

	cometsdk "github.com/Cometline/cometline/comet-sdk"
	"github.com/Cometline/cometline/cometmind/internal/event"
	"github.com/Cometline/cometline/cometmind/internal/session"
	"github.com/Cometline/cometline/cometmind/internal/tools"
)

func TestRunnerSkipsUnstartedToolsAndPopsOneSteer(t *testing.T) {
	store := &fakeStore{}
	provider := &capturingSequentialFakeProvider{sequences: [][]cometsdk.Event{
		{
			cometsdk.ToolCallStartEvent{ID: "tc-1", Name: "read_file"},
			cometsdk.ToolCallDoneEvent{ID: "tc-1", Name: "read_file", Input: []byte(`{"path":"a"}`)},
			cometsdk.ToolCallStartEvent{ID: "tc-2", Name: "read_file"},
			cometsdk.ToolCallDoneEvent{ID: "tc-2", Name: "read_file", Input: []byte(`{"path":"b"}`)},
			cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishToolUse},
		},
		{
			cometsdk.TextDeltaEvent{Text: "read the new message"},
			cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishStop},
		},
	}}
	var pops int
	r := &Runner{
		Provider: provider,
		Sessions: store,
		Registry: tools.NewRegistry(t.TempDir()),
		HasSteer: func(string) bool { return len(provider.requests) > 0 && pops == 0 },
		ConsumeSteer: func(context.Context, string) (SteerConsumption, error) {
			pops++
			return SteerConsumption{
				Applied: true,
				Event:   event.QueuePoppedUser("q-1", "stop and do this", "stop and do this"),
			}, nil
		},
	}

	events, err := runAndDrain(t, r, session.AgentTurn{ID: "s1", ModelID: "m"})
	if err != nil {
		t.Fatal(err)
	}
	if pops != 1 {
		t.Fatalf("pops = %d, want 1", pops)
	}
	if store.toolResults != 2 {
		t.Fatalf("tool results = %d, want both unstarted calls skipped", store.toolResults)
	}
	var skipped, popped int
	for _, ev := range events {
		if ev.Kind == event.KindToolResult && ev.Output == SteerSkipToolResult {
			skipped++
		}
		if ev.Kind == event.KindQueuePopped && ev.SteerSource == "user" && ev.ID == "q-1" {
			popped++
		}
	}
	if skipped != 2 || popped != 1 {
		t.Fatalf("skipped=%d popped=%d events=%v", skipped, popped, events)
	}
	if len(provider.requests) != 2 {
		t.Fatalf("model steps = %d, want the popped prompt to continue the same run", len(provider.requests))
	}
}
