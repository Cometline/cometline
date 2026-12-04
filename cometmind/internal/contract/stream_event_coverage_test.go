package contract_test

import (
	"strings"
	"testing"

	"github.com/Cometline/cometline/cometmind/internal/contract"
)

// contract_test.go cases must cover every StreamEvent discriminator in openapi.yaml.
func TestStreamEventContractCasesCoverOpenAPIDiscriminator(t *testing.T) {
	t.Parallel()

	doc, err := contract.OpenAPI()
	if err != nil {
		t.Fatalf("OpenAPI() error = %v", err)
	}
	schemaRef := doc.Components.Schemas["StreamEvent"]
	if schemaRef == nil || schemaRef.Value == nil || schemaRef.Value.Discriminator == nil {
		t.Fatal("StreamEvent discriminator missing from openapi.yaml")
	}

	openTypes := make(map[string]struct{})
	for typ := range schemaRef.Value.Discriminator.Mapping {
		openTypes[typ] = struct{}{}
	}

	// Names in TestStreamEventMarshalJSONMatchesOpenAPI (contract_test.go).
	covered := map[string]struct{}{
		"text_delta":                  {},
		"reasoning_start":             {},
		"reasoning_delta":             {},
		"tool_call":                   {},
		"tool_result":                 {},
		"step_finish":                 {},
		"subagent_started":            {},
		"subagent_progress":           {},
		"subagent_finished":           {},
		"memory_injected":             {},
		"memory_updated":              {},
		"skill_review_updated":        {},
		"wiki_review_updated":         {},
		"skill_curator_deleted":       {},
		"skill_curator_merged":        {},
		"memory_compaction_completed": {},
		"context_budget":              {},
		"inbox_message_created":       {},
		"inbox_message_archived":      {},
		"run_started":                 {},
		"run_finished":                {},
		"session_cleared":             {},
		"turn_status":                 {},
		"turn_recover":                {},
		"assistant_image":             {},
		"assistant_video":             {},
		"error":                       {},
		"done":                        {},
	}

	var missing []string
	for typ := range openTypes {
		if _, ok := covered[typ]; !ok {
			missing = append(missing, typ)
		}
	}
	if len(missing) > 0 {
		t.Fatalf("add contract_test.go marshal cases for StreamEvent types: %s", strings.Join(missing, ", "))
	}

	var extra []string
	for typ := range covered {
		if _, ok := openTypes[typ]; !ok {
			extra = append(extra, typ)
		}
	}
	if len(extra) > 0 {
		t.Fatalf("contract_test.go lists unknown StreamEvent types: %s", strings.Join(extra, ", "))
	}
}
