package contract_test

import (
	"encoding/json"
	"testing"

	cometsdk "github.com/Cometline/cometline/comet-sdk"
	"github.com/Cometline/cometline/cometmind/internal/config"
	"github.com/Cometline/cometline/cometmind/internal/contract"
	"github.com/Cometline/cometline/cometmind/internal/event"
)

func loadOpenAPI(t *testing.T) {
	t.Helper()
	if _, err := contract.OpenAPI(); err != nil {
		t.Fatalf("OpenAPI() error = %v", err)
	}
}

func validateStreamEventJSON(t *testing.T, raw []byte) {
	t.Helper()
	if err := contract.ValidateStreamEventJSON(raw); err != nil {
		t.Fatalf("ValidateStreamEventJSON() error = %v\npayload: %s", err, raw)
	}
}

func TestStreamEventMarshalJSONMatchesOpenAPI(t *testing.T) {
	t.Parallel()

	loadOpenAPI(t)

	cases := []struct {
		name string
		ev   event.Event
	}{
		{name: "text_delta", ev: event.TextDelta("hello")},
		{name: "reasoning_start", ev: event.ReasoningStart()},
		{name: "reasoning_delta", ev: event.ReasoningDelta("thinking")},
		{name: "tool_call", ev: event.ToolCall("tc-1", "read_file", []byte(`{"path":"main.go"}`))},
		{name: "tool_result", ev: event.ToolResult("tc-1", "read_file", "package main", "")},
		{name: "tool_result_error", ev: event.ToolResult("tc-1", "read_file", "", "permission denied")},
		{name: "step_finish", ev: event.StepFinish(cometsdk.TokenUsage{InputTokens: 1, OutputTokens: 2, CacheRead: 3, CacheWrite: 4})},
		{name: "subagent_started", ev: event.SubagentStarted("child-1", "refactor", "opencode")},
		{name: "subagent_progress", ev: event.SubagentProgress("child-1", "stream", "working")},
		{name: "subagent_finished", ev: event.SubagentFinished("child-1", "completed", "done")},
		{name: "memory_injected", ev: event.MemoryInjected([]event.MemoryWire{{ID: "m1", Content: "fact", Kind: "preference", Bucket: "preference", Similarity: 0.9, EffectiveWeight: 1.2}})},
		{name: "memory_updated", ev: event.MemoryUpdated([]event.MemoryChangeWire{{Action: "create", Kind: "preference", Content: "likes tea"}})},
		{name: "skill_review_updated", ev: event.SkillReviewUpdated("session-1", []event.SkillReviewChange{{Name: "ship-checklist", Action: "created", Description: "Ship a reviewed change"}})},
		{name: "wiki_review_updated", ev: event.WikiReviewUpdated("session-1", []string{"@runtime/wiki/index.md"})},
		{name: "skill_curator_deleted", ev: event.SkillCuratorDeleted(2)},
		{name: "skill_curator_merged", ev: event.SkillCuratorMerged("keep", []string{"old"})},
		{name: "memory_deleted", ev: event.MemoryUpdated([]event.MemoryChangeWire{{Action: "delete", Kind: "preference", Content: "likes tea", ID: "m1"}})},
		{name: "memory_compaction_completed", ev: event.MemoryCompactionCompleted(500, 400, "automatic")},
		{name: "context_budget", ev: event.ContextBudget(12000, 125952, 128000, false)},
		{name: "context_budget_compacted", ev: event.ContextBudget(8000, 125952, 128000, true)},
		{name: "inbox_message_created", ev: event.InboxMessageCreated("inbox-1", 2)},
		{name: "inbox_message_archived", ev: event.InboxMessageArchived("inbox-1", 1, "replied")},
		{name: "run_started", ev: event.RunStarted("session-1")},
		{name: "run_finished", ev: event.RunFinished("session-1")},
		{name: "session_cleared", ev: event.SessionCleared("session-1")},
		{name: "turn_status", ev: event.TurnStatus(event.PhaseCompactingContext, "")},
		{name: "turn_recover", ev: event.TurnRecover(12, 7)},
		{name: "assistant_image", ev: event.AssistantImage("img_01", "image/png", "screenshot", "data:image/png;base64,aaaa")},
		{name: "assistant_video", ev: event.AssistantVideo("vid_01", "video/mp4", "clip")},
		{name: "error", ev: event.Errorf("boom", "llm")},
		{name: "done", ev: event.Done()},
		{name: "settings_changed", ev: event.SettingsChanged("abc")},
		{name: "personas_changed", ev: event.PersonasChanged("nova")},
		{name: "queue_popped_user", ev: event.QueuePoppedUser("q-1", "fix the test", "fix the test")},
		{name: "queue_popped_handoff", ev: event.QueuePoppedHandoff("q-2", event.HandoffReply{HandoffID: "h-1", PersonaID: "souma", SessionID: "s-1", Status: "completed"})},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			raw, err := json.Marshal(tc.ev)
			if err != nil {
				t.Fatalf("json.Marshal() error = %v", err)
			}
			validateStreamEventJSON(t, raw)
		})
	}
}

func TestMemoryConfigMatchesOpenAPIMemorySettings(t *testing.T) {
	t.Parallel()

	doc, err := contract.OpenAPI()
	if err != nil {
		t.Fatalf("OpenAPI() error = %v", err)
	}
	schemaRef := doc.Components.Schemas["MemorySettings"]
	if schemaRef == nil || schemaRef.Value == nil {
		t.Fatal("MemorySettings schema missing from openapi.yaml")
	}

	cfg := config.MemoryConfig{
		Enabled:             true,
		AutoExtract:         true,
		AutoRetrieve:        true,
		MaxRetrieved:        5,
		SimilarityThreshold: 0.5,
		ExtractionModel:     "claude-sonnet-4-5",
		Lifecycle: config.MemoryLifecycleConfig{
			DecayHalfLifeDays:     30,
			ForgetThreshold:       0.1,
			UsageBoostFactor:      0.15,
			MaxUsageBoost:         2,
			MaxMemories:           500,
			CompactionTargetRatio: 0.8,
			CompactionOnExtract:   true,
		},
		Embedding: config.MemoryEmbeddingConfig{
			ProviderID: "openai",
			Provider:   "openai",
			Model:      "text-embedding-3-small",
			BaseURL:    "https://api.openai.com/v1",
			APIKey:     "sk-test",
		},
	}

	raw, err := json.Marshal(cfg)
	if err != nil {
		t.Fatalf("json.Marshal() error = %v", err)
	}
	var payload any
	if err := json.Unmarshal(raw, &payload); err != nil {
		t.Fatalf("json.Unmarshal() error = %v", err)
	}
	if err := schemaRef.Value.VisitJSON(payload); err != nil {
		t.Fatalf("schema.VisitJSON() error = %v\npayload: %s", err, raw)
	}
}

func TestUsageSchemasMatchOpenAPI(t *testing.T) {
	t.Parallel()

	doc, err := contract.OpenAPI()
	if err != nil {
		t.Fatalf("OpenAPI() error = %v", err)
	}
	for _, name := range []string{
		"UsageTotals",
		"UsageBucket",
		"UsageSummaryResponse",
		"UsageSeriesPoint",
		"UsageSeriesResponse",
		"UsageEventResource",
		"UsageEventsResponse",
	} {
		schemaRef := doc.Components.Schemas[name]
		if schemaRef == nil || schemaRef.Value == nil {
			t.Fatalf("%s schema missing from openapi.yaml", name)
		}
	}

	summaryRef := doc.Components.Schemas["UsageSummaryResponse"]
	payload := map[string]any{
		"from": 1,
		"to":   2,
		"totals": map[string]any{
			"tokens":          10,
			"billed_input":    6,
			"cache_read":      2,
			"priced_tokens":   8,
			"unpriced_tokens": 2,
			"estimated_usd":   0.12,
		},
		"by_model": []any{},
		"by_kind":  []any{},
	}
	if err := summaryRef.Value.VisitJSON(payload); err != nil {
		t.Fatalf("UsageSummaryResponse.VisitJSON() error = %v", err)
	}

	if doc.Paths.Find("/api/v1/usage/summary") == nil {
		t.Fatal("GET /api/v1/usage/summary missing from openapi.yaml")
	}
	if doc.Paths.Find("/api/v1/usage/series") == nil {
		t.Fatal("GET /api/v1/usage/series missing from openapi.yaml")
	}
	if doc.Paths.Find("/api/v1/usage/events") == nil {
		t.Fatal("GET /api/v1/usage/events missing from openapi.yaml")
	}
}
