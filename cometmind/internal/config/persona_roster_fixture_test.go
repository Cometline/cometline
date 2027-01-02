package config

import (
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"testing"
)

// The same fixture is checked by cometline/src/lib/personas/roster.test.ts.
func TestPeopleMatchesSharedRosterFixture(t *testing.T) {
	raw, err := os.ReadFile(filepath.Join("testdata", "persona-roster.json"))
	if err != nil {
		t.Fatal(err)
	}
	var cases []struct {
		Name    string          `json:"name"`
		Saved   json.RawMessage `json:"saved"`
		Members []struct {
			ID   string `json:"id"`
			Name string `json:"name"`
			Job  string `json:"job"`
		} `json:"members"`
	}
	if err := json.Unmarshal(raw, &cases); err != nil {
		t.Fatal(err)
	}
	if len(cases) == 0 {
		t.Fatal("fixture has no cases")
	}

	for _, tc := range cases {
		t.Run(tc.Name, func(t *testing.T) {
			dir := t.TempDir()
			t.Setenv("COMETMIND_DATA_DIR", dir)
			desktop := `{"app":{"personas":{"custom":` + string(tc.Saved) + `}}}`
			if err := os.WriteFile(filepath.Join(dir, "cometline-desktop.json"), []byte(desktop), 0o600); err != nil {
				t.Fatal(err)
			}
			want := make([]Person, 0, len(tc.Members))
			for _, member := range tc.Members {
				want = append(want, Person{ID: member.ID, Name: member.Name, Job: member.Job})
			}
			if got := People(); !slices.Equal(got, want) {
				t.Errorf("People() = %#v, want %#v", got, want)
			}
		})
	}
}
