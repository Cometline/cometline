package inboxworker

import (
	"errors"
	"testing"

	"github.com/Cometline/cometline/cometmind/internal/agent"
	"github.com/Cometline/cometline/cometmind/internal/config"
	"github.com/Cometline/cometline/cometmind/internal/inbox"
	"github.com/Cometline/cometline/cometmind/internal/jobs"
	"github.com/Cometline/cometline/cometmind/internal/runstate"
	"github.com/Cometline/cometline/cometmind/internal/session"
	"github.com/Cometline/cometline/cometmind/internal/sqlite"
	"github.com/Cometline/cometline/cometmind/internal/turn"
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
		w.Turns = turn.New(ctx, turn.Deps{
			Sessions: w.Sessions,
			Leases:   runstate.New(conn),
			NewRunner: func(spec turn.RunnerSpec) (agent.TurnExecutor, error) {
				if spec.Kind != turn.Inbox {
					t.Errorf("turn kind = %v, want a hidden inbox turn", spec.Kind)
				}
				owner = spec.Session.PersonaID
				return nil, errors.New("stop before provider")
			},
		})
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
