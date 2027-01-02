package hiddenchild

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"reflect"
	"testing"

	cometsdk "github.com/Cometline/cometline/comet-sdk"
	"github.com/Cometline/cometline/cometmind/internal/db"
	"github.com/Cometline/cometline/cometmind/internal/session"
	"github.com/Cometline/cometline/cometmind/internal/tools"
	_ "modernc.org/sqlite"
)

func setup(t *testing.T) (*session.Service, Spec) {
	t.Helper()
	conn, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	conn.SetMaxOpenConns(1)
	t.Cleanup(func() { _ = conn.Close() })
	ctx := context.Background()
	if err := db.EnsureSchema(ctx, conn); err != nil {
		t.Fatal(err)
	}
	sessions := session.New(conn)
	ws, err := sessions.EnsureWorkspace(ctx, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	parent, err := sessions.NewSession(ctx, ws.ID, "chat-model", "chat-provider")
	if err != nil {
		t.Fatal(err)
	}
	return sessions, Spec{
		Parent: parent, Purpose: "merge", Kind: "skill_curator",
		ProviderID: "helper", ModelID: "helper-model",
		Prompt: "do it", SystemPrompt: "be careful", MaxSteps: 8,
	}
}

func assertNoChildren(t *testing.T, sessions *session.Service, parentID string) {
	t.Helper()
	children, err := sessions.ListChildSessions(context.Background(), parentID)
	if err != nil {
		t.Fatal(err)
	}
	if len(children) != 0 {
		t.Fatalf("children left behind: %+v", children)
	}
}

func TestRunCollectsCallsAndDeletesChild(t *testing.T) {
	sessions, spec := setup(t)
	runErr := errors.New("loop failed")
	prepared := false
	spec.BeforeRun = func(context.Context) error { prepared = true; return nil }
	host := New(sessions, func(ctx context.Context, child session.Session, _ *tools.Registry, maxSteps int, system string) error {
		if !prepared {
			t.Error("BeforeRun did not run first")
		}
		if child.ModelID != "helper-model" || child.ProviderID != "helper" || child.SubagentKind != "skill_curator" || maxSteps != 8 || system != "be careful" {
			t.Errorf("child = %+v steps = %d system = %q", child, maxSteps, system)
		}
		rows, err := sessions.ListMessageRows(ctx, child.ID)
		if err != nil || len(rows) != 1 || session.DisplayTextFromStoredContent(rows[0].Content) != "do it" {
			t.Errorf("seeded rows = %+v, err = %v", rows, err)
		}
		for i, name := range []string{"good", "bad", "unfinished"} {
			_, ids, err := sessions.AppendAssistantStep(ctx, child.ID, "", nil, []cometsdk.ToolCallBlock{{ID: name, Name: name, Input: json.RawMessage(`{}`)}}, nil)
			if err != nil {
				return err
			}
			if i < 2 {
				if _, err := sessions.AppendToolResultMessage(ctx, child.ID, ids[name], "out", i == 1); err != nil {
					return err
				}
			}
		}
		return runErr
	})

	got, err := host.Run(context.Background(), spec)
	if err != nil {
		t.Fatal(err)
	}
	if !errors.Is(got.RunErr, runErr) {
		t.Fatalf("RunErr = %v", got.RunErr)
	}
	succeeded := map[string]bool{}
	for _, c := range got.Calls {
		succeeded[c.Tool] = c.Succeeded
	}
	if want := map[string]bool{"good": true, "bad": false, "unfinished": false}; !reflect.DeepEqual(succeeded, want) {
		t.Fatalf("calls = %v, want %v", succeeded, want)
	}
	assertNoChildren(t, sessions, spec.Parent.ID)
}

func TestRunAbandonsUnpreparedChild(t *testing.T) {
	boom := errors.New("boom")
	for name, mutate := range map[string]func(*Spec){
		"missing model": func(s *Spec) { s.ModelID = "" },
		"before run":    func(s *Spec) { s.BeforeRun = func(context.Context) error { return boom } },
	} {
		t.Run(name, func(t *testing.T) {
			sessions, spec := setup(t)
			mutate(&spec)
			host := New(sessions, func(context.Context, session.Session, *tools.Registry, int, string) error {
				t.Error("child ran")
				return nil
			})
			if _, err := host.Run(context.Background(), spec); err == nil {
				t.Fatal("Run() error = nil")
			}
			assertNoChildren(t, sessions, spec.Parent.ID)
		})
	}
}

func TestRunDeletesChildAfterCancel(t *testing.T) {
	sessions, spec := setup(t)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	host := New(sessions, func(ctx context.Context, _ session.Session, _ *tools.Registry, _ int, _ string) error {
		cancel()
		return ctx.Err()
	})
	if _, err := host.Run(ctx, spec); err != nil {
		t.Fatal(err)
	}
	assertNoChildren(t, sessions, spec.Parent.ID)
}
