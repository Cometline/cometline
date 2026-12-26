package agent

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	cometsdk "github.com/Cometline/cometline/comet-sdk"
	"github.com/Cometline/cometline/cometmind/internal/config"
	"github.com/Cometline/cometline/cometmind/internal/db"
	"github.com/Cometline/cometline/cometmind/internal/event"
	"github.com/Cometline/cometline/cometmind/internal/jobs"
	"github.com/Cometline/cometline/cometmind/internal/memory"
	"github.com/Cometline/cometline/cometmind/internal/session"
	"github.com/Cometline/cometline/cometmind/internal/subagent"
	"github.com/Cometline/cometline/cometmind/internal/tools"
)

// fakeStore is an in-memory TurnStore. It records the persistence calls the
// runner makes so the agent loop can be exercised without a live database.
type fakeStore struct {
	history           []cometsdk.Message
	allHistory        []cometsdk.Message
	rows              []db.Message
	contextSummary    string
	compactedUntil    string
	usageSaved        int
	lastUsageProvider string
	lastUsageModel    string
	appendCalls       int
	appendTexts       []string
	appendReasoning   [][]cometsdk.Block
	toolUpdates       int
	toolResults       int
	compactCalls      int
	inflateAfterTool  bool
	cancelAfterAppend func()
}

func (f *fakeStore) BuildSDKMessages(ctx context.Context, sessionID string) ([]cometsdk.Message, error) {
	out := make([]cometsdk.Message, len(f.history))
	copy(out, f.history)
	return out, nil
}

func (f *fakeStore) BuildSDKMessagesAll(ctx context.Context, sessionID string) ([]cometsdk.Message, error) {
	if f.allHistory != nil {
		out := make([]cometsdk.Message, len(f.allHistory))
		copy(out, f.allHistory)
		return out, nil
	}
	return f.BuildSDKMessages(ctx, sessionID)
}

func (f *fakeStore) SaveTokenUsage(ctx context.Context, sessionID string, u cometsdk.TokenUsage, providerID, modelID string) error {
	f.usageSaved++
	f.lastUsageProvider = providerID
	f.lastUsageModel = modelID
	return nil
}

func (f *fakeStore) AppendAssistantStep(ctx context.Context, sessionID, text string, reasoningBlocks []cometsdk.Block, toolCalls []cometsdk.ToolCallBlock, injectedMemories []session.InjectedMemory) (session.Message, map[string]string, error) {
	f.appendCalls++
	f.appendTexts = append(f.appendTexts, text)
	f.appendReasoning = append(f.appendReasoning, reasoningBlocks)
	ids := make(map[string]string, len(toolCalls))
	content := make([]cometsdk.Block, 0, 1+len(toolCalls))
	if text != "" {
		content = append(content, cometsdk.TextBlock{Text: text})
	}
	for _, tc := range toolCalls {
		ids[tc.ID] = "persisted-" + tc.ID
		content = append(content, tc)
	}
	f.history = append(f.history, cometsdk.Message{
		Role:             cometsdk.RoleAssistant,
		Content:          content,
		ReasoningContent: reasoningBlocks,
	})
	if f.cancelAfterAppend != nil {
		cancel := f.cancelAfterAppend
		f.cancelAfterAppend = nil
		cancel()
	}
	return session.Message{}, ids, nil
}

func (f *fakeStore) UpdateToolCallResult(ctx context.Context, toolCallID, result string, durMs int64, exit *int64) error {
	f.toolUpdates++
	return nil
}

func (f *fakeStore) AppendToolResultMessage(ctx context.Context, sessionID, toolCallID, output string, isErr bool) (session.Message, error) {
	f.toolResults++
	f.history = append(f.history, cometsdk.Message{
		Role: cometsdk.RoleToolResult,
		Content: []cometsdk.Block{
			cometsdk.ToolResultBlock{ToolCallID: toolCallID, Content: output, IsError: isErr},
		},
	})
	if f.inflateAfterTool {
		inflated := strings.Repeat("tool output ", 70000)
		f.allHistory = append(f.allHistory, cometsdk.Message{
			Role: cometsdk.RoleUser,
			Content: []cometsdk.Block{
				cometsdk.TextBlock{Text: inflated},
			},
		})
		f.rows = append(f.rows, db.Message{ID: "tool-result-big", Role: "tool_result", Content: output})
	}
	return session.Message{}, nil
}

func (f *fakeStore) GetSession(ctx context.Context, sessionID string) (session.Session, error) {
	return session.Session{ID: sessionID, ContextSummary: f.contextSummary, CompactedUntilMessageID: f.compactedUntil}, nil
}

func (f *fakeStore) ListMessageRows(ctx context.Context, sessionID string) ([]db.Message, error) {
	return f.rows, nil
}

func (f *fakeStore) UpdateContextSummary(ctx context.Context, sessionID, summary, untilMessageID string) error {
	f.compactCalls++
	f.contextSummary = summary
	f.compactedUntil = untilMessageID
	return nil
}

func (f *fakeStore) NewChildSession(ctx context.Context, parent session.Session, purpose, subagentKind string) (session.Session, error) {
	return session.Session{}, nil
}

func (f *fakeStore) UpdateSessionModel(ctx context.Context, sessionID, modelID, providerID string) (session.Session, error) {
	return session.Session{}, nil
}

func (f *fakeStore) AppendUserMessage(ctx context.Context, sessionID, text string) (session.Message, error) {
	return session.Message{}, nil
}

func (f *fakeStore) UpdateDelegationState(ctx context.Context, sessionID string, status session.DelegationStatus, summary string) error {
	return nil
}

func (f *fakeStore) CompactChildSession(ctx context.Context, childID string) error {
	return nil
}

func (f *fakeStore) LastAssistantText(ctx context.Context, sessionID string) (string, error) {
	return "", nil
}

func (f *fakeStore) ListToolCallsForSession(ctx context.Context, sessionID string) ([]db.ToolCall, error) {
	return nil, nil
}

func (f *fakeStore) MarkToolCallsCompacted(ctx context.Context, ids []string, compactedAt int64) error {
	return nil
}

// fakeProvider streams a fixed sequence of SDK events for one Stream call.
type fakeProvider struct {
	events []cometsdk.Event
}

func (p *fakeProvider) ID() string { return "fake" }

func (p *fakeProvider) Stream(ctx context.Context, req *cometsdk.Request) (<-chan cometsdk.Event, error) {
	ch := make(chan cometsdk.Event, len(p.events))
	for _, ev := range p.events {
		ch <- ev
	}
	close(ch)
	return ch, nil
}

// sequentialFakeProvider returns a different event sequence on each Stream call.
type sequentialFakeProvider struct {
	sequences [][]cometsdk.Event
	calls     int
}

func (p *sequentialFakeProvider) ID() string { return "fake-seq" }

func (p *sequentialFakeProvider) Stream(ctx context.Context, req *cometsdk.Request) (<-chan cometsdk.Event, error) {
	idx := p.calls
	p.calls++
	if idx >= len(p.sequences) {
		idx = len(p.sequences) - 1
	}
	events := p.sequences[idx]
	ch := make(chan cometsdk.Event, len(events))
	for _, ev := range events {
		ch <- ev
	}
	close(ch)
	return ch, nil
}

type fakeMemory struct {
	retrieveCalls  int
	baselineCalls  int
	outcomeCalls   int
	extractCalls   atomic.Int32
	waitForCancel  bool
	preferences    []memory.ScoredMemory
	outcomes       []memory.ScoredMemory
	relevant       []memory.ScoredMemory
	extractChanges []memory.Change
}

func (m *fakeMemory) Enabled() bool { return true }

func (m *fakeMemory) BaselinePreferences(ctx context.Context, limit int) ([]memory.ScoredMemory, error) {
	m.baselineCalls++
	return m.preferences, nil
}

func (m *fakeMemory) RecentTaskOutcomes(ctx context.Context, limit int) ([]memory.ScoredMemory, error) {
	m.outcomeCalls++
	return m.outcomes, nil
}

func (m *fakeMemory) RetrieveForTurn(ctx context.Context, sessionID, query string, tokenAllowance int) (memory.PromptMemories, error) {
	m.retrieveCalls++
	if m.waitForCancel {
		<-ctx.Done()
		return memory.PromptMemories{}, ctx.Err()
	}
	return memory.NewPromptMemories(m.preferences, m.outcomes, m.relevant), nil
}

func (m *fakeMemory) ExtractAfterTurn(ctx context.Context, sessionID, model string, llmProvider cometsdk.Provider) ([]memory.Change, error) {
	m.extractCalls.Add(1)
	return m.extractChanges, nil
}

// drain collects events the runner emits until the channel closes.
func drain(ch <-chan event.Event) []event.Event {
	var out []event.Event
	for ev := range ch {
		out = append(out, ev)
	}
	return out
}

func runAndDrainWithContext(t *testing.T, ctx context.Context, r *Runner, turn session.AgentTurn) ([]event.Event, error) {
	t.Helper()
	ch := make(chan event.Event, 64)
	var runErr error
	done := make(chan struct{})
	go func() {
		runErr = r.Run(ctx, turn, ch)
		close(ch)
		close(done)
	}()
	events := drain(ch)
	<-done
	return events, runErr
}

func runAndDrain(t *testing.T, r *Runner, turn session.AgentTurn) ([]event.Event, error) {
	return runAndDrainWithContext(t, context.Background(), r, turn)
}

func TestRunner_OpeningHandoffResultIsInjectedOnce(t *testing.T) {
	store := &fakeStore{}
	provider := &capturingSequentialFakeProvider{sequences: [][]cometsdk.Event{{
		cometsdk.TextDeltaEvent{Text: "pong"},
		cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishStop, Usage: cometsdk.TokenUsage{InputTokens: 1, OutputTokens: 1}},
		cometsdk.DoneEvent{},
	}}}
	pending := "session_id: chat\nstatus: completed\nreply: later"
	r := &Runner{
		Provider: provider,
		Sessions: store,
		Registry: tools.NewRegistry(t.TempDir()),
		HandoffResults: func(sessionID string) string {
			if sessionID != "s1" {
				t.Errorf("session = %s", sessionID)
			}
			block := pending
			pending = ""
			return block
		},
	}

	if _, err := runAndDrain(t, r, session.AgentTurn{ID: "s1", ModelID: "m"}); err != nil {
		t.Fatal(err)
	}
	if pending != "" {
		t.Fatal("opening handoff result was not taken")
	}
	if len(provider.requests) != 1 || !requestContainsUserNudge(provider.requests[0], "reply: later") {
		t.Fatalf("requests = %#v", provider.requests)
	}
}

func TestRunner_FollowUpContextIsNotDrainedAgain(t *testing.T) {
	store := &fakeStore{}
	provider := &capturingSequentialFakeProvider{sequences: [][]cometsdk.Event{{
		cometsdk.TextDeltaEvent{Text: "pong"},
		cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishStop, Usage: cometsdk.TokenUsage{InputTokens: 1, OutputTokens: 1}},
		cometsdk.DoneEvent{},
	}}}
	r := &Runner{
		Provider:       provider,
		Sessions:       store,
		Registry:       tools.NewRegistry(t.TempDir()),
		HandoffResults: func(string) string { return "" },
	}
	ctx := context.WithValue(context.Background(), HandoffResultContextKey{}, "session_id: chat\nstatus: completed\nreply: pong")

	if _, err := runAndDrainWithContext(t, ctx, r, session.AgentTurn{ID: "s1", ModelID: "m"}); err != nil {
		t.Fatal(err)
	}
	if len(provider.requests) != 1 || !requestContainsUserNudge(provider.requests[0], "reply: pong") || requestContainsUserNudge(provider.requests[0], "reply: no") {
		t.Fatalf("requests = %#v", provider.requests)
	}
}

func TestRunner_TextOnlyTurnPersistsAndStops(t *testing.T) {
	store := &fakeStore{}
	provider := &fakeProvider{events: []cometsdk.Event{
		cometsdk.TextDeltaEvent{Text: "hello"},
		cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishStop, Usage: cometsdk.TokenUsage{InputTokens: 3, OutputTokens: 1}},
		cometsdk.DoneEvent{},
	}}

	r := &Runner{
		Provider: provider,
		Sessions: store,
		Registry: tools.NewRegistry(t.TempDir()),
	}

	events, runErr := runAndDrain(t, r, session.AgentTurn{ID: "s1", ModelID: "m"})

	if runErr != nil {
		t.Fatalf("Run returned error: %v", runErr)
	}
	if store.usageSaved != 1 {
		t.Errorf("SaveTokenUsage called %d times, want 1", store.usageSaved)
	}
	if store.lastUsageModel != "m" {
		t.Errorf("SaveTokenUsage model = %q, want m", store.lastUsageModel)
	}
	if store.appendCalls != 1 {
		t.Errorf("AppendAssistantStep called %d times, want 1", store.appendCalls)
	}
	if store.toolResults != 0 {
		t.Errorf("AppendToolResultMessage called %d times, want 0", store.toolResults)
	}

	// The runner forwards a text delta and always closes with a done event.
	if len(events) == 0 || events[len(events)-1].Kind != event.KindDone {
		t.Fatalf("expected final event to be done, got %+v", events)
	}
	var sawText bool
	for _, ev := range events {
		if ev.Kind == event.KindTextDelta && ev.Delta == "hello" {
			sawText = true
		}
	}
	if !sawText {
		t.Errorf("expected a text_delta 'hello' event, got %+v", events)
	}
}

func TestRunner_EmitsToolCallOnStartAndCompletion(t *testing.T) {
	provider := &sequentialFakeProvider{sequences: [][]cometsdk.Event{
		{
			cometsdk.ToolCallStartEvent{ID: "tc-1", Name: "list_dir"},
			cometsdk.ToolCallDoneEvent{ID: "tc-1", Name: "list_dir", Input: json.RawMessage(`{"path":"."}`)},
			cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishToolUse},
			cometsdk.DoneEvent{},
		},
		{
			cometsdk.TextDeltaEvent{Text: "done"},
			cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishStop},
			cometsdk.DoneEvent{},
		},
	}}

	events, runErr := runAndDrain(t, &Runner{
		Provider: provider,
		Sessions: &fakeStore{},
		Registry: tools.NewRegistry(t.TempDir()),
	}, session.AgentTurn{ID: "s1", ModelID: "m"})

	if runErr != nil {
		t.Fatalf("Run returned error: %v", runErr)
	}
	var calls []event.Event
	for _, ev := range events {
		if ev.Kind == event.KindToolCall {
			calls = append(calls, ev)
		}
	}
	if len(calls) != 2 {
		t.Fatalf("tool call events = %d, want 2", len(calls))
	}
	if len(calls[0].Input) != 0 {
		t.Fatalf("initial tool input = %q, want empty", calls[0].Input)
	}
	if string(calls[1].Input) != `{"path":"."}` {
		t.Fatalf("completed tool input = %q", calls[1].Input)
	}
}

func TestRunner_ExhaustedWorkStepsRequestsToolFreeFinalAnswer(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "hello.txt"), []byte("world"), 0o644); err != nil {
		t.Fatalf("write hello.txt: %v", err)
	}
	store := &fakeStore{}
	provider := &capturingSequentialFakeProvider{sequences: [][]cometsdk.Event{
		toolStep("tc-1", "read_file", `{"path":"hello.txt"}`),
		{
			cometsdk.TextDeltaEvent{Text: "The file contains world."},
			cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishStop},
			cometsdk.DoneEvent{},
		},
	}}
	r := &Runner{
		Provider: provider,
		Sessions: store,
		Registry: tools.NewRegistry(dir),
		MaxSteps: 1,
	}

	events, runErr := runAndDrain(t, r, session.AgentTurn{ID: "s1", ModelID: "m"})

	if runErr != nil {
		t.Fatalf("Run returned error: %v", runErr)
	}
	if provider.calls != 2 {
		t.Fatalf("Stream called %d times, want 2", provider.calls)
	}
	if len(provider.requests[1].Tools) != 0 {
		t.Fatalf("final request tools = %#v, want none", provider.requests[1].Tools)
	}
	finalNudge := FinalAnswerNudgeMessages()[0].Content[0].(cometsdk.TextBlock).Text
	if !requestContainsUserNudge(provider.requests[1], finalNudge) {
		t.Fatalf("final request missing final-answer nudge:\n%#v", provider.requests[1].Messages)
	}
	if got := store.appendTexts[len(store.appendTexts)-1]; got != "The file contains world." {
		t.Fatalf("final assistant text = %q", got)
	}
	for _, ev := range events {
		if ev.Kind == event.KindError {
			t.Fatalf("unexpected error event: %+v", ev)
		}
	}
	if events[len(events)-1].Kind != event.KindDone {
		t.Fatalf("final event = %+v, want done", events[len(events)-1])
	}
}

func TestRunner_FinalStopDoesNotRequestExtraAnswer(t *testing.T) {
	provider := &capturingSequentialFakeProvider{sequences: [][]cometsdk.Event{{
		cometsdk.TextDeltaEvent{Text: "done"},
		cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishStop},
		cometsdk.DoneEvent{},
	}}}
	r := &Runner{
		Provider: provider,
		Sessions: &fakeStore{},
		Registry: tools.NewRegistry(t.TempDir()),
		MaxSteps: 1,
	}

	_, runErr := runAndDrain(t, r, session.AgentTurn{ID: "s1", ModelID: "m"})

	if runErr != nil {
		t.Fatalf("Run returned error: %v", runErr)
	}
	if provider.calls != 1 {
		t.Fatalf("Stream called %d times, want 1", provider.calls)
	}
}

func TestRunner_PersistsPartialResponseBeforeStreamError(t *testing.T) {
	store := &fakeStore{}
	provider := &fakeProvider{events: []cometsdk.Event{
		cometsdk.ReasoningStartEvent{},
		cometsdk.ReasoningContentEvent{Text: "thinking"},
		cometsdk.TextDeltaEvent{Text: "partial reply"},
		cometsdk.ErrorEvent{Err: fmt.Errorf("provider disconnected")},
	}}

	events, runErr := runAndDrain(t, &Runner{
		Provider: provider,
		Sessions: store,
		Registry: tools.NewRegistry(t.TempDir()),
	}, session.AgentTurn{ID: "s1", ModelID: "m"})

	if runErr == nil {
		t.Fatal("Run returned nil error, want stream failure")
	}
	if store.appendCalls != 1 {
		t.Fatalf("AppendAssistantStep called %d times, want 1", store.appendCalls)
	}
	if got := store.appendTexts[0]; got != "partial reply" {
		t.Fatalf("persisted partial text = %q, want %q", got, "partial reply")
	}
	if len(store.appendReasoning[0]) != 1 {
		t.Fatalf("persisted reasoning blocks = %d, want 1", len(store.appendReasoning[0]))
	}
	if len(events) < 2 || events[len(events)-1].Kind != event.KindDone {
		t.Fatalf("expected error and terminal done events, got %+v", events)
	}
	if events[len(events)-2].Kind != event.KindError {
		t.Fatalf("expected error before done, got %+v", events)
	}
}

func TestRunner_ExtractsMemoryInBackgroundAfterDone(t *testing.T) {
	store := &fakeStore{}
	provider := &fakeProvider{events: []cometsdk.Event{
		cometsdk.TextDeltaEvent{Text: "noted"},
		cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishStop},
		cometsdk.DoneEvent{},
	}}
	mem := &fakeMemory{
		extractChanges: []memory.Change{{
			Action:  "create",
			Kind:    "preference",
			Content: "loves zhajiangmian",
			ID:      "mem-1",
		}},
	}

	r := &Runner{
		Provider: provider,
		Sessions: store,
		Memory:   mem,
		Registry: tools.NewRegistry(t.TempDir()),
	}

	events, runErr := runAndDrain(t, r, session.AgentTurn{ID: "s1", ModelID: "m"})

	if runErr != nil {
		t.Fatalf("Run returned error: %v", runErr)
	}
	if len(events) == 0 || events[len(events)-1].Kind != event.KindDone {
		t.Fatalf("expected stream to end with done, got %+v", events)
	}
	for _, ev := range events {
		if ev.Kind == event.KindMemoryUpdated {
			t.Fatalf("memory_updated should not be emitted on the turn stream, got %+v", events)
		}
	}

	deadline := time.Now().Add(2 * time.Second)
	for mem.extractCalls.Load() == 0 && time.Now().Before(deadline) {
		time.Sleep(10 * time.Millisecond)
	}
	if mem.extractCalls.Load() != 1 {
		t.Fatalf("ExtractAfterTurn called %d times, want 1", mem.extractCalls.Load())
	}
}

func TestBackgroundProgressEmitterIgnoresClosedChannel(t *testing.T) {
	ch := make(chan event.Event, 1)
	emit := backgroundProgressEmitter(ch)
	close(ch)

	emit(event.SubagentProgress("child-1", "tool", "grep"))
}

func TestBackgroundProgressEmitterForwardsWhenChannelOpen(t *testing.T) {
	ch := make(chan event.Event, 1)
	emit := backgroundProgressEmitter(ch)

	emit(event.SubagentProgress("child-1", "tool", "grep"))
	ev := <-ch
	if ev.Kind != event.KindSubagentProgress {
		t.Fatalf("event kind = %q, want %q", ev.Kind, event.KindSubagentProgress)
	}
	if ev.ProgressKind != "tool" || ev.ProgressText != "grep" {
		t.Fatalf("progress = (%q, %q), want (%q, %q)", ev.ProgressKind, ev.ProgressText, "tool", "grep")
	}
}

func TestRunner_MaxTokensWithoutToolsContinuesThenStops(t *testing.T) {
	store := &fakeStore{}
	provider := &capturingSequentialFakeProvider{sequences: [][]cometsdk.Event{
		{
			cometsdk.TextDeltaEvent{Text: "part one "},
			cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishMaxTokens, Usage: cometsdk.TokenUsage{InputTokens: 3, OutputTokens: 4096}},
			cometsdk.DoneEvent{},
		},
		{
			cometsdk.TextDeltaEvent{Text: "part two"},
			cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishStop, Usage: cometsdk.TokenUsage{InputTokens: 4, OutputTokens: 2}},
			cometsdk.DoneEvent{},
		},
	}}

	r := &Runner{
		Provider: provider,
		Sessions: store,
		Registry: tools.NewRegistry(t.TempDir()),
	}

	events, runErr := runAndDrain(t, r, session.AgentTurn{ID: "s1", ModelID: "m"})

	if runErr != nil {
		t.Fatalf("Run returned error: %v", runErr)
	}
	if provider.calls != 2 {
		t.Fatalf("Stream called %d times, want 2", provider.calls)
	}
	if store.appendCalls != 2 {
		t.Fatalf("AppendAssistantStep called %d times, want 2", store.appendCalls)
	}
	if lastMessageRole(provider.requests[0]) == cometsdk.RoleAssistant {
		t.Fatal("first step should not end on assistant prefill")
	}
	nudge := FormatOutputTruncationContinueBlock()
	if !requestContainsUserNudge(provider.requests[1], nudge) {
		t.Fatalf("continuation step missing truncation nudge:\n%#v", provider.requests[1].Messages)
	}
	if lastMessageRole(provider.requests[1]) != cometsdk.RoleUser {
		t.Fatalf("continuation last role = %q, want user", lastMessageRole(provider.requests[1]))
	}
	if strings.Contains(provider.requests[1].System, nudge) {
		t.Fatal("truncation nudge must not live only in system prompt")
	}

	var text strings.Builder
	for _, ev := range events {
		if ev.Kind == event.KindTextDelta {
			text.WriteString(ev.Delta)
		}
	}
	if got := text.String(); got != "part one part two" {
		t.Fatalf("text deltas = %q, want %q", got, "part one part two")
	}
}

func TestRunner_MaxTokensWithoutToolsStopsAfterContinuationCap(t *testing.T) {
	store := &fakeStore{}
	sequences := make([][]cometsdk.Event, 0, maxOutputTruncationContinuations+1)
	for i := 0; i < maxOutputTruncationContinuations+1; i++ {
		sequences = append(sequences, []cometsdk.Event{
			cometsdk.TextDeltaEvent{Text: "x"},
			cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishMaxTokens},
			cometsdk.DoneEvent{},
		})
	}
	provider := &sequentialFakeProvider{sequences: sequences}

	r := &Runner{
		Provider: provider,
		Sessions: store,
		Registry: tools.NewRegistry(t.TempDir()),
	}

	_, runErr := runAndDrain(t, r, session.AgentTurn{ID: "s1", ModelID: "m"})

	if runErr != nil {
		t.Fatalf("Run returned error: %v", runErr)
	}
	// Initial truncated step + safety-ceiling continuations, then stop.
	want := maxOutputTruncationContinuations + 1
	if provider.calls != want {
		t.Fatalf("Stream called %d times, want %d", provider.calls, want)
	}
	if store.appendCalls != want {
		t.Fatalf("AppendAssistantStep called %d times, want %d", store.appendCalls, want)
	}
}

func TestRunner_IncompleteToolTruncationContinuesWithNudgeThenSucceeds(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "ok.txt"), []byte("ok"), 0o644); err != nil {
		t.Fatalf("write ok.txt: %v", err)
	}
	store := &fakeStore{}
	provider := &capturingSequentialFakeProvider{sequences: [][]cometsdk.Event{
		{
			cometsdk.ToolCallStartEvent{ID: "tc-trunc", Name: "write_file"},
			cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishMaxTokens},
			cometsdk.DoneEvent{},
		},
		{
			cometsdk.ToolCallStartEvent{ID: "tc-ok", Name: "write_file"},
			cometsdk.ToolCallDoneEvent{ID: "tc-ok", Name: "write_file", Input: json.RawMessage(`{"path":"ok.txt","content":"ok"}`)},
			cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishToolUse},
			cometsdk.DoneEvent{},
		},
		{
			cometsdk.TextDeltaEvent{Text: "done"},
			cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishStop},
			cometsdk.DoneEvent{},
		},
	}}

	r := &Runner{
		Provider: provider,
		Sessions: store,
		Registry: tools.NewRegistry(dir),
	}

	events, runErr := runAndDrain(t, r, session.AgentTurn{ID: "s1", ModelID: "m"})
	if runErr != nil {
		t.Fatalf("Run returned error: %v", runErr)
	}
	if provider.calls != 3 {
		t.Fatalf("Stream called %d times, want 3", provider.calls)
	}
	if store.toolResults < 1 {
		t.Fatalf("toolResults = %d, want at least 1 cancelled stub", store.toolResults)
	}
	nudge := FormatIncompleteToolTruncationContinueBlock()
	if !requestContainsUserNudge(provider.requests[1], nudge) {
		t.Fatalf("step 2 missing incomplete-tool nudge:\n%#v", provider.requests[1].Messages)
	}
	if requestContainsUserNudge(provider.requests[1], FormatOutputTruncationContinueBlock()) {
		t.Fatal("text truncation nudge must not appear on incomplete-tool continue")
	}
	var sawToolResultErr bool
	for _, ev := range events {
		if ev.Kind == event.KindToolResult && ev.ToolErr != "" {
			sawToolResultErr = true
			if !strings.Contains(ev.ToolErr, "output token limit") {
				t.Fatalf("tool result error = %q", ev.ToolErr)
			}
		}
	}
	if !sawToolResultErr {
		t.Fatal("expected SSE tool_result error for truncated tool start")
	}
}

func TestRunner_IncompleteToolTruncationStopsAfterCap(t *testing.T) {
	store := &fakeStore{}
	sequences := make([][]cometsdk.Event, 0, maxIncompleteToolTruncationContinuations+1)
	for i := 0; i < maxIncompleteToolTruncationContinuations+1; i++ {
		sequences = append(sequences, []cometsdk.Event{
			cometsdk.ToolCallStartEvent{ID: fmt.Sprintf("tc-%d", i+1), Name: "write_file"},
			cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishMaxTokens},
			cometsdk.DoneEvent{},
		})
	}
	provider := &sequentialFakeProvider{sequences: sequences}

	r := &Runner{
		Provider: provider,
		Sessions: store,
		Registry: tools.NewRegistry(t.TempDir()),
	}

	_, runErr := runAndDrain(t, r, session.AgentTurn{ID: "s1", ModelID: "m"})
	if runErr != nil {
		t.Fatalf("Run returned error: %v", runErr)
	}
	// Initial incomplete call plus dedicated continues, then stop. Do not fall
	// through into prose continuation or the same truncated tool call loops.
	want := maxIncompleteToolTruncationContinuations + 1
	if provider.calls != want {
		t.Fatalf("Stream called %d times, want %d", provider.calls, want)
	}
	if store.toolResults != want {
		t.Fatalf("toolResults = %d, want %d cancelled stubs", store.toolResults, want)
	}
}

func TestRunner_TextTruncationCapDoesNotBlockIncompleteToolContinue(t *testing.T) {
	store := &fakeStore{}
	provider := &capturingSequentialFakeProvider{sequences: [][]cometsdk.Event{
		{
			cometsdk.TextDeltaEvent{Text: "essay1"},
			cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishMaxTokens},
			cometsdk.DoneEvent{},
		},
		{
			cometsdk.TextDeltaEvent{Text: "essay2"},
			cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishMaxTokens},
			cometsdk.DoneEvent{},
		},
		{
			cometsdk.ToolCallStartEvent{ID: "tc-trunc", Name: "write_file"},
			cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishMaxTokens},
			cometsdk.DoneEvent{},
		},
		{
			cometsdk.TextDeltaEvent{Text: "recovered"},
			cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishStop},
			cometsdk.DoneEvent{},
		},
	}}

	r := &Runner{
		Provider: provider,
		Sessions: store,
		Registry: tools.NewRegistry(t.TempDir()),
	}

	_, runErr := runAndDrain(t, r, session.AgentTurn{ID: "s1", ModelID: "m"})
	if runErr != nil {
		t.Fatalf("Run returned error: %v", runErr)
	}
	// 2 text truncation continues burn the text budget; incomplete-tool continue is separate.
	if provider.calls != 4 {
		t.Fatalf("Stream called %d times, want 4", provider.calls)
	}
	nudge := FormatIncompleteToolTruncationContinueBlock()
	if !requestContainsUserNudge(provider.requests[3], nudge) {
		t.Fatalf("step 4 missing incomplete-tool nudge after text truncation cap:\n%#v", provider.requests[3].Messages)
	}
}

func TestRunner_DoesNotCompactForHistoryOutsideActivePrompt(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "small.txt"), []byte("small result"), 0o644); err != nil {
		t.Fatalf("write small.txt: %v", err)
	}

	rows := make([]db.Message, 0, 11)
	allHistory := make([]cometsdk.Message, 0, 11)
	for i := 0; i < 11; i++ {
		id := fmt.Sprintf("u%d", i+1)
		text := fmt.Sprintf("small prior user turn %d", i+1)
		rows = append(rows, db.Message{ID: id, Role: "user", Content: text})
		allHistory = append(allHistory, cometsdk.Message{
			Role:    cometsdk.RoleUser,
			Content: []cometsdk.Block{cometsdk.TextBlock{Text: text}},
		})
	}
	store := &fakeStore{
		history:          allHistory,
		allHistory:       allHistory,
		rows:             rows,
		inflateAfterTool: true,
	}
	provider := &capturingSequentialFakeProvider{sequences: [][]cometsdk.Event{
		toolStep("tc1", "read_file", `{"path":"small.txt"}`),
		{
			cometsdk.TextDeltaEvent{Text: "summary after tool"},
			cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishStop},
			cometsdk.DoneEvent{},
		},
		{
			cometsdk.TextDeltaEvent{Text: "final answer"},
			cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishStop},
			cometsdk.DoneEvent{},
		},
	}}

	r := &Runner{
		Provider:  provider,
		Sessions:  store,
		Registry:  tools.NewRegistry(dir),
		Compactor: &ContextCompactor{Sessions: store},
	}

	events, runErr := runAndDrain(t, r, session.AgentTurn{ID: "s1", ModelID: "m"})

	if runErr != nil {
		t.Fatalf("Run returned error: %v", runErr)
	}
	if store.compactCalls != 0 {
		t.Fatalf("UpdateContextSummary called %d times, want 0", store.compactCalls)
	}
	if provider.calls != 2 {
		t.Fatalf("Stream called %d times, want 2", provider.calls)
	}
	if len(provider.requests) != 2 {
		t.Fatalf("captured %d requests, want 2", len(provider.requests))
	}
	if strings.Contains(provider.requests[1].System, "Earlier conversation summary") {
		t.Fatalf("second request unexpectedly included a summary:\n%s", provider.requests[1].System)
	}
	budgets := contextBudgetEvents(events)
	if len(budgets) == 0 {
		t.Fatal("expected at least one context_budget event")
	}
	for _, ev := range budgets {
		if ev.BudgetCompacted {
			t.Fatalf("unexpected compacted budget event: %+v", ev)
		}
		if ev.BudgetAvailable <= 0 || ev.BudgetContextWindow <= 0 {
			t.Fatalf("invalid budget ceiling: available=%d window=%d", ev.BudgetAvailable, ev.BudgetContextWindow)
		}
	}
}

func contextBudgetEvents(events []event.Event) []event.Event {
	out := make([]event.Event, 0)
	for _, ev := range events {
		if ev.Kind == event.KindContextBudget {
			out = append(out, ev)
		}
	}
	return out
}

func TestRunner_EmitsContextBudgetAndDropsAfterCompaction(t *testing.T) {
	rows := make([]db.Message, 0, 12)
	history := make([]cometsdk.Message, 0, 12)
	big := strings.Repeat("x", 60_000) // ~15k tokens each; 10 turns >> 128k-2k available
	for i := 0; i < 12; i++ {
		id := fmt.Sprintf("u%d", i+1)
		text := big + fmt.Sprintf(" turn-%d", i+1)
		rows = append(rows, db.Message{ID: id, Role: "user", Content: text})
		history = append(history, cometsdk.Message{
			Role:    cometsdk.RoleUser,
			Content: []cometsdk.Block{cometsdk.TextBlock{Text: text}},
		})
	}
	store := &compactingFakeStore{fakeStore: fakeStore{history: history, rows: rows}}
	provider := &sequentialFakeProvider{sequences: [][]cometsdk.Event{
		// MaybeCompact summarize call
		{
			cometsdk.TextDeltaEvent{Text: "Goals: keep going.\nPending: reply."},
			cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishStop},
			cometsdk.DoneEvent{},
		},
		// Agent reply after compaction
		{
			cometsdk.TextDeltaEvent{Text: "ok"},
			cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishStop},
			cometsdk.DoneEvent{},
		},
	}}

	compactor := &ContextCompactor{Sessions: store, Config: &config.Config{}}
	r := &Runner{
		Provider:  provider,
		Sessions:  store,
		Registry:  tools.NewRegistry(t.TempDir()),
		Compactor: compactor,
	}

	events, runErr := runAndDrain(t, r, session.AgentTurn{ID: "s1", ModelID: "m"})
	if runErr != nil {
		t.Fatalf("Run returned error: %v", runErr)
	}
	if store.compactCalls != 1 {
		t.Fatalf("UpdateContextSummary called %d times, want 1", store.compactCalls)
	}
	budgets := contextBudgetEvents(events)
	if len(budgets) < 2 {
		t.Fatalf("got %d context_budget events, want >= 2", len(budgets))
	}
	pre := budgets[0]
	post := budgets[len(budgets)-1]
	if pre.BudgetCompacted {
		t.Fatal("first budget event should not be marked compacted")
	}
	if !post.BudgetCompacted {
		t.Fatal("last budget event should be marked compacted")
	}
	if post.BudgetEstimated >= pre.BudgetEstimated {
		t.Fatalf("post-compact estimated %d should be lower than pre %d", post.BudgetEstimated, pre.BudgetEstimated)
	}
}

// compactingFakeStore trims BuildSDKMessages after compaction so the post-compact
// budget estimate reflects the active prompt window.
type compactingFakeStore struct {
	fakeStore
}

func (f *compactingFakeStore) BuildSDKMessages(ctx context.Context, sessionID string) ([]cometsdk.Message, error) {
	if f.compactedUntil == "" {
		return f.fakeStore.BuildSDKMessages(ctx, sessionID)
	}
	start := 0
	for i, row := range f.rows {
		if row.ID == f.compactedUntil {
			start = i + 1
			break
		}
	}
	if start >= len(f.history) {
		return nil, nil
	}
	out := make([]cometsdk.Message, len(f.history[start:]))
	copy(out, f.history[start:])
	return out, nil
}

func (f *compactingFakeStore) UpdateContextSummary(ctx context.Context, sessionID, summary, untilMessageID string) error {
	if err := f.fakeStore.UpdateContextSummary(ctx, sessionID, summary, untilMessageID); err != nil {
		return err
	}
	// Align in-memory history with post-compact active window.
	start := 0
	for i, row := range f.rows {
		if row.ID == untilMessageID {
			start = i + 1
			break
		}
	}
	if start < len(f.history) {
		trimmed := make([]cometsdk.Message, len(f.history[start:]))
		copy(trimmed, f.history[start:])
		f.history = trimmed
		f.rows = append([]db.Message(nil), f.rows[start:]...)
	} else {
		f.history = nil
		f.rows = nil
	}
	return nil
}

func TestRunner_EmitsContextBudget(t *testing.T) {
	store := &fakeStore{history: []cometsdk.Message{{
		Role:    cometsdk.RoleUser,
		Content: []cometsdk.Block{cometsdk.TextBlock{Text: "hello"}},
	}}}
	provider := &fakeProvider{events: []cometsdk.Event{
		cometsdk.TextDeltaEvent{Text: "hi"},
		cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishStop},
		cometsdk.DoneEvent{},
	}}
	r := &Runner{
		Provider:  provider,
		Sessions:  store,
		Registry:  tools.NewRegistry(t.TempDir()),
		Compactor: &ContextCompactor{Sessions: store},
	}
	events, runErr := runAndDrain(t, r, session.AgentTurn{ID: "s1", ModelID: "m"})
	if runErr != nil {
		t.Fatalf("Run returned error: %v", runErr)
	}
	budgets := contextBudgetEvents(events)
	if len(budgets) != 1 {
		t.Fatalf("got %d context_budget events, want 1", len(budgets))
	}
	if budgets[0].BudgetEstimated <= 0 {
		t.Fatalf("estimated=%d, want > 0", budgets[0].BudgetEstimated)
	}
	if budgets[0].BudgetAvailable != 128_000-OutputTokenMax {
		t.Fatalf("available=%d, want %d", budgets[0].BudgetAvailable, 128_000-OutputTokenMax)
	}
}

func TestRunner_SkipsMemoryRetrievalForLowValueTurn(t *testing.T) {
	store := &fakeStore{history: []cometsdk.Message{{
		Role:    cometsdk.RoleUser,
		Content: []cometsdk.Block{cometsdk.TextBlock{Text: "hihi"}},
	}}}
	mem := &fakeMemory{}
	provider := &fakeProvider{events: []cometsdk.Event{
		cometsdk.TextDeltaEvent{Text: "hi"},
		cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishStop},
		cometsdk.DoneEvent{},
	}}

	r := &Runner{Provider: provider, Sessions: store, Memory: mem, Registry: tools.NewRegistry(t.TempDir())}
	_, runErr := runAndDrain(t, r, session.AgentTurn{ID: "s1", ModelID: "m"})

	if runErr != nil {
		t.Fatalf("Run returned error: %v", runErr)
	}
	if mem.retrieveCalls != 0 {
		t.Fatalf("RetrieveForTurn called %d times, want 0", mem.retrieveCalls)
	}
	if mem.baselineCalls != 0 {
		t.Fatalf("BaselinePreferences called %d times, want 0", mem.baselineCalls)
	}
	if mem.outcomeCalls != 0 {
		t.Fatalf("RecentTaskOutcomes called %d times, want 0", mem.outcomeCalls)
	}
}

func TestRunner_RetrievesMemoryForSubstantiveTurn(t *testing.T) {
	store := &fakeStore{history: []cometsdk.Message{{
		Role:    cometsdk.RoleUser,
		Content: []cometsdk.Block{cometsdk.TextBlock{Text: "remember my preferred model"}},
	}}}
	mem := &fakeMemory{}
	provider := &fakeProvider{events: []cometsdk.Event{
		cometsdk.TextDeltaEvent{Text: "ok"},
		cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishStop},
		cometsdk.DoneEvent{},
	}}

	r := &Runner{Provider: provider, Sessions: store, Memory: mem, Registry: tools.NewRegistry(t.TempDir())}
	_, runErr := runAndDrain(t, r, session.AgentTurn{ID: "s1", ModelID: "m"})

	if runErr != nil {
		t.Fatalf("Run returned error: %v", runErr)
	}
	if mem.retrieveCalls != 1 {
		t.Fatalf("RetrieveForTurn called %d times, want 1", mem.retrieveCalls)
	}
	if mem.baselineCalls != 0 {
		t.Fatalf("BaselinePreferences called %d times, want 0", mem.baselineCalls)
	}
	if mem.outcomeCalls != 0 {
		t.Fatalf("RecentTaskOutcomes called %d times, want 0", mem.outcomeCalls)
	}
}

func TestRunner_MemoryRetrievalTimeoutDoesNotEmitError(t *testing.T) {
	store := &fakeStore{history: []cometsdk.Message{{
		Role:    cometsdk.RoleUser,
		Content: []cometsdk.Block{cometsdk.TextBlock{Text: "remember my preferred model"}},
	}}}
	mem := &fakeMemory{waitForCancel: true}
	provider := &fakeProvider{events: []cometsdk.Event{
		cometsdk.TextDeltaEvent{Text: "ok"},
		cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishStop},
		cometsdk.DoneEvent{},
	}}

	r := &Runner{
		Provider:               provider,
		Sessions:               store,
		Memory:                 mem,
		Registry:               tools.NewRegistry(t.TempDir()),
		MemoryRetrievalTimeout: 10 * time.Millisecond,
	}
	events, runErr := runAndDrain(t, r, session.AgentTurn{ID: "s1", ModelID: "m"})

	if runErr != nil {
		t.Fatalf("Run returned error: %v", runErr)
	}
	if mem.retrieveCalls != 1 {
		t.Fatalf("RetrieveForTurn called %d times, want 1", mem.retrieveCalls)
	}
	if mem.baselineCalls != 0 {
		t.Fatalf("BaselinePreferences called %d times, want 0", mem.baselineCalls)
	}
	if mem.outcomeCalls != 0 {
		t.Fatalf("RecentTaskOutcomes called %d times, want 0", mem.outcomeCalls)
	}
	for _, ev := range events {
		if ev.Kind == event.KindError {
			t.Fatalf("timeout should not emit error event: %+v", ev)
		}
	}
}

func TestRunner_InjectsPreferencesWhenSemanticRetrievalTimesOut(t *testing.T) {
	store := &fakeStore{history: []cometsdk.Message{{
		Role:    cometsdk.RoleUser,
		Content: []cometsdk.Block{cometsdk.TextBlock{Text: "help me implement this"}},
	}}}
	mem := &fakeMemory{
		waitForCancel: true,
		preferences: []memory.ScoredMemory{{Record: memory.Record{
			ID: "pref1", Kind: "preference", Content: "User prefers Traditional Chinese replies.",
		}}},
	}
	provider := &fakeProvider{events: []cometsdk.Event{
		cometsdk.TextDeltaEvent{Text: "ok"},
		cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishStop},
		cometsdk.DoneEvent{},
	}}

	r := &Runner{
		Provider:               provider,
		Sessions:               store,
		Memory:                 mem,
		Registry:               tools.NewRegistry(t.TempDir()),
		MemoryRetrievalTimeout: 10 * time.Millisecond,
	}
	_, runErr := runAndDrain(t, r, session.AgentTurn{ID: "s1", ModelID: "m"})

	if runErr != nil {
		t.Fatalf("Run returned error: %v", runErr)
	}
	if mem.baselineCalls != 0 || mem.outcomeCalls != 0 || mem.retrieveCalls != 1 {
		t.Fatalf("baseline=%d outcomes=%d retrieve=%d, want 0/0/1", mem.baselineCalls, mem.outcomeCalls, mem.retrieveCalls)
	}
}

func TestRunner_InjectsRecentTaskOutcomes(t *testing.T) {
	store := &fakeStore{history: []cometsdk.Message{{
		Role:    cometsdk.RoleUser,
		Content: []cometsdk.Block{cometsdk.TextBlock{Text: "what have you worked on recently?"}},
	}}}
	mem := &fakeMemory{
		preferences: []memory.ScoredMemory{{Record: memory.Record{
			ID: "pref-1", Kind: "preference", Content: "User prefers concise answers.",
		}}},
		outcomes: []memory.ScoredMemory{{Record: memory.Record{
			ID: "task-1", Kind: "task_outcome", Content: "Completed the autonomous jobs retry policy.",
		}}},
		relevant: []memory.ScoredMemory{
			{Record: memory.Record{ID: "fact-1", Kind: "fact", Content: "The runtime uses SQLite."}},
			{Record: memory.Record{ID: "pref-1", Kind: "preference", Content: "User prefers concise answers."}},
		},
	}
	provider := &capturingSequentialFakeProvider{sequences: [][]cometsdk.Event{{
		cometsdk.TextDeltaEvent{Text: "ok"},
		cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishStop},
		cometsdk.DoneEvent{},
	}}}

	r := &Runner{Provider: provider, Sessions: store, Memory: mem, Registry: tools.NewRegistry(t.TempDir())}
	events, runErr := runAndDrain(t, r, session.AgentTurn{ID: "s1", ModelID: "m"})

	if runErr != nil {
		t.Fatalf("Run returned error: %v", runErr)
	}
	if mem.outcomeCalls != 0 {
		t.Fatalf("RecentTaskOutcomes called %d times, want 0", mem.outcomeCalls)
	}
	if len(provider.requests) != 1 {
		t.Fatalf("captured %d requests, want 1", len(provider.requests))
	}
	system := provider.requests[0].System
	if !strings.Contains(system, "## Relevant task outcomes") || !strings.Contains(system, "Completed the autonomous jobs retry policy.") {
		t.Fatalf("system prompt missing task outcome recall: %q", system)
	}
	if !strings.Contains(system, "may be stale") || !strings.Contains(system, "Context sources:") {
		t.Fatalf("system prompt missing context precedence: %q", system)
	}
	var injected []event.MemoryWire
	for _, ev := range events {
		if ev.Kind == event.KindMemoryInjected {
			injected = ev.Memories
			break
		}
	}
	if len(injected) != 3 {
		t.Fatalf("memory event has %d items, want preference + outcome + fact", len(injected))
	}
	if injected[0].Kind != "preference" || injected[1].Kind != "task_outcome" || injected[2].Kind != "fact" {
		t.Fatalf("memory event kinds = %q, %q, %q", injected[0].Kind, injected[1].Kind, injected[2].Kind)
	}
}

type fakeOngoingJobLookup struct {
	job jobs.Job
	ok  bool
}

func (f *fakeOngoingJobLookup) JobForSession(ctx context.Context, sessionID string) (jobs.Job, bool, error) {
	return f.job, f.ok, nil
}

// capturingSequentialFakeProvider records each outbound LLM request.
type capturingSequentialFakeProvider struct {
	sequences [][]cometsdk.Event
	requests  []*cometsdk.Request
	calls     int
}

func (p *capturingSequentialFakeProvider) ID() string { return "fake-capture" }

func (p *capturingSequentialFakeProvider) Stream(ctx context.Context, req *cometsdk.Request) (<-chan cometsdk.Event, error) {
	p.requests = append(p.requests, req)
	idx := p.calls
	p.calls++
	if idx >= len(p.sequences) {
		idx = len(p.sequences) - 1
	}
	events := p.sequences[idx]
	ch := make(chan cometsdk.Event, len(events))
	for _, ev := range events {
		ch <- ev
	}
	close(ch)
	return ch, nil
}

func requestContainsUserNudge(req *cometsdk.Request, nudge string) bool {
	if req == nil || nudge == "" {
		return false
	}
	for _, msg := range req.Messages {
		if msg.Role != cometsdk.RoleUser {
			continue
		}
		for _, b := range msg.Content {
			if tb, ok := b.(cometsdk.TextBlock); ok && strings.Contains(tb.Text, nudge) {
				return true
			}
		}
	}
	return false
}

func lastMessageRole(req *cometsdk.Request) cometsdk.Role {
	if req == nil || len(req.Messages) == 0 {
		return ""
	}
	return req.Messages[len(req.Messages)-1].Role
}

func toolStep(toolID, name, input string) []cometsdk.Event {
	return []cometsdk.Event{
		cometsdk.ToolCallDoneEvent{ID: toolID, Name: name, Input: json.RawMessage(input)},
		cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishToolUse},
		cometsdk.DoneEvent{},
	}
}

func TestRunner_BlocksRepeatedIdenticalToolCalls(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "hello.txt"), []byte("world"), 0o644); err != nil {
		t.Fatalf("write hello.txt: %v", err)
	}
	store := &fakeStore{}
	provider := &capturingSequentialFakeProvider{sequences: [][]cometsdk.Event{
		toolStep("tc1", "read_file", `{"path":"hello.txt"}`),
		toolStep("tc2", "read_file", `{"path":"hello.txt"}`),
		toolStep("tc3", "read_file", `{"path":"hello.txt"}`),
		{
			cometsdk.TextDeltaEvent{Text: "stopped repeating"},
			cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishStop},
			cometsdk.DoneEvent{},
		},
	}}
	events, runErr := runAndDrain(t, &Runner{
		Provider: provider,
		Sessions: store,
		Registry: tools.NewRegistry(dir),
		MaxSteps: 10,
	}, session.AgentTurn{ID: "s-doom", ModelID: "m"})
	if runErr != nil {
		t.Fatalf("Run returned error: %v", runErr)
	}
	if provider.calls != 4 {
		t.Fatalf("Stream called %d times, want 4 (3 tool steps + halt)", provider.calls)
	}
	if len(provider.requests[3].Tools) != 0 {
		t.Fatalf("halt request tools = %#v, want none", provider.requests[3].Tools)
	}
	if !requestContainsUserNudge(provider.requests[3], FormatDoomLoopStopBlock()) {
		t.Fatalf("halt request missing doom-loop nudge:\n%#v", provider.requests[3].Messages)
	}
	var blocked int
	for _, ev := range events {
		if ev.Kind == event.KindToolResult && strings.Contains(ev.ToolErr, "doom loop") {
			blocked++
		}
	}
	if blocked != 1 {
		t.Fatalf("blocked tool results = %d, want 1", blocked)
	}
	if store.toolResults != 3 {
		t.Fatalf("tool results persisted = %d, want 3", store.toolResults)
	}
}

func TestRunner_JobProgressNudgeInjectedAfterTools(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "hello.txt"), []byte("world"), 0o644); err != nil {
		t.Fatalf("write hello.txt: %v", err)
	}
	if err := os.WriteFile(filepath.Join(dir, "hello2.txt"), []byte("world2"), 0o644); err != nil {
		t.Fatalf("write hello2.txt: %v", err)
	}
	if err := os.WriteFile(filepath.Join(dir, "hello3.txt"), []byte("world3"), 0o644); err != nil {
		t.Fatalf("write hello3.txt: %v", err)
	}

	// After the progress nudge step, the job completion gate refuses two more
	// text-only stops before allowing the turn to end.
	textStop := []cometsdk.Event{
		cometsdk.TextDeltaEvent{Text: "done"},
		cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishStop},
		cometsdk.DoneEvent{},
	}
	provider := &capturingSequentialFakeProvider{sequences: [][]cometsdk.Event{
		toolStep("tc1", "read_file", `{"path":"hello.txt"}`),
		toolStep("tc2", "read_file", `{"path":"hello2.txt"}`),
		toolStep("tc3", "read_file", `{"path":"hello3.txt"}`),
		textStop,
		textStop,
		textStop,
	}}

	r := &Runner{
		Provider: provider,
		Sessions: &fakeStore{},
		Registry: tools.NewRegistry(dir),
		Jobs: &fakeOngoingJobLookup{
			ok:  true,
			job: jobs.Job{ID: "job-1", Status: jobs.StatusOngoing},
		},
	}

	_, runErr := runAndDrain(t, r, session.AgentTurn{ID: "s1", ModelID: "m"})

	if runErr != nil {
		t.Fatalf("Run returned error: %v", runErr)
	}
	// 3 tool steps + 1 progress-nudged stop + 2 completion-gate steps
	if provider.calls != 6 {
		t.Fatalf("Stream called %d times, want 6", provider.calls)
	}
	if len(provider.requests) < 6 {
		t.Fatalf("captured %d requests, want 6", len(provider.requests))
	}

	nudge := FormatJobProgressNudgeBlock("job-1")
	if !requestContainsUserNudge(provider.requests[3], nudge) {
		t.Fatalf("step 4 messages missing nudge block:\n%#v", provider.requests[3].Messages)
	}
	if lastMessageRole(provider.requests[3]) != cometsdk.RoleUser {
		t.Fatalf("step 4 last role = %q, want user", lastMessageRole(provider.requests[3]))
	}
	for i := 0; i < 3; i++ {
		if requestContainsUserNudge(provider.requests[i], nudge) {
			t.Fatalf("step %d messages should not include nudge yet", i+1)
		}
	}
	gate := FormatJobCompletionGateBlock("job-1")
	if !requestContainsUserNudge(provider.requests[4], gate) {
		t.Fatalf("step 5 messages missing completion gate:\n%#v", provider.requests[4].Messages)
	}
	if lastMessageRole(provider.requests[4]) != cometsdk.RoleUser {
		t.Fatalf("step 5 last role = %q, want user", lastMessageRole(provider.requests[4]))
	}
	if !requestContainsUserNudge(provider.requests[5], gate) {
		t.Fatalf("step 6 messages missing completion gate:\n%#v", provider.requests[5].Messages)
	}
}

func TestRunner_JobCompletionGateForcesTerminalToolPath(t *testing.T) {
	dir := t.TempDir()
	provider := &capturingSequentialFakeProvider{sequences: [][]cometsdk.Event{
		{
			cometsdk.TextDeltaEvent{Text: "I finished the work."},
			cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishStop},
			cometsdk.DoneEvent{},
		},
		{
			cometsdk.TextDeltaEvent{Text: "still done"},
			cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishStop},
			cometsdk.DoneEvent{},
		},
		{
			cometsdk.TextDeltaEvent{Text: "really done"},
			cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishStop},
			cometsdk.DoneEvent{},
		},
	}}

	r := &Runner{
		Provider: provider,
		Sessions: &fakeStore{},
		Registry: tools.NewRegistry(dir),
		Jobs: &fakeOngoingJobLookup{
			ok:  true,
			job: jobs.Job{ID: "job-gate", Status: jobs.StatusOngoing},
		},
		MaxSteps: 10,
	}

	_, runErr := runAndDrain(t, r, session.AgentTurn{ID: "s-gate", ModelID: "m"})
	if runErr != nil {
		t.Fatalf("Run returned error: %v", runErr)
	}
	// First stop is gated twice, third stop ends the turn.
	if provider.calls != 3 {
		t.Fatalf("Stream called %d times, want 3", provider.calls)
	}
	gate := FormatJobCompletionGateBlock("job-gate")
	if requestContainsUserNudge(provider.requests[0], gate) {
		t.Fatal("first step should not include completion gate")
	}
	if !requestContainsUserNudge(provider.requests[1], gate) {
		t.Fatalf("second step missing gate:\n%#v", provider.requests[1].Messages)
	}
	if lastMessageRole(provider.requests[1]) != cometsdk.RoleUser {
		t.Fatalf("second step last role = %q, want user", lastMessageRole(provider.requests[1]))
	}
	if !requestContainsUserNudge(provider.requests[2], gate) {
		t.Fatalf("third step missing gate:\n%#v", provider.requests[2].Messages)
	}
}

func TestRunner_JobCompletionGateSkippedWithoutOngoingJob(t *testing.T) {
	dir := t.TempDir()
	provider := &capturingSequentialFakeProvider{sequences: [][]cometsdk.Event{
		{
			cometsdk.TextDeltaEvent{Text: "hello"},
			cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishStop},
			cometsdk.DoneEvent{},
		},
	}}

	r := &Runner{
		Provider: provider,
		Sessions: &fakeStore{},
		Registry: tools.NewRegistry(dir),
		Jobs:     &fakeOngoingJobLookup{ok: false},
	}

	_, runErr := runAndDrain(t, r, session.AgentTurn{ID: "s-plain", ModelID: "m"})
	if runErr != nil {
		t.Fatalf("Run returned error: %v", runErr)
	}
	if provider.calls != 1 {
		t.Fatalf("Stream called %d times, want 1 (no gate without job)", provider.calls)
	}
}

func TestRunner_SubagentWaitNudgeInjectedWhileChildrenActive(t *testing.T) {
	dir := t.TempDir()
	provider := &capturingSequentialFakeProvider{sequences: [][]cometsdk.Event{
		toolStep("tc1", "spawn_general_agent", `{"task":"say hello"}`),
		{
			cometsdk.TextDeltaEvent{Text: "done"},
			cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishStop},
			cometsdk.DoneEvent{},
		},
	}}

	orch := subagent.NewOrchestrator(5)
	_, cancel := context.WithCancel(context.Background())
	defer cancel()
	if err := orch.Register("s1", "child-1", subagent.KindGeneral, cancel); err != nil {
		t.Fatalf("Register() error = %v", err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 50*time.Millisecond)
	defer cancel()

	r := &Runner{
		Provider:             provider,
		Sessions:             &fakeStore{},
		Registry:             tools.NewRegistry(dir),
		SubagentOrchestrator: orch,
		MaxSteps:             2,
	}

	_, runErr := runAndDrainWithContext(t, ctx, r, session.AgentTurn{ID: "s1", ModelID: "m"})

	if runErr == nil {
		t.Fatal("expected run to stop when wait context times out while subagent is still active")
	}
	if provider.calls != 2 {
		t.Fatalf("Stream called %d times, want 2", provider.calls)
	}
	if len(provider.requests) < 2 {
		t.Fatalf("captured %d requests, want 2", len(provider.requests))
	}

	waitBlock := FormatWaitForSubagentsBlock()
	if requestContainsUserNudge(provider.requests[0], waitBlock) {
		t.Fatalf("step 1 messages should not include wait block:\n%#v", provider.requests[0].Messages)
	}
	if !requestContainsUserNudge(provider.requests[1], waitBlock) {
		t.Fatalf("step 2 messages missing wait block:\n%#v", provider.requests[1].Messages)
	}
	if lastMessageRole(provider.requests[1]) != cometsdk.RoleUser {
		t.Fatalf("step 2 last role = %q, want user", lastMessageRole(provider.requests[1]))
	}
	if !strings.Contains(runErr.Error(), context.DeadlineExceeded.Error()) {
		t.Fatalf("runErr = %v, want %v", runErr, context.DeadlineExceeded)
	}
	if got := orch.ActiveCount("s1"); got != 1 {
		t.Fatalf("ActiveCount() = %d, want 1", got)
	}
}

func TestRunner_AutoCollectsActiveSubagentResultsBeforeFinishing(t *testing.T) {
	provider := &capturingSequentialFakeProvider{sequences: [][]cometsdk.Event{
		toolStep("tc1", "spawn_general_agent", `{"task":"say hello"}`),
		{
			cometsdk.TextDeltaEvent{Text: "final synthesis"},
			cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishStop},
			cometsdk.DoneEvent{},
		},
	}}

	orch := subagent.NewOrchestrator(5)
	_, cancel := context.WithCancel(context.Background())
	defer cancel()
	if err := orch.Register("s1", "child-1", subagent.KindGeneral, cancel); err != nil {
		t.Fatalf("Register() error = %v", err)
	}
	// Finish the child before the turn reaches its stop check. A short sleep
	// lost this race under -race: Complete removed the child, ActiveCount was
	// already 0, and the runner ended without a synthesis step.
	orch.Complete("child-1", subagent.Result{
		ChildSessionID: "child-1",
		Kind:           subagent.KindGeneral,
		Status:         "completed",
		Summary:        "said hello",
	})

	r := &Runner{
		Provider:             provider,
		Sessions:             &fakeStore{},
		Registry:             tools.NewRegistry(t.TempDir()),
		SubagentOrchestrator: orch,
		MaxSteps:             3,
	}

	events, runErr := runAndDrain(t, r, session.AgentTurn{ID: "s1", ModelID: "m"})

	if runErr != nil {
		t.Fatalf("Run returned error: %v", runErr)
	}
	if provider.calls != 3 {
		t.Fatalf("Stream called %d times, want 3", provider.calls)
	}
	if len(provider.requests) < 3 {
		t.Fatalf("captured %d requests, want 3", len(provider.requests))
	}

	collectedBlock := FormatCollectedSubagentResultsBlock("child_session_id: child-1\nkind: general\nstatus: completed\n\nsaid hello")
	if !requestContainsUserNudge(provider.requests[2], collectedBlock) {
		t.Fatalf("step 3 messages missing collected subagent results:\n%#v", provider.requests[2].Messages)
	}
	if lastMessageRole(provider.requests[2]) != cometsdk.RoleUser {
		t.Fatalf("step 3 last role = %q, want user", lastMessageRole(provider.requests[2]))
	}
	if got := orch.ActiveCount("s1"); got != 0 {
		t.Fatalf("ActiveCount() = %d, want 0", got)
	}
	if len(events) == 0 || events[len(events)-1].Kind != event.KindDone {
		t.Fatalf("expected final event to be done, got %+v", events)
	}
}

func TestUserFacingAgentError(t *testing.T) {
	t.Parallel()
	if got := userFacingAgentError(context.Canceled); !strings.Contains(got, "interrupted") {
		t.Fatalf("canceled = %q", got)
	}
	if got := userFacingAgentError(fmt.Errorf("openai: context canceled")); !strings.Contains(got, "interrupted") {
		t.Fatalf("wrapped canceled = %q", got)
	}
	if got := userFacingAgentError(context.DeadlineExceeded); got != timeoutContinueHint {
		t.Fatalf("deadline = %q", got)
	}
	if got := userFacingAgentError(fmt.Errorf("provider exploded")); got != "provider exploded" {
		t.Fatalf("passthrough = %q", got)
	}
	if got := userFacingAgentError(errDroppedProviderStream); !strings.Contains(got, "before a response") {
		t.Fatalf("dropped stream = %q", got)
	}
}

func TestRunner_RecoversPartialStreamOnceWithoutPersistingFirstAttempt(t *testing.T) {
	provider := &sequentialFakeProvider{sequences: [][]cometsdk.Event{
		{
			cometsdk.TextDeltaEvent{Text: "partial"},
			cometsdk.ErrorEvent{Err: &cometsdk.StreamError{ProviderID: "fake", Cause: io.ErrUnexpectedEOF}},
		},
		{
			cometsdk.TextDeltaEvent{Text: "complete"},
			cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishStop},
			cometsdk.DoneEvent{},
		},
	}}
	store := &fakeStore{}
	r := &Runner{Provider: provider, Sessions: store, Registry: tools.NewRegistry(t.TempDir()), StreamRecoveryBackoff: time.Millisecond}

	events, err := runAndDrain(t, r, session.AgentTurn{ID: "s-recover", ModelID: "m"})
	if err != nil {
		t.Fatalf("Run returned error: %v", err)
	}
	if provider.calls != 2 {
		t.Fatalf("Stream called %d times, want 2", provider.calls)
	}
	if store.appendCalls != 1 || len(store.appendTexts) != 1 || store.appendTexts[0] != "complete" {
		t.Fatalf("assistant persistence = calls=%d texts=%q, want one complete result", store.appendCalls, store.appendTexts)
	}
	var recoverEvent *event.Event
	for i := range events {
		if events[i].Kind == event.KindTurnRecover {
			recoverEvent = &events[i]
		}
	}
	if recoverEvent == nil || recoverEvent.TextChars != len("partial") || recoverEvent.ReasoningChars != 0 {
		t.Fatalf("turn_recover = %+v, want partial text reset", recoverEvent)
	}
}

func TestRunner_StopsAfterMaxRecoverableStreamFailuresAndPersistsPartial(t *testing.T) {
	eof := cometsdk.ErrorEvent{Err: &cometsdk.StreamError{ProviderID: "fake", Cause: io.ErrUnexpectedEOF}}
	provider := &sequentialFakeProvider{sequences: [][]cometsdk.Event{
		{cometsdk.TextDeltaEvent{Text: "first"}, eof},
		{cometsdk.TextDeltaEvent{Text: "second"}, eof},
		{cometsdk.TextDeltaEvent{Text: "third"}, eof},
		{cometsdk.TextDeltaEvent{Text: "fourth"}, eof},
	}}
	store := &fakeStore{}
	r := &Runner{Provider: provider, Sessions: store, Registry: tools.NewRegistry(t.TempDir()), StreamRecoveryBackoff: time.Millisecond}

	_, err := runAndDrain(t, r, session.AgentTurn{ID: "s-double-fail", ModelID: "m"})
	if err == nil {
		t.Fatal("Run returned nil error")
	}
	wantCalls := maxStreamRecoveryAttempts + 1
	if provider.calls != wantCalls {
		t.Fatalf("Stream called %d times, want %d", provider.calls, wantCalls)
	}
	if store.appendCalls != 1 || store.appendTexts[0] != "fourth" {
		t.Fatalf("partial persistence = calls=%d texts=%q, want last attempt only", store.appendCalls, store.appendTexts)
	}
}

func TestRunner_InvalidToolArgumentsStayRecoverableAndOpenCircuit(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "hello.txt"), []byte("world"), 0o644); err != nil {
		t.Fatalf("write hello.txt: %v", err)
	}
	store := &fakeStore{}
	provider := &capturingSequentialFakeProvider{sequences: [][]cometsdk.Event{
		{
			cometsdk.ToolCallDoneEvent{ID: "tc-1", Name: "read_file", Input: json.RawMessage(`{"path":"/foo`)},
			cometsdk.ToolCallDoneEvent{ID: "tc-2", Name: "list_dir", Input: json.RawMessage(`"please list files"`)},
			cometsdk.ToolCallDoneEvent{ID: "tc-3", Name: "read_file", Input: json.RawMessage(`{"path":"hello.txt"}`)},
			cometsdk.ToolCallDoneEvent{ID: "tc-4", Name: "list_dir", Input: json.RawMessage(`{"path":".`)},
			cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishToolUse},
			cometsdk.DoneEvent{},
		},
		{
			cometsdk.TextDeltaEvent{Text: "I will retry with valid JSON."},
			cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishStop},
			cometsdk.DoneEvent{},
		},
	}}
	r := &Runner{
		Provider: provider,
		Sessions: store,
		Registry: tools.NewRegistry(dir),
	}

	events, err := runAndDrain(t, r, session.AgentTurn{ID: "s-schema", ModelID: "m"})
	if err != nil {
		t.Fatalf("Run returned error: %v", err)
	}
	if store.toolResults != 4 {
		t.Fatalf("tool results = %d, want 4", store.toolResults)
	}
	if provider.calls != 2 {
		t.Fatalf("Stream called %d times, want 2 so the model can retry", provider.calls)
	}
	var results []event.Event
	for _, ev := range events {
		if ev.Kind == event.KindToolResult {
			results = append(results, ev)
		}
		if ev.Kind == event.KindError {
			t.Fatalf("unexpected error event: %+v", ev)
		}
	}
	if len(results) != 4 {
		t.Fatalf("tool result events = %d, want 4", len(results))
	}
	if !strings.Contains(results[0].ToolErr, "invalid tool arguments") {
		t.Fatalf("first result = %+v, want invalid arguments", results[0])
	}
	if !strings.Contains(results[1].ToolErr, "invalid tool arguments") {
		t.Fatalf("second result = %+v, want invalid arguments", results[1])
	}
	if results[2].ToolErr != "" || !strings.Contains(results[2].Output, "world") {
		t.Fatalf("third result = %+v, want valid read_file to still run", results[2])
	}
	if !strings.Contains(results[3].ToolErr, "Skipped list_dir") {
		t.Fatalf("fourth result = %+v, want circuit skip of truncated JSON", results[3])
	}
}

func TestRunner_FileContentContainingMarkerDoesNotOpenCircuit(t *testing.T) {
	dir := t.TempDir()
	marker := "invalid tool arguments for write_file: unexpected end of JSON input"
	if err := os.WriteFile(filepath.Join(dir, "a.txt"), []byte(marker), 0o644); err != nil {
		t.Fatalf("write a.txt: %v", err)
	}
	if err := os.WriteFile(filepath.Join(dir, "b.txt"), []byte(marker), 0o644); err != nil {
		t.Fatalf("write b.txt: %v", err)
	}
	if err := os.WriteFile(filepath.Join(dir, "hello.txt"), []byte("world"), 0o644); err != nil {
		t.Fatalf("write hello.txt: %v", err)
	}
	store := &fakeStore{}
	provider := &capturingSequentialFakeProvider{sequences: [][]cometsdk.Event{
		{
			cometsdk.ToolCallDoneEvent{ID: "tc-1", Name: "read_file", Input: json.RawMessage(`{"path":"a.txt"}`)},
			cometsdk.ToolCallDoneEvent{ID: "tc-2", Name: "read_file", Input: json.RawMessage(`{"path":"b.txt"}`)},
			cometsdk.ToolCallDoneEvent{ID: "tc-3", Name: "read_file", Input: json.RawMessage(`{"path":"hello.txt"}`)},
			cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishToolUse},
			cometsdk.DoneEvent{},
		},
		{
			cometsdk.TextDeltaEvent{Text: "done"},
			cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishStop},
			cometsdk.DoneEvent{},
		},
	}}
	r := &Runner{
		Provider: provider,
		Sessions: store,
		Registry: tools.NewRegistry(dir),
	}

	events, err := runAndDrain(t, r, session.AgentTurn{ID: "s-marker", ModelID: "m"})
	if err != nil {
		t.Fatalf("Run returned error: %v", err)
	}
	var results []event.Event
	for _, ev := range events {
		if ev.Kind == event.KindToolResult {
			results = append(results, ev)
		}
		if ev.Kind == event.KindError {
			t.Fatalf("unexpected error event: %+v", ev)
		}
	}
	if len(results) != 3 {
		t.Fatalf("tool result events = %d, want 3", len(results))
	}
	for i, ev := range results {
		if ev.ToolErr != "" {
			t.Fatalf("result[%d] = %+v, want successful read_file not circuit skip", i, ev)
		}
	}
	if !strings.Contains(results[2].Output, "world") {
		t.Fatalf("third result = %+v, want hello.txt contents", results[2])
	}
}

func TestRunner_DoesNotRecoverAfterCompleteToolCall(t *testing.T) {
	provider := &sequentialFakeProvider{sequences: [][]cometsdk.Event{{
		cometsdk.ToolCallDoneEvent{ID: "tc-1", Name: "list_dir", Input: json.RawMessage(`{"path":"."}`)},
		cometsdk.ErrorEvent{Err: &cometsdk.StreamError{ProviderID: "fake", Cause: io.ErrUnexpectedEOF}},
	}}}
	r := &Runner{Provider: provider, Sessions: &fakeStore{}, Registry: tools.NewRegistry(t.TempDir()), StreamRecoveryBackoff: time.Millisecond}

	_, err := runAndDrain(t, r, session.AgentTurn{ID: "s-tool-fail", ModelID: "m"})
	if err == nil {
		t.Fatal("Run returned nil error")
	}
	if provider.calls != 1 {
		t.Fatalf("Stream called %d times, want 1 after complete tool call", provider.calls)
	}
}

func TestRunner_RetriesEmptyStreamThenCompletes(t *testing.T) {
	provider := &sequentialFakeProvider{sequences: [][]cometsdk.Event{
		{},
		{
			cometsdk.TextDeltaEvent{Text: "continued"},
			cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishStop, Usage: cometsdk.TokenUsage{InputTokens: 8, OutputTokens: 2}},
			cometsdk.DoneEvent{},
		},
	}}
	store := &fakeStore{}
	r := &Runner{Provider: provider, Sessions: store, Registry: tools.NewRegistry(t.TempDir()), StreamRecoveryBackoff: time.Millisecond}

	events, err := runAndDrain(t, r, session.AgentTurn{ID: "s-empty-stream", ModelID: "m"})
	if err != nil {
		t.Fatalf("Run returned error: %v", err)
	}
	if provider.calls != 2 {
		t.Fatalf("Stream called %d times, want 2", provider.calls)
	}
	if store.appendCalls != 1 || len(store.appendTexts) != 1 || store.appendTexts[0] != "continued" {
		t.Fatalf("assistant persistence = calls=%d texts=%q, want the recovered answer", store.appendCalls, store.appendTexts)
	}
	assertRetryThenNoError(t, events)
}

func TestRunner_DoesNotRetryBareFinishStop(t *testing.T) {
	provider := &sequentialFakeProvider{sequences: [][]cometsdk.Event{
		{cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishStop}},
		{cometsdk.TextDeltaEvent{Text: "should not run"}, cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishStop}},
	}}
	r := &Runner{Provider: provider, Sessions: &fakeStore{}, Registry: tools.NewRegistry(t.TempDir()), StreamRecoveryBackoff: time.Millisecond}

	events, err := runAndDrain(t, r, session.AgentTurn{ID: "s-bare-stop", ModelID: "m"})
	if err != nil {
		t.Fatalf("Run returned error: %v", err)
	}
	if provider.calls != 1 {
		t.Fatalf("Stream called %d times, want 1 for a real stop", provider.calls)
	}
	for _, ev := range events {
		if ev.Kind == event.KindTurnRecover || ev.Kind == event.KindError {
			t.Fatalf("unexpected %s event: %+v", ev.Kind, ev)
		}
	}
}

func TestRunner_DoesNotRetryEmptyStopWithUsage(t *testing.T) {
	provider := &sequentialFakeProvider{sequences: [][]cometsdk.Event{
		{cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishStop, Usage: cometsdk.TokenUsage{InputTokens: 12}}},
		{cometsdk.TextDeltaEvent{Text: "should not run"}, cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishStop}},
	}}
	r := &Runner{Provider: provider, Sessions: &fakeStore{}, Registry: tools.NewRegistry(t.TempDir()), StreamRecoveryBackoff: time.Millisecond}

	events, err := runAndDrain(t, r, session.AgentTurn{ID: "s-empty-used", ModelID: "m"})
	if err != nil {
		t.Fatalf("Run returned error: %v", err)
	}
	if provider.calls != 1 {
		t.Fatalf("Stream called %d times, want 1 for a real empty answer", provider.calls)
	}
	for _, ev := range events {
		if ev.Kind == event.KindTurnRecover || ev.Kind == event.KindError {
			t.Fatalf("unexpected %s event: %+v", ev.Kind, ev)
		}
	}
}

func TestRunner_StopsAfterRepeatedEmptyStreams(t *testing.T) {
	provider := &sequentialFakeProvider{sequences: [][]cometsdk.Event{{}, {}, {}, {}}}
	r := &Runner{Provider: provider, Sessions: &fakeStore{}, Registry: tools.NewRegistry(t.TempDir()), StreamRecoveryBackoff: time.Millisecond}

	events, err := runAndDrain(t, r, session.AgentTurn{ID: "s-empty-give-up", ModelID: "m"})
	if err == nil {
		t.Fatal("Run returned nil error")
	}
	if !errors.Is(err, errDroppedProviderStream) {
		t.Fatalf("Run error = %v, want dropped provider stream", err)
	}
	wantCalls := maxStreamRecoveryAttempts + 1
	if provider.calls != wantCalls {
		t.Fatalf("Stream called %d times, want %d", provider.calls, wantCalls)
	}
	var sawError bool
	for _, ev := range events {
		if ev.Kind == event.KindError {
			sawError = true
			if !strings.Contains(ev.Message, "before a response") {
				t.Fatalf("error message = %q", ev.Message)
			}
		}
	}
	if !sawError {
		t.Fatal("expected an error event instead of a silent completion")
	}
}

func assertRetryThenNoError(t *testing.T, events []event.Event) {
	t.Helper()
	var recoverCount, errorCount int
	var sawRetryStatus bool
	for _, ev := range events {
		if ev.Kind == event.KindTurnRecover {
			recoverCount++
		}
		if ev.Kind == event.KindError {
			errorCount++
		}
		if ev.Kind == event.KindTurnStatus && strings.Contains(ev.StatusMessage, "Retrying") {
			sawRetryStatus = true
		}
	}
	if recoverCount != 1 || !sawRetryStatus {
		t.Fatalf("retry signal = recover:%d status:%v, want 1 recover and a retry status", recoverCount, sawRetryStatus)
	}
	if errorCount != 0 {
		t.Fatalf("error events = %d, want 0 while recovery succeeds", errorCount)
	}
}

func TestRunner_RecoversGatewayTimeoutAfterTools(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "hello.txt"), []byte("world"), 0o644); err != nil {
		t.Fatalf("write hello.txt: %v", err)
	}
	gatewayTimeout := cometsdk.ErrorEvent{Err: &cometsdk.ServerError{ProviderID: "fake", StatusCode: 504, Message: "Gateway Timeout"}}
	provider := &sequentialFakeProvider{sequences: [][]cometsdk.Event{
		toolStep("tc1", "read_file", `{"path":"hello.txt"}`),
		{gatewayTimeout},
		{
			cometsdk.TextDeltaEvent{Text: "continuing after timeout"},
			cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishStop},
			cometsdk.DoneEvent{},
		},
	}}
	store := &fakeStore{}
	r := &Runner{
		Provider:              provider,
		Sessions:              store,
		Registry:              tools.NewRegistry(dir),
		StreamRecoveryBackoff: time.Millisecond,
		MaxSteps:              4,
	}

	events, err := runAndDrain(t, r, session.AgentTurn{ID: "s-gateway", ModelID: "m"})
	if err != nil {
		t.Fatalf("Run returned error: %v", err)
	}
	if provider.calls != 3 {
		t.Fatalf("Stream called %d times, want 3 (tools, failed follow-up, recovered follow-up)", provider.calls)
	}
	if store.toolResults != 1 {
		t.Fatalf("toolResults = %d, want 1", store.toolResults)
	}
	var recoverCount, errorCount int
	for _, ev := range events {
		if ev.Kind == event.KindTurnRecover {
			recoverCount++
		}
		if ev.Kind == event.KindError {
			errorCount++
		}
	}
	if recoverCount != 1 {
		t.Fatalf("turn_recover events = %d, want 1", recoverCount)
	}
	if errorCount != 0 {
		t.Fatalf("error events = %d, want 0 while recovery succeeds", errorCount)
	}
}

func TestRecoveryDelayDoublesAndCaps(t *testing.T) {
	t.Parallel()
	if got := recoveryDelay(2*time.Second, 1); got != 2*time.Second {
		t.Fatalf("attempt 1 = %s, want 2s", got)
	}
	if got := recoveryDelay(2*time.Second, 2); got != 4*time.Second {
		t.Fatalf("attempt 2 = %s, want 4s", got)
	}
	if got := recoveryDelay(2*time.Second, 3); got != 8*time.Second {
		t.Fatalf("attempt 3 = %s, want 8s", got)
	}
	if got := recoveryDelay(2*time.Second, 4); got != 8*time.Second {
		t.Fatalf("attempt 4 = %s, want cap 8s", got)
	}
}

func TestRunner_DoesNotRecoverTerminalFailures(t *testing.T) {
	cases := []struct {
		name string
		err  error
	}{
		{"cancelled", &cometsdk.StreamError{ProviderID: "fake", Cause: context.Canceled}},
		{"auth", &cometsdk.AuthError{ProviderID: "fake", StatusCode: 401}},
		{"bad request", &cometsdk.ServerError{ProviderID: "fake", StatusCode: 400}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			provider := &sequentialFakeProvider{sequences: [][]cometsdk.Event{{
				cometsdk.ErrorEvent{Err: tc.err},
			}}}
			r := &Runner{Provider: provider, Sessions: &fakeStore{}, Registry: tools.NewRegistry(t.TempDir())}
			if _, err := runAndDrain(t, r, session.AgentTurn{ID: "s-terminal", ModelID: "m"}); err == nil {
				t.Fatal("Run returned nil error")
			}
			if provider.calls != 1 {
				t.Fatalf("Stream called %d times, want 1", provider.calls)
			}
		})
	}
}

func TestRunner_UserCancelledContextFinishesWithoutError(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	provider := &sequentialFakeProvider{sequences: [][]cometsdk.Event{{
		cometsdk.TextDeltaEvent{Text: "partial"},
		cometsdk.ErrorEvent{Err: &cometsdk.StreamError{ProviderID: "fake", Cause: context.Canceled}},
	}}}
	store := &fakeStore{}
	r := &Runner{Provider: provider, Sessions: store, Registry: tools.NewRegistry(t.TempDir())}

	events, err := runAndDrainWithContext(t, ctx, r, session.AgentTurn{ID: "s-stopped", ModelID: "m"})
	if err != nil {
		t.Fatalf("Run returned error: %v", err)
	}
	for _, ev := range events {
		if ev.Kind == event.KindError {
			t.Fatalf("unexpected error event: %+v", ev)
		}
	}
}

func TestRunner_UserCancellationPersistsUnstartedToolResults(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	provider := &sequentialFakeProvider{sequences: [][]cometsdk.Event{
		toolStep("tc-1", "list_dir", `{"path":"."}`),
	}}
	store := &fakeStore{cancelAfterAppend: cancel}
	r := &Runner{Provider: provider, Sessions: store, Registry: tools.NewRegistry(t.TempDir())}

	_, err := runAndDrainWithContext(t, ctx, r, session.AgentTurn{ID: "s-stopped-tools", ModelID: "m"})
	if err != nil {
		t.Fatalf("Run returned error: %v", err)
	}
	if store.toolUpdates != 1 || store.toolResults != 1 {
		t.Fatalf("cancelled tool persistence = updates=%d results=%d, want 1 each", store.toolUpdates, store.toolResults)
	}
}

func TestRunner_OverflowCompactsAndRetriesOnce(t *testing.T) {
	rows := make([]db.Message, 0, 2)
	history := make([]cometsdk.Message, 0, 2)
	// Older history exceeds the 15k keep window, but the whole prompt stays under
	// the available budget so proactive compaction does not run first.
	older := strings.Repeat("older overflow context ", 4000)
	rows = append(rows,
		db.Message{ID: "u1", Role: "user", Content: older},
		db.Message{ID: "u2", Role: "user", Content: "current ask"},
	)
	history = append(history,
		cometsdk.Message{Role: cometsdk.RoleUser, Content: []cometsdk.Block{cometsdk.TextBlock{Text: older}}},
		cometsdk.Message{Role: cometsdk.RoleUser, Content: []cometsdk.Block{cometsdk.TextBlock{Text: "current ask"}}},
	)
	store := &compactingFakeStore{fakeStore: fakeStore{history: history, rows: rows}}
	provider := &sequentialFakeProvider{sequences: [][]cometsdk.Event{
		{cometsdk.ErrorEvent{Err: &cometsdk.ServerError{ProviderID: "fake", StatusCode: 400, Message: "prompt is too long"}}},
		// force compact summarize
		{
			cometsdk.TextDeltaEvent{Text: "Goals: survive overflow.\nPending: answer."},
			cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishStop},
			cometsdk.DoneEvent{},
		},
		// retry after compact
		{
			cometsdk.TextDeltaEvent{Text: "recovered"},
			cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishStop},
			cometsdk.DoneEvent{},
		},
	}}
	r := &Runner{
		Provider:  provider,
		Sessions:  store,
		Registry:  tools.NewRegistry(t.TempDir()),
		Compactor: &ContextCompactor{Sessions: store},
	}
	events, err := runAndDrain(t, r, session.AgentTurn{ID: "s-overflow", ModelID: "m", ProviderID: "fake"})
	if err != nil {
		t.Fatalf("Run returned error: %v", err)
	}
	if store.compactCalls != 1 {
		t.Fatalf("compactCalls=%d, want 1", store.compactCalls)
	}
	// Stream calls: 1 overflow + 1 summarize (GenerateText uses Stream) + 1 retry = 3
	if provider.calls < 3 {
		t.Fatalf("provider.calls=%d, want >= 3", provider.calls)
	}
	var sawCompacting, sawBudgetCompacted bool
	for _, ev := range events {
		if ev.Kind == event.KindTurnStatus && ev.Phase == event.PhaseCompactingContext {
			sawCompacting = true
		}
		if ev.Kind == event.KindContextBudget && ev.BudgetCompacted {
			sawBudgetCompacted = true
		}
		if ev.Kind == event.KindError {
			t.Fatalf("unexpected error event: %+v", ev)
		}
	}
	if !sawCompacting {
		t.Fatal("expected compacting_context status")
	}
	if !sawBudgetCompacted {
		t.Fatal("expected compacted context_budget event")
	}
}

func TestRunner_OverflowDoesNotRetryTwice(t *testing.T) {
	rows := make([]db.Message, 0, 2)
	history := make([]cometsdk.Message, 0, 2)
	older := strings.Repeat("older second overflow ", 4000)
	rows = append(rows,
		db.Message{ID: "u1", Role: "user", Content: older},
		db.Message{ID: "u2", Role: "user", Content: "current ask"},
	)
	history = append(history,
		cometsdk.Message{Role: cometsdk.RoleUser, Content: []cometsdk.Block{cometsdk.TextBlock{Text: older}}},
		cometsdk.Message{Role: cometsdk.RoleUser, Content: []cometsdk.Block{cometsdk.TextBlock{Text: "current ask"}}},
	)
	store := &compactingFakeStore{fakeStore: fakeStore{history: history, rows: rows}}
	overflow := cometsdk.ErrorEvent{Err: &cometsdk.ServerError{ProviderID: "fake", StatusCode: 400, Message: "maximum context length exceeded"}}
	provider := &sequentialFakeProvider{sequences: [][]cometsdk.Event{
		{overflow},
		{
			cometsdk.TextDeltaEvent{Text: "summary"},
			cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishStop},
			cometsdk.DoneEvent{},
		},
		{overflow},
	}}
	r := &Runner{
		Provider:  provider,
		Sessions:  store,
		Registry:  tools.NewRegistry(t.TempDir()),
		Compactor: &ContextCompactor{Sessions: store},
	}
	_, err := runAndDrain(t, r, session.AgentTurn{ID: "s-overflow-2", ModelID: "m", ProviderID: "fake"})
	if err == nil {
		t.Fatal("expected overflow error after single recovery")
	}
	if !isContextOverflowError(err) {
		t.Fatalf("err = %v, want context overflow", err)
	}
	if store.compactCalls != 1 {
		t.Fatalf("compactCalls=%d, want 1 (no second force compact)", store.compactCalls)
	}
}
