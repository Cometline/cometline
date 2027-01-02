package cmd

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/Cometline/cometline/cometmind/internal/event"
	"github.com/Cometline/cometline/cometmind/internal/gateway"
	"github.com/Cometline/cometline/cometmind/internal/jobs"
	"github.com/Cometline/cometline/cometmind/internal/runtime"
	"github.com/Cometline/cometline/cometmind/internal/session"
)

func TestFilterJobsByQuery(t *testing.T) {
	items := []jobs.Job{
		{ID: "job-alpha", Description: "Refactor the router"},
		{ID: "job-beta", Description: "Write release notes"},
	}
	tests := []struct {
		query string
		want  []string
	}{
		{query: "", want: []string{"job-alpha", "job-beta"}},
		{query: "  BETA ", want: []string{"job-beta"}},
		{query: "router", want: []string{"job-alpha"}},
		{query: "missing", want: nil},
	}
	for _, tt := range tests {
		got := filterJobsByQuery(items, tt.query)
		if len(got) != len(tt.want) {
			t.Fatalf("filterJobsByQuery(%q) = %d jobs, want %d", tt.query, len(got), len(tt.want))
		}
		for i, job := range got {
			if job.ID != tt.want[i] {
				t.Fatalf("filterJobsByQuery(%q)[%d] = %q, want %q", tt.query, i, job.ID, tt.want[i])
			}
		}
	}
}

type recordingRunner struct {
	sessions []session.Session
	paths    []string
}

func (r *recordingRunner) RunTurn(_ context.Context, sess session.Session, path string, _ gateway.InboundMessage, _ func(event.Event)) error {
	r.sessions = append(r.sessions, sess)
	r.paths = append(r.paths, path)
	return nil
}

func personaGatewayRuntime(t *testing.T, discord map[string]map[string]any) (*runtime.Runtime, string) {
	t.Helper()
	home := t.TempDir()
	data := filepath.Join(home, ".cometmind")
	t.Setenv("HOME", home)
	t.Setenv("COMETMIND_DATA_DIR", data)
	t.Setenv("ANTHROPIC_API_KEY", "test-key")
	if err := os.MkdirAll(data, 0o700); err != nil {
		t.Fatal(err)
	}
	prefs := map[string]any{}
	for id, cfg := range discord {
		prefs[id] = map[string]any{"discord": cfg}
	}
	raw, err := json.Marshal(map[string]any{"app": map[string]any{"personas": map[string]any{"preferences": prefs}}})
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(data, "cometline-desktop.json"), raw, 0o600); err != nil {
		t.Fatal(err)
	}
	rt, err := runtime.New(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = rt.Close() })
	return rt, home
}

func personaRouter(t *testing.T, rt *runtime.Runtime, id string) (*gateway.Router, *recordingRunner) {
	t.Helper()
	router := newGatewayRouter(rt, nil)
	router.Events = nil
	runner := &recordingRunner{}
	router.Runner = runner
	router.SetReplyHandler(func(context.Context, gateway.OutboundMessage) error { return nil })
	if err := scopeGatewayToPersona(context.Background(), rt, router, id); err != nil {
		t.Fatal(err)
	}
	return router, runner
}

func TestPersonaGatewayEnforcesItsOwnConfigAcrossReload(t *testing.T) {
	ctx := context.Background()
	ws := t.TempDir()
	cfg := map[string]any{
		"enabled": true, "allowedUsers": []string{"friend"}, "allowedChannels": []string{"chan"},
		"requireMention": true, "workspacePath": ws, "providerId": "pinned", "modelId": "pinned-model",
	}
	rt, _ := personaGatewayRuntime(t, map[string]map[string]any{"kitty": cfg, "orb": cfg})
	router, runner := personaRouter(t, rt, "kitty")
	if len(rt.Config.Gateway.Discord.AllowedUsers) != 0 {
		t.Fatal("shared allowlist should be empty in this test")
	}
	msg := gateway.InboundMessage{Platform: "discord", GuildID: "g", UserID: "friend", ChannelID: "chan", Text: "hi", Mentioned: true}

	for _, phase := range []string{"startup", "reload"} {
		if phase == "reload" {
			if err := rt.Reload(ctx); err != nil {
				t.Fatal(err)
			}
		}
		runner.sessions, runner.paths = nil, nil
		stranger, elsewhere, quiet := msg, msg, msg
		stranger.UserID, elsewhere.ChannelID, quiet.Mentioned = "stranger", "other", false
		for _, blocked := range []gateway.InboundMessage{stranger, elsewhere, quiet} {
			if err := router.HandleInbound(ctx, blocked); err != nil {
				t.Fatal(err)
			}
		}
		if len(runner.sessions) != 0 {
			t.Fatalf("%s: blocked message reached the agent", phase)
		}
		if router.Allowed(stranger) {
			t.Fatalf("%s: stranger is allowed", phase)
		}
		if _, _, err := router.HandleJobsSlash(ctx, stranger, ""); err == nil {
			t.Fatalf("%s: stranger listed jobs", phase)
		}
		if _, err := router.HandleCreateJobSlash(ctx, stranger, "job", "", ""); err == nil {
			t.Fatalf("%s: stranger created a job", phase)
		}
		if err := router.HandleInbound(ctx, msg); err != nil {
			t.Fatal(err)
		}
		if len(runner.sessions) != 1 {
			t.Fatalf("%s: allowed message ran %d turns", phase, len(runner.sessions))
		}
		got := runner.sessions[0]
		if got.PersonaID != "kitty" || got.ProviderID != "pinned" || got.ModelID != "pinned-model" || runner.paths[0] != ws {
			t.Fatalf("%s: session = %+v in %q", phase, got, runner.paths[0])
		}
	}

	other, otherRunner := personaRouter(t, rt, "orb")
	if err := other.HandleInbound(ctx, msg); err != nil {
		t.Fatal(err)
	}
	if len(otherRunner.sessions) != 1 || otherRunner.sessions[0].PersonaID != "orb" {
		t.Fatalf("second persona in the same channel got %+v", otherRunner.sessions)
	}
	if err := router.EnsureThreadSession(ctx, "discord", "friend", "chan", "thread"); err != nil {
		t.Fatal(err)
	}
	mapped, err := rt.Sessions.LookupGatewaySessionInSpace(ctx, "kitty", "discord", "friend", "chan", "thread")
	if err != nil {
		t.Fatal(err)
	}
	if sess, err := rt.Sessions.GetSession(ctx, mapped.CometmindSessionID); err != nil || sess.PersonaID != "kitty" {
		t.Fatalf("thread session = %+v, %v", sess, err)
	}

	if _, err := router.HandleCreateJobSlash(ctx, msg, "kitty job", "", ""); err != nil {
		t.Fatal(err)
	}
	ready, err := router.ListReadyJobs(ctx)
	if err != nil || len(ready) != 1 || ready[0].PersonaID != "kitty" {
		t.Fatalf("kitty jobs = %+v, %v", ready, err)
	}
	if reply, _, err := other.HandleJobsSlash(ctx, msg, ""); err != nil || strings.Contains(reply, "kitty job") {
		t.Fatalf("orb sees %q, %v", reply, err)
	}
	if _, _, err := other.HandleJobsSlash(ctx, msg, ready[0].ID); err == nil {
		t.Fatal("orb claimed kitty's job")
	}
}

func TestPersonaGatewayDefaultsWorkspace(t *testing.T) {
	rt, home := personaGatewayRuntime(t, map[string]map[string]any{"kitty": {"enabled": true}})
	shared := t.TempDir()
	rt.Config.Gateway.Discord.WorkspacePath = shared
	if router, _ := personaRouter(t, rt, "kitty"); router.DiscordConfig().WorkspacePath != shared {
		t.Fatalf("workspace = %q, want shared default", router.DiscordConfig().WorkspacePath)
	}
	rt.Config.Gateway.Discord.WorkspacePath = ""
	if router, _ := personaRouter(t, rt, "kitty"); router.DiscordConfig().WorkspacePath != filepath.Join(home, "Cometline") {
		t.Fatalf("workspace = %q, want ~/Cometline", router.DiscordConfig().WorkspacePath)
	}
	if err := scopeGatewayToPersona(context.Background(), rt, newGatewayRouter(rt, nil), "missing"); err == nil {
		t.Fatal("expected an error for an unknown persona")
	}
}
