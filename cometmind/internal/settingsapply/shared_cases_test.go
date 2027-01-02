package settingsapply_test

import (
	"encoding/json"
	"os"
	"strings"
	"testing"

	"github.com/Cometline/cometline/cometmind/internal/settingsapply"
)

// The desktop classifier runs the same table in
// cometline/src/lib/features/settings/settings-apply.test.ts.
type sharedCases struct {
	Base  json.RawMessage `json:"base"`
	Cases []struct {
		Name    string                    `json:"name"`
		Set     map[string]any            `json:"set"`
		Action  settingsapply.ApplyAction `json:"action"`
		Desktop string                    `json:"desktop"`
		Reason  string                    `json:"reason"`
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
			if (tc.Desktop == "") != (tc.Reason == "") {
				t.Fatal("desktop and reason must be set together")
			}
			if tc.Action == settingsapply.ApplyUnsupported && tc.Desktop == "" {
				t.Fatal("an unsupported change needs a desktop action")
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
