package runtime

import (
	"os"
	"sync"
	"testing"

	"github.com/Cometline/cometline/cometmind/internal/event"
	"github.com/Cometline/cometline/cometmind/internal/gatewaysup"
	"github.com/Cometline/cometline/cometmind/internal/persona"
)

type fakeGateway struct {
	done chan struct{}
	once sync.Once
}

func (g *fakeGateway) Done() <-chan struct{}  { return g.done }
func (g *fakeGateway) Signal(os.Signal) error { return nil }
func (g *fakeGateway) Stop()                  { g.once.Do(func() { close(g.done) }) }

type fakeLauncher struct{ started []*fakeGateway }

func (l *fakeLauncher) Start(string) (gatewaysup.Process, error) {
	g := &fakeGateway{done: make(chan struct{})}
	l.started = append(l.started, g)
	return g, nil
}

func TestPersonaChangesDriveEventsAndGateways(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("HOME", dir)
	t.Setenv("COMETMIND_DATA_DIR", dir)
	ctx := t.Context()
	rt, err := New(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer rt.Close()
	set := func(token string) {
		t.Helper()
		patch := persona.PreferencePatch{Changes: persona.PreferenceChanges{Discord: persona.Set(persona.Discord{Enabled: true, BotToken: token})}}
		if _, err := rt.Personas.PatchPreferences(ctx, "orb", patch); err != nil {
			t.Fatal(err)
		}
	}
	set("one")
	l := &fakeLauncher{}
	rt.startGateways(ctx, l)
	if len(l.started) != 1 {
		t.Fatal("gateway did not start with the runtime")
	}
	sub := rt.Events.Subscribe()
	defer sub.Close()
	set("two")
	if ev := <-sub.Events; ev.Kind != event.KindPersonasChanged || ev.PersonaID != "orb" {
		t.Fatalf("event = %+v", ev)
	}
	if len(l.started) != 2 {
		t.Fatal("gateway did not restart on a config change")
	}
	if cfg, err := rt.DiscordConfigForPersona(ctx, "orb"); err != nil || cfg.BotToken != "two" || cfg.BotTokenEnv != "DISCORD_BOT_TOKEN" {
		t.Fatalf("cfg = %+v, %v", cfg, err)
	}
	_ = rt.Close()
	select {
	case <-l.started[1].done:
	default:
		t.Fatal("gateway outlived the runtime")
	}
}
