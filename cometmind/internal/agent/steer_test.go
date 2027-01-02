package agent

import (
	"context"
	"encoding/json"
	"strings"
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

func TestRunnerInjectsSteerNudgeVerbatimOnce(t *testing.T) {
	const nudge = "A persona handoff finished.\n\nsession_id: chat\nstatus: completed\nreply: later"
	text := []cometsdk.Event{
		cometsdk.TextDeltaEvent{Text: "pong"},
		cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishStop},
	}
	tool := []cometsdk.Event{
		cometsdk.ToolCallStartEvent{ID: "tc-1", Name: "read_file"},
		cometsdk.ToolCallDoneEvent{ID: "tc-1", Name: "read_file", Input: []byte(`{"path":"a"}`)},
		cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishToolUse},
	}
	for _, tc := range []struct {
		name   string
		opens  bool
		steps  [][]cometsdk.Event
		wantAt int
	}{
		{"opening", true, [][]cometsdk.Event{tool, text}, 0},
		{"after a round", false, [][]cometsdk.Event{text, text}, 1},
		{"after tools", false, [][]cometsdk.Event{tool, tool, text}, 1},
	} {
		t.Run(tc.name, func(t *testing.T) {
			provider := &capturingSequentialFakeProvider{sequences: tc.steps}
			pops := 0
			r := &Runner{
				Provider: provider,
				Sessions: &fakeStore{},
				Registry: tools.NewRegistry(t.TempDir()),
				HasSteer: func(string) bool { return pops == 0 },
				ConsumeSteer: func(context.Context, string) (SteerConsumption, error) {
					pops++
					return SteerConsumption{Applied: true, Nudge: nudge}, nil
				},
			}
			if _, err := runAndDrain(t, r, session.AgentTurn{ID: "s1", ModelID: "m", OpensWithSteer: tc.opens}); err != nil {
				t.Fatal(err)
			}
			if pops != 1 || len(provider.requests) != len(tc.steps) {
				t.Fatalf("pops = %d, steps = %d", pops, len(provider.requests))
			}
			for i, req := range provider.requests {
				var last string
				if msgs := req.Messages; len(msgs) > 0 {
					block, _ := msgs[len(msgs)-1].Content[0].(cometsdk.TextBlock)
					last = block.Text
				}
				if got := last == nudge; got != (i == tc.wantAt) {
					t.Fatalf("step %d ends with %q", i, last)
				}
				if i != tc.wantAt && requestContainsUserNudge(req, "reply: later") {
					t.Fatalf("step %d repeats the nudge", i)
				}
			}
		})
	}
}

type namedTool string

func (n namedTool) Spec() tools.ToolSpec { return tools.ToolSpec{Name: string(n)} }
func (namedTool) Execute(context.Context, json.RawMessage) (tools.Result, error) {
	return tools.Result{}, nil
}

func TestPeoplePromptNamesHandoffOnlyWhenOffered(t *testing.T) {
	r := &Runner{Registry: tools.NewRegistry(t.TempDir())}
	got := r.buildSystemPrompt(&turnState{}, "", 0)
	if strings.Contains(got, "handoff_space") || !strings.Contains(got, "Use search_space and read_space_session when") {
		t.Fatalf("prompt without handoff = %q", got)
	}
	r.Registry.Add(namedTool("handoff_space"))
	if got := r.buildSystemPrompt(&turnState{}, "", 0); !strings.Contains(got, "Use search_space, read_space_session, and handoff_space when") {
		t.Fatalf("prompt with handoff = %q", got)
	}
}
