package spaces

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"

	"github.com/Cometline/cometline/cometmind/internal/session"
	"github.com/Cometline/cometline/cometmind/internal/tools/toolkit"
)

func TestSavePersonaRejectsCallerThatIsNotOrb(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("COMETMIND_DATA_DIR", dir)
	store := fakeStore{sessions: map[string]session.Session{
		"from": {ID: "from", PersonaID: "minako"},
	}}
	tool := SavePersona{Sessions: store, SessionID: "from"}
	ctx := toolkit.WithToolSession(context.Background(), "from")

	result, err := tool.Execute(ctx, json.RawMessage(`{"name":"Kitty","soul_markdown":"merge green PRs"}`))
	if err != nil {
		t.Fatal(err)
	}
	if result.OK {
		t.Fatalf("result = %#v, want rejection", result)
	}
	if _, err := os.Stat(filepath.Join(dir, "cometline-desktop.json")); !os.IsNotExist(err) {
		t.Fatalf("settings file exists after a rejected save: %v", err)
	}
}

func TestSavePersonaRejectsTargetOrb(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("COMETMIND_DATA_DIR", dir)
	store := fakeStore{sessions: map[string]session.Session{
		"from": {ID: "from", PersonaID: "orb"},
	}}
	tool := SavePersona{Sessions: store, SessionID: "from"}
	ctx := toolkit.WithToolSession(context.Background(), "from")

	result, err := tool.Execute(ctx, json.RawMessage(`{"id":"orb","name":"Orb","soul_markdown":"rewritten"}`))
	if err != nil {
		t.Fatal(err)
	}
	if result.OK {
		t.Fatalf("result = %#v, want rejection", result)
	}
	if _, err := os.Stat(filepath.Join(dir, "personas", "orb", "SOUL.md")); !os.IsNotExist(err) {
		t.Fatalf("orb SOUL exists after a rejected save: %v", err)
	}
}

func TestSavePersonaCreatesThenUpdatesJobAndKeepsAvatar(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("COMETMIND_DATA_DIR", dir)
	store := fakeStore{sessions: map[string]session.Session{
		"from": {ID: "from", PersonaID: "orb"},
	}}
	tool := SavePersona{Sessions: store, SessionID: "from"}
	ctx := toolkit.WithToolSession(context.Background(), "from")

	created, err := tool.Execute(ctx, json.RawMessage(`{"name":"Kitty","job":"merge a green PR","soul_markdown":"first"}`))
	if err != nil || !created.OK {
		t.Fatalf("create = %#v, %v", created, err)
	}
	var card struct {
		ID string `json:"id"`
	}
	if err := json.Unmarshal([]byte(created.Output), &card); err != nil {
		t.Fatal(err)
	}
	if card.ID == "" || card.ID == "orb" {
		t.Fatalf("created id = %q", card.ID)
	}

	settingsPath := filepath.Join(dir, "cometline-desktop.json")
	raw, err := os.ReadFile(settingsPath)
	if err != nil {
		t.Fatal(err)
	}
	var desktop map[string]any
	if err := json.Unmarshal(raw, &desktop); err != nil {
		t.Fatal(err)
	}
	custom := desktop["app"].(map[string]any)["personas"].(map[string]any)["custom"].([]any)
	row := custom[0].(map[string]any)
	row["avatarToken"] = "f:circle:cobalt"
	row["avatarPath"] = "/keep/avatar.png"
	raw, err = json.Marshal(desktop)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(settingsPath, raw, 0o600); err != nil {
		t.Fatal(err)
	}

	updated, err := tool.Execute(ctx, json.RawMessage(`{"id":"`+card.ID+`","name":"Kitty","job":"review a diff","soul_markdown":"second"}`))
	if err != nil || !updated.OK {
		t.Fatalf("update = %#v, %v", updated, err)
	}
	raw, err = os.ReadFile(settingsPath)
	if err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(raw, &desktop); err != nil {
		t.Fatal(err)
	}
	custom = desktop["app"].(map[string]any)["personas"].(map[string]any)["custom"].([]any)
	row = custom[0].(map[string]any)
	if row["job"] != "review a diff" || row["avatarToken"] != "f:circle:cobalt" || row["avatarPath"] != "/keep/avatar.png" {
		t.Fatalf("row = %#v, want updated job and kept avatar", row)
	}
	soul, err := os.ReadFile(filepath.Join(dir, "personas", card.ID, "SOUL.md"))
	if err != nil {
		t.Fatal(err)
	}
	if string(soul) != "second\n" {
		t.Fatalf("SOUL = %q, want second", soul)
	}
}

func TestSavePersonaJobOmissionAndClear(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("COMETMIND_DATA_DIR", dir)
	tool := SavePersona{Sessions: fakeStore{sessions: map[string]session.Session{"from": {ID: "from", PersonaID: "orb"}}}, SessionID: "from"}
	ctx := toolkit.WithToolSession(context.Background(), "from")
	for i, step := range []struct{ input, want string }{
		{`{"name":"Kitty","job":"review","soul_markdown":"first"}`, "review"},
		{`{"id":"kitty","name":"Kitty","soul_markdown":"second"}`, "review"},
		{`{"id":"kitty","name":"Kitty","job":"","soul_markdown":"third"}`, ""},
	} {
		r, err := tool.Execute(ctx, json.RawMessage(step.input))
		if err != nil || !r.OK {
			t.Fatalf("step %d: save failed", i)
		}
		var card personaCard
		if json.Unmarshal([]byte(r.Output), &card) != nil || card.Job != step.want {
			t.Fatalf("step %d: wrong job", i)
		}
	}
}
