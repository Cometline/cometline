package persona

import (
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/Cometline/cometline/cometmind/internal/session"
	"github.com/Cometline/cometline/cometmind/internal/sqlite"
)

func writeIn(t *testing.T, dir, name, body string) {
	t.Helper()
	ok(t, os.WriteFile(filepath.Join(dir, name), []byte(body), 0o600))
}

func TestIsNewProfile(t *testing.T) {
	dir := t.TempDir()
	fresh := func(created bool) bool {
		return must[bool](t)(isNewProfile(ProfileSource{DataDir: dir, DesktopCreated: created}))
	}
	if !fresh(false) {
		t.Fatal("empty profile is not new")
	}
	writeIn(t, dir, "cometline-settings.json", `{"providers":[]}`)
	writeIn(t, dir, "cometline-desktop.json", `{"app":{}}`)
	if fresh(false) || !fresh(true) {
		t.Fatal("desktop settings misjudged")
	}
	writeIn(t, dir, "cometline-settings.json", `{"app":{"personaId":"minako"}}`)
	ok(t, os.Remove(filepath.Join(dir, "cometline-desktop.json")))
	if fresh(false) || fresh(true) {
		t.Fatal("combined settings counted as new")
	}
}

func TestInstallStarters(t *testing.T) {
	ctx := t.Context()
	s := newService(t)
	src := ProfileSource{DataDir: t.TempDir()}
	members := func(s *Service) []string { return ids(must[Roster](t)(s.Roster(ctx)).Members) }
	ok(t, s.ImportLegacy(ctx, LegacySource{DataDir: src.DataDir}))
	ok(t, s.InstallStarters(ctx, src))
	if got := members(s); !slices.Equal(got, []string{"orb", "minako", "souma"}) {
		t.Fatalf("members = %v", got)
	}
	for _, id := range []string{"minako", "souma"} {
		m, _ := must[Roster](t)(s.Roster(ctx)).FindMember(id)
		b, _ := findBuiltin(id)
		if m.AvatarToken != "f:"+id+":cobalt" || m.Job != "" || must[string](t)(s.Prompt(ctx, id)) != strings.TrimSpace(b.soul()) {
			t.Fatalf("member = %+v", m)
		}
	}
	ok(t, s.Delete(ctx, "souma"))
	ok(t, s.InstallStarters(ctx, src))
	if got := members(s); !slices.Equal(got, []string{"orb", "minako"}) {
		t.Fatalf("after delete = %v", got)
	}

	old := newService(t)
	used := ProfileSource{DataDir: t.TempDir()}
	writeIn(t, used.DataDir, "cometline-desktop.json", `{}`)
	ok(t, old.InstallStarters(ctx, used))
	used.DesktopCreated = true
	ok(t, old.InstallStarters(ctx, used))
	if got := members(old); !slices.Equal(got, []string{"orb"}) {
		t.Fatalf("existing profile = %v", got)
	}

	shaped := newService(t)
	must[Persona](t)(shaped.Save(ctx, SaveRequest{ID: "souma", Name: "Ren", Soul: "x"}))
	ok(t, shaped.InstallStarters(ctx, src))
	if got := members(shaped); !slices.Equal(got, []string{"orb", "souma"}) {
		t.Fatalf("shaped profile = %v", got)
	}

	kept := newService(t)
	ok(t, kept.store.Update(ctx, func(tx Tx) error { return tx.PutProfile(Profile{ID: "souma", Name: "Ren", Soul: "x"}) }))
	kept.SetFallbackSoul("host")
	ok(t, kept.InstallStarters(ctx, src))
	if m, _ := must[Roster](t)(kept.Roster(ctx)).FindMember("souma"); m.Name != "Ren" {
		t.Fatalf("replaced %+v", m)
	}
	if got := must[string](t)(kept.PromptOr(ctx, "minako", "host")); got != "host" {
		t.Fatalf("prompt = %q", got)
	}
}

func TestInstallStartersSkipsUsedProfiles(t *testing.T) {
	ctx := t.Context()
	src := ProfileSource{DataDir: t.TempDir()}
	conn, err := sqlite.Open(ctx, filepath.Join(src.DataDir, "p.db"))
	ok(t, err)
	defer conn.Close()
	s := New(NewSQLiteStore(conn))
	sessions := session.New(conn)
	ws := must[session.Workspace](t)(sessions.EnsureWorkspace(ctx, src.DataDir))
	if must[bool](t)(s.UsedBefore(ctx)) {
		t.Fatal("a registered workspace counted as use")
	}
	must[session.Session](t)(sessions.NewSession(ctx, ws.ID, "m", "p"))
	if !must[bool](t)(s.UsedBefore(ctx)) {
		t.Fatal("a session did not count as use")
	}
	ok(t, s.InstallStarters(ctx, src))
	pruned := newService(t)
	ok(t, pruned.InstallStarters(ctx, ProfileSource{DataDir: src.DataDir, UsedBefore: true}))
	for _, svc := range []*Service{s, pruned} {
		if got := ids(must[Roster](t)(svc.Roster(ctx)).Members); !slices.Equal(got, []string{"orb"}) {
			t.Fatalf("members = %v", got)
		}
	}
}
