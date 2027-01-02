package settingsapply_test

import (
	"encoding/json"
	"os"
	"strings"
	"testing"

	"github.com/Cometline/cometline/cometmind/internal/settingsapply"
)

type sharedCases struct {
	Base  json.RawMessage `json:"base"`
	Cases []struct {
		Name   string                    `json:"name"`
		Set    map[string]any            `json:"set"`
		Action settingsapply.ApplyAction `json:"action"`
		Client settingsapply.ApplyAction `json:"client"`
		Reason string                    `json:"reason"`
	} `json:"cases"`
}

func TestClassifySharedCases(t *testing.T) {
	raw, err := os.ReadFile("testdata/apply-cases.json")
	if err != nil {
		t.Fatal(err)
	}
	var table sharedCases
	if err := json.Unmarshal(raw, &table); err != nil {
		t.Fatal(err)
	}
	if len(table.Cases) == 0 {
		t.Fatal("shared table has no cases")
	}
	for _, tc := range table.Cases {
		t.Run(tc.Name, func(t *testing.T) {
			if tc.Client != "" && tc.Reason == "" {
				t.Fatal("a client action needs a reason")
			}
			before, after := decodeDoc(t, table.Base), decodeDoc(t, table.Base)
			for path, value := range tc.Set {
				setPath(after, path, value)
			}
			res, err := settingsapply.Classify(before, after)
			if err != nil {
				t.Fatal(err)
			}
			if res.Action != tc.Action {
				t.Fatalf("Classify() = %q, want %q", res.Action, tc.Action)
			}
			want := tc.Client
			if want == "" {
				want = tc.Action
			}
			res, err = settingsapply.ClassifyClient(before, after)
			if err != nil {
				t.Fatal(err)
			}
			if res.Action != want {
				t.Fatalf("ClassifyClient() = %q, want %q", res.Action, want)
			}
		})
	}
}

func decodeDoc(t *testing.T, raw json.RawMessage) map[string]any {
	t.Helper()
	var doc map[string]any
	if err := json.Unmarshal(raw, &doc); err != nil {
		t.Fatal(err)
	}
	return doc
}

func setPath(doc map[string]any, path string, value any) {
	keys := strings.Split(path, ".")
	for _, key := range keys[:len(keys)-1] {
		next, ok := doc[key].(map[string]any)
		if !ok {
			next = map[string]any{}
			doc[key] = next
		}
		doc = next
	}
	doc[keys[len(keys)-1]] = value
}
