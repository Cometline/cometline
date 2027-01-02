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
		"orb":   {ID: "orb", PersonaID: "orb"},
		"other": {ID: "other", PersonaID: "minako"},
	}}
	if res := run(t, SavePersona{Sessions: store, SessionID: "other", Personas: svc}, "other", `{"name":"Kitty","soul_markdown":"x"}`); res.OK {
		t.Fatalf("non-orb caller saved: %#v", res)
	}
	tool := SavePersona{Sessions: store, SessionID: "orb", Personas: svc}
	oversized := `{"name":"Kitty","soul_markdown":"` + strings.Repeat("a", persona.MaxAgentChangeBytes) + `"}`
	for _, input := range []string{oversized, `{"id":"orb","name":"Orb","soul_markdown":"x"}`, `{"name":" ","soul_markdown":"x"}`, `{"name":"Kitty"}`, `{"name":"Kitty","soul_markdown":"x","avatar":"y"}`} {
		if res := run(t, tool, "orb", input); res.OK {
			t.Fatalf("%.60s = %#v; want rejection", input, res)
		}
	}
	if len(svc.People()) != 1 {
		t.Fatal("rejected saves changed the roster")
	}
	for _, step := range []struct{ input, want string }{
		{`{"name":"Kitty","job":"merge","soul_markdown":"one"}`, `{"id":"kitty","name":"Kitty","job":"merge"}`},
		{`{"id":"kitty","name":"Kit","soul_markdown":"two"}`, `{"id":"kitty","name":"Kit","job":"merge"}`},
		{`{"id":"kitty","name":"Kit","job":"","soul_markdown":"two"}`, `{"id":"kitty","name":"Kit","job":""}`},
	} {
		if res := run(t, tool, "orb", step.input); !res.OK || res.Output != step.want {
			t.Fatalf("%s = %#v, want %s", step.input, res, step.want)
		}
	}
	tool.Personas = nil
	if res := run(t, tool, "orb", `{"name":"Kitty","soul_markdown":"x"}`); res.OK {
		t.Fatal("saved without a persona service")
	}
}

func TestProposeSoulUpdate(t *testing.T) {
	svc := personaService(t)
	tool := ProposeSoulUpdate{Personas: svc, Sessions: fakeStore{sessions: map[string]session.Session{
		"main":   {ID: "main", PersonaID: "orb"},
		"child":  {ID: "child", PersonaID: "orb", ParentSessionID: "main"},
		"auto":   {ID: "auto", PersonaID: "orb", Origin: "autonomy"},
		"inbox":  {ID: "inbox", PersonaID: "orb", Origin: "inbox"},
		"minako": {ID: "minako", PersonaID: "minako"},
	}}, SessionID: "main"}
	const input = `{"soul_markdown":"next","reason":"test"}`
	if res := run(t, tool, "main", input); !res.OK || !strings.Contains(res.Output, `"status":"proposed"`) {
		t.Fatalf("main orb propose = %#v", res)
	}
	if reviews, err := svc.Reviews(t.Context()); err != nil || len(reviews) != 1 {
		t.Fatalf("reviews = %v, %v", reviews, err)
	}
	big := `{"soul_markdown":"` + strings.Repeat("a", persona.MaxProposalBytes+1) + `","reason":"r"}`
	if res := run(t, tool, "main", big); res.OK || res.Output != "proposed SOUL exceeds size limit" {
		t.Fatalf("oversized = %#v", res)
	}
	if res := run(t, tool, "main", `{"soul_markdown":"x","reason":"r","id":"other"}`); res.OK {
		t.Fatal("accepted an unknown field")
	}
	for _, id := range []string{"child", "auto", "inbox", "minako"} {
		tool.SessionID = id
		if res := run(t, tool, id, input); res.OK {
			t.Fatalf("session %s should be rejected, got %#v", id, res)
		}
	}
}
