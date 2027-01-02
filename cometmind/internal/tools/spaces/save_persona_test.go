package spaces

import (
	"context"
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"strconv"
	"strings"
	"testing"
	"time"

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

type changeFixture struct {
	Request  personaChange       `json:"request"`
	Saved    personaChangeResult `json:"saved"`
	Rejected personaChangeResult `json:"rejected"`
}

func loadChangeFixture(t *testing.T) changeFixture {
	t.Helper()
	raw, err := os.ReadFile(filepath.Join("testdata", "persona_change.json"))
	if err != nil {
		t.Fatal(err)
	}
	var fixture changeFixture
	if err := json.Unmarshal(raw, &fixture); err != nil {
		t.Fatal(err)
	}
	return fixture
}

func orbSaveTool(t *testing.T) (SavePersona, context.Context, string) {
	t.Helper()
	dir := t.TempDir()
	t.Setenv("COMETMIND_DATA_DIR", dir)
	tool := SavePersona{Sessions: fakeStore{sessions: map[string]session.Session{"from": {ID: "from", PersonaID: "orb"}}}, SessionID: "from"}
	return tool, toolkit.WithToolSession(context.Background(), "from"), dir
}

func openMailbox(t *testing.T, data string, pid int) string {
	t.Helper()
	dir := filepath.Join(data, "personas", changeRequestDir)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, changeDesktopPID), []byte(strconv.Itoa(pid)), 0o600); err != nil {
		t.Fatal(err)
	}
	return dir
}

// fakeDesktop claims requests the way Electron does and answers with reply.
// A nil reply claims the request and never answers.
func fakeDesktop(t *testing.T, dir string, reply func(personaChange) *personaChangeResult) <-chan personaChange {
	t.Helper()
	seen := make(chan personaChange, 8)
	done := make(chan struct{})
	stopped := make(chan struct{})
	t.Cleanup(func() { close(done); <-stopped })
	go func() {
		defer close(stopped)
		for {
			select {
			case <-done:
				return
			case <-time.After(5 * time.Millisecond):
			}
			requests, _ := filepath.Glob(filepath.Join(dir, "*"+changeRequestSuffix))
			for _, request := range requests {
				base := strings.TrimSuffix(request, changeRequestSuffix)
				claimed := base + ".claimed.json"
				if os.Rename(request, claimed) != nil {
					continue
				}
				raw, err := os.ReadFile(claimed)
				if err != nil {
					t.Error(err)
					return
				}
				var change personaChange
				if err := json.Unmarshal(raw, &change); err != nil {
					t.Error(err)
					return
				}
				seen <- change
				outcome := reply(change)
				if outcome == nil {
					continue
				}
				out, _ := json.Marshal(outcome)
				if err := publishChange(base+".out", base+changeResultSuffix, out); err != nil {
					t.Error(err)
					return
				}
				_ = os.Remove(claimed)
			}
		}
	}()
	return seen
}

func assertOnlyPID(t *testing.T, dir string) {
	t.Helper()
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 1 || entries[0].Name() != changeDesktopPID {
		t.Fatalf("mailbox left behind %v", entries)
	}
}

func TestSavePersonaSubmitsChangeAndReportsOutcome(t *testing.T) {
	fixture := loadChangeFixture(t)
	tool, ctx, data := orbSaveTool(t)
	dir := openMailbox(t, data, os.Getpid())
	seen := fakeDesktop(t, dir, func(personaChange) *personaChangeResult { return &fixture.Saved })

	r, err := tool.Execute(ctx, json.RawMessage(`{"name":" Kitty ","job":"merge a green PR","soul_markdown":"first\n"}`))
	if err != nil || !r.OK {
		t.Fatalf("save = %#v, %v", r, err)
	}
	if got := <-seen; !reflect.DeepEqual(got, fixture.Request) {
		t.Fatalf("request = %#v, want %#v", got, fixture.Request)
	}
	var card personaCard
	if err := json.Unmarshal([]byte(r.Output), &card); err != nil || card != fixture.Saved.Persona {
		t.Fatalf("card = %q, %v", r.Output, err)
	}
	for _, path := range []string{"cometline-desktop.json", filepath.Join("personas", "kitty")} {
		if _, err := os.Stat(filepath.Join(data, path)); !os.IsNotExist(err) {
			t.Fatalf("tool wrote %s directly: %v", path, err)
		}
	}
	assertOnlyPID(t, dir)
}

func TestSavePersonaKeepsCreateOrEditAndJobMeaning(t *testing.T) {
	tool, ctx, data := orbSaveTool(t)
	dir := openMailbox(t, data, os.Getpid())
	seen := fakeDesktop(t, dir, func(c personaChange) *personaChangeResult {
		return &personaChangeResult{OK: true, Persona: personaCard{ID: c.ID, Name: c.Name}}
	})
	empty := ""
	for _, step := range []struct {
		input, id string
		job       *string
	}{
		{`{"name":"My Kitty","soul_markdown":"a"}`, "my-kitty", nil},
		{`{"id":"Other Id","name":"My Kitty","job":"","soul_markdown":"b"}`, "other-id", &empty},
	} {
		r, err := tool.Execute(ctx, json.RawMessage(step.input))
		if err != nil || !r.OK {
			t.Fatalf("save = %#v, %v", r, err)
		}
		got := <-seen
		if got.ID != step.id || !reflect.DeepEqual(got.Job, step.job) {
			t.Fatalf("%s sent %#v", step.input, got)
		}
	}
}

func TestSavePersonaReportsFailures(t *testing.T) {
	fixture := loadChangeFixture(t)
	input := json.RawMessage(`{"name":"Kitty","soul_markdown":"first"}`)
	for _, tc := range []struct {
		name  string
		setup func(t *testing.T, data string)
		want  string
	}{
		{"no desktop", func(*testing.T, string) {}, errNoDesktop.Error()},
		{"dead desktop", func(t *testing.T, data string) {
			cmd := exec.Command("true")
			if err := cmd.Run(); err != nil {
				t.Fatal(err)
			}
			openMailbox(t, data, cmd.Process.Pid)
		}, errNoDesktop.Error()},
		{"symlinked mailbox", func(t *testing.T, data string) {
			target := openMailbox(t, t.TempDir(), os.Getpid())
			if err := os.MkdirAll(filepath.Join(data, "personas"), 0o700); err != nil {
				t.Fatal(err)
			}
			if err := os.Symlink(target, filepath.Join(data, "personas", changeRequestDir)); err != nil {
				t.Fatal(err)
			}
		}, errNoDesktop.Error()},
		{"rejected", func(t *testing.T, data string) {
			fakeDesktop(t, openMailbox(t, data, os.Getpid()), func(personaChange) *personaChangeResult { return &fixture.Rejected })
		}, fixture.Rejected.Error},
		{"not picked up", func(t *testing.T, data string) {
			dir := openMailbox(t, data, os.Getpid())
			t.Cleanup(func() { assertOnlyPID(t, dir) })
		}, errChangeTimeout.Error()},
		{"claimed without reply", func(t *testing.T, data string) {
			fakeDesktop(t, openMailbox(t, data, os.Getpid()), func(personaChange) *personaChangeResult { return nil })
		}, errChangeUnknown.Error()},
	} {
		t.Run(tc.name, func(t *testing.T) {
			tool, ctx, data := orbSaveTool(t)
			tool.wait = 500 * time.Millisecond
			tc.setup(t, data)
			r, err := tool.Execute(ctx, input)
			if err != nil || r.OK || r.Output != tc.want {
				t.Fatalf("save = %#v, %v; want %q", r, err, tc.want)
			}
		})
	}
}

func TestSavePersonaRejectsInvalidInput(t *testing.T) {
	tool, ctx, data := orbSaveTool(t)
	dir := openMailbox(t, data, os.Getpid())
	oversized := `{"name":"Kitty","soul_markdown":"` + strings.Repeat("a", maxChangeBytes) + `"}`
	for _, input := range []string{oversized, `{"name":" ","soul_markdown":"x"}`, `{"name":"Kitty"}`, `{"name":"Kitty","soul_markdown":"x","avatar":"y"}`} {
		r, err := tool.Execute(ctx, json.RawMessage(input))
		if err != nil || r.OK {
			t.Fatalf("%s = %#v, %v; want rejection", input, r, err)
		}
	}
	assertOnlyPID(t, dir)
}
