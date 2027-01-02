package spaces

import (
	"context"
	"encoding/json"
	"path/filepath"
	"strings"
	"testing"

	"github.com/Cometline/cometline/cometmind/internal/persona"
	"github.com/Cometline/cometline/cometmind/internal/session"
	"github.com/Cometline/cometline/cometmind/internal/sqlite"
	"github.com/Cometline/cometline/cometmind/internal/tools/toolkit"
)

func personaService(t *testing.T) *persona.Service {
	t.Helper()
	conn, err := sqlite.Open(t.Context(), filepath.Join(t.TempDir(), "p.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = conn.Close() })
	return persona.New(persona.NewSQLiteStore(conn))
}

func run(t *testing.T, tool toolkit.Tool, id, input string) toolkit.Result {
	t.Helper()
	res, err := tool.Execute(toolkit.WithToolSession(context.Background(), id), json.RawMessage(input))
	if err != nil {
		t.Fatal(err)
	}
	return res
}

func TestSavePersona(t *testing.T) {
	svc := personaService(t)
	store := fakeStore{sessions: map[string]session.Session{
		"orb":    {ID: "orb", PersonaID: "orb"},
		"kitty":  {ID: "kitty", PersonaID: "kitty"},
		"legacy": {ID: "legacy", PersonaID: "minako"},
		"child":  {ID: "child", PersonaID: "orb", ParentSessionID: "orb"},
		"auto":   {ID: "auto", PersonaID: "orb", Origin: "autonomy"},
	}}
	call := func(id, input string) toolkit.Result {
		return run(t, SavePersona{Sessions: store, SessionID: id, Personas: svc}, id, input)
	}
	oversized := `{"name":"Kitty","soul_markdown":"` + strings.Repeat("a", persona.MaxAgentChangeBytes) + `"}`
	for _, input := range []string{oversized, `{"name":" ","soul_markdown":"x"}`, `{"name":"Kitty"}`, `{"name":"Kitty","soul_markdown":"x","avatar":"y"}`} {
		if res := call("orb", input); res.OK {
			t.Fatalf("%.60s = %#v; want rejection", input, res)
		}
	}
	for _, id := range []string{"legacy", "child", "auto"} {
		if res := call(id, `{"name":"Kitty","soul_markdown":"x"}`); res.OK {
			t.Fatalf("%s saved: %#v", id, res)
		}
	}
	if len(svc.People()) != 1 {
		t.Fatal("rejected saves changed the roster")
	}
	for _, step := range []struct{ caller, input, want string }{
		{"orb", `{"name":"Kitty","job":"merge","soul_markdown":"one"}`, `{"id":"kitty","name":"Kitty","job":"merge"}`},
		{"orb", `{"id":"kitty","name":"Kit","soul_markdown":"two"}`, `{"id":"kitty","name":"Kit","job":"merge"}`},
		{"kitty", `{"id":"kitty","job":""}`, `{"id":"kitty","name":"Kit","job":""}`},
		{"kitty", `{"name":"Nova","soul_markdown":"three"}`, `{"id":"nova","name":"Nova","job":""}`},
		{"orb", `{"id":"orb","job":"lead","soul_markdown":"four"}`, `{"id":"orb","name":"Orb","job":"lead"}`},
	} {
		if res := call(step.caller, step.input); !res.OK || res.Output != step.want {
			t.Fatalf("%s = %#v, want %s", step.input, res, step.want)
		}
	}
	if res := call("kitty", `{"id":"orb","soul_markdown":"x"}`); res.OK {
		t.Fatal("another persona edited orb")
	}
	if h, err := svc.Histories(t.Context()); err != nil || len(h) != 2 {
		t.Fatalf("histories = %v, %v", h, err)
	}
	tool := SavePersona{Sessions: store, SessionID: "orb"}
	if res := run(t, tool, "orb", `{"name":"Kitty","soul_markdown":"x"}`); res.OK {
		t.Fatal("saved without a persona service")
	}
}
