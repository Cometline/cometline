package spaces

import (
	"context"
	"encoding/json"
	"errors"
	"reflect"
	"testing"

	"github.com/Cometline/cometline/cometmind/internal/handoff/contract"
	"github.com/Cometline/cometline/cometmind/internal/tools/toolkit"
)

func TestHandoffSpaceTool(t *testing.T) {
	var spec struct {
		Properties map[string]any `json:"properties"`
		Required   []string       `json:"required"`
	}
	if err := json.Unmarshal(HandoffSpace{}.Spec().Parameters, &spec); err != nil {
		t.Fatal(err)
	}
	if len(spec.Properties) != 5 || !reflect.DeepEqual(spec.Required, []string{"to_persona_id", "text"}) {
		t.Fatalf("schema = %+v", spec)
	}

	var gotFrom string
	var got contract.Request
	var fail error
	tool := HandoffSpace{SessionID: "from", Handoff: func(_ context.Context, from string, req contract.Request) (contract.Card, error) {
		gotFrom, got = from, req
		return contract.Card{HandoffID: "h1", SessionID: "s2", Status: "pending"}, fail
	}}
	input := []byte(`{"to_persona_id":"souma","text":"hi","target_session_id":"s2","new_session":true,"file_ids":["f1"]}`)
	res, err := tool.Execute(context.Background(), input)
	if err != nil || !res.OK || res.Output != `{"handoff_id":"h1","session_id":"s2","status":"pending"}` {
		t.Fatalf("result = %+v, %v", res, err)
	}
	want := contract.Request{ToPersonaID: "souma", Text: "hi", TargetSessionID: "s2", NewSession: true, FileIDs: []string{"f1"}}
	if gotFrom != "from" || !reflect.DeepEqual(got, want) {
		t.Fatalf("handoff(%s, %+v)", gotFrom, got)
	}

	fail = errors.New("handoff limit reached")
	if res, err := tool.Execute(context.Background(), input); err != nil || res.OK || res.Output != "handoff limit reached" {
		t.Fatalf("failure = %+v, %v", res, err)
	}

	gotFrom = ""
	for _, tc := range []struct {
		ctx   context.Context
		input string
	}{
		{context.Background(), `{"to_persona_id":"souma","unknown":1}`},
		{context.Background(), `[]`},
		{toolkit.WithToolSession(context.Background(), "other"), string(input)},
	} {
		if res, err := tool.Execute(tc.ctx, []byte(tc.input)); err != nil || !res.InvalidInput || gotFrom != "" {
			t.Fatalf("Execute(%s) = %+v, %v", tc.input, res, err)
		}
	}
}
