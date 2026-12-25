package inboxworker

import (
	"errors"
	"testing"

	"github.com/Cometline/cometline/cometmind/internal/agent"
	"github.com/Cometline/cometline/cometmind/internal/config"
	"github.com/Cometline/cometline/cometmind/internal/event"
	"github.com/Cometline/cometline/cometmind/internal/inbox"
	"github.com/Cometline/cometline/cometmind/internal/jobs"
	"github.com/Cometline/cometline/cometmind/internal/session"
	"github.com/Cometline/cometline/cometmind/internal/sqlite"
	"github.com/Cometline/cometline/cometmind/internal/tools"
)

func TestInboxRepliesRunAsSourceOwner(t *testing.T) {
	ctx := t.Context()
	conn, err := sqlite.Open(ctx, ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	w := &Worker{Inbox: inbox.NewService(conn), Sessions: session.New(conn), Jobs: jobs.NewService(conn, nil, nil)}
	ws, err := w.Sessions.EnsureWorkspace(ctx, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	source, err := w.Sessions.NewSessionInSpace(ctx, ws.ID, "m", "p", "user", "souma")
	if err != nil {
		t.Fatal(err)
	}
	job, err := w.Jobs.Create(ctx, jobs.CreateInput{Description: "run", PersonaID: "nova"})
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct{ sessionID, jobID, want string }{
		{source.ID, "", "souma"},
		{"", job.ID, "nova"},
		{"", "", "minako"},
	} {
		msg, err := w.Inbox.Create(ctx, inbox.CreateInput{
			Title: "question", Body: "reply", WorkspaceID: ws.ID, SessionID: tc.sessionID, JobID: tc.jobID,
		})
		if err != nil {
			t.Fatal(err)
		}
		if _, err := w.Inbox.Reply(ctx, msg.ID, "yes"); err != nil {
			t.Fatal(err)
		}
		var owner string
		w.NewRunner = func(sess session.Session, _ string, _ *tools.Registry, _ int) (*agent.Runner, error) {
			owner = sess.PersonaID
			return nil, errors.New("stop before provider")
		}
		w.processOne(ctx, msg)
		if owner != tc.want {
			t.Errorf("runner persona = %q, want %q", owner, tc.want)
		}
	}
}

func TestWorkerUpdateConfigSignalsReload(t *testing.T) {
	w := &Worker{}
	changed := w.reloadChannel()
	w.UpdateConfig(config.InboxConfig{PollIntervalSeconds: 15}, "model", "provider")

	select {
	case <-changed:
	default:
		t.Fatal("UpdateConfig did not signal the worker")
	}
	if got := w.configSnapshot().PollIntervalSeconds; got != 15 {
		t.Fatalf("poll interval = %d, want 15", got)
	}
	if w.DefaultModelID != "model" || w.DefaultProviderID != "provider" {
		t.Fatalf("defaults = %q/%q, want model/provider", w.DefaultModelID, w.DefaultProviderID)
	}
}

func TestWorkerRegistryOptionsFillsHookGaps(t *testing.T) {
	jobsSvc := &jobs.Service{}
	hub := event.NewHub()
	sess := session.Session{ID: "sess-1"}

	w := &Worker{Jobs: jobsSvc, Events: hub}
	if got := w.registryOptions(sess, "/ws"); got.Jobs != jobsSvc || got.MemoryEvents != hub || got.SessionID != "sess-1" {
		t.Fatalf("default options = %+v", got)
	}

	var hookPath string
	w.RegistryOptions = func(_ session.Session, workspacePath string) tools.RegistryOptions {
		hookPath = workspacePath
		return tools.RegistryOptions{SessionID: "  "}
	}
	got := w.registryOptions(sess, "/ws")
	if hookPath != "/ws" {
		t.Fatalf("hook workspace path = %q, want /ws", hookPath)
	}
	if got.Jobs != jobsSvc || got.MemoryEvents != hub || got.SessionID != "sess-1" {
		t.Fatalf("hook options = %+v, want worker services and session filled in", got)
	}
}
