package persona

import (
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"testing"
)

func write(t *testing.T, path, body string) {
	t.Helper()
	ok(t, os.MkdirAll(filepath.Dir(path), 0o700))
	ok(t, os.WriteFile(path, []byte(body), 0o600))
}

func TestImportMatchesRosterFixture(t *testing.T) {
	raw, err := os.ReadFile("testdata/roster.json")
	ok(t, err)
	var cases []struct {
		Name    string          `json:"name"`
		Saved   json.RawMessage `json:"saved"`
		Members []Person        `json:"members"`
	}
	ok(t, json.Unmarshal(raw, &cases))
	for _, tc := range cases {
		t.Run(tc.Name, func(t *testing.T) {
			dir := t.TempDir()
			write(t, filepath.Join(dir, "cometline-desktop.json"), `{"app":{"personas":{"custom":`+string(tc.Saved)+`}}}`)
			s := newService(t)
			ok(t, s.ImportLegacy(t.Context(), LegacySource{DataDir: dir, Home: dir}))
			if got := s.People(); !slices.Equal(got, tc.Members) {
				t.Errorf("People() = %+v, want %+v", got, tc.Members)
			}
		})
	}
}

func TestImportLegacyOnce(t *testing.T) {
	ctx := t.Context()
	dir := t.TempDir()
	nova := filepath.Join(dir, "personas", "nova")
	write(t, filepath.Join(nova, "SOUL.md"), "nova soul\n")
	write(t, filepath.Join(nova, "avatar.png"), "a")
	write(t, filepath.Join(nova, "SOUL.proposed.md"), "next\n")
	write(t, filepath.Join(nova, "SOUL.proposal.json"), `{"reason":"r","proposed_at":5,"base_hash":"`+hashText("nova soul\n")+`"}`)
	write(t, filepath.Join(nova, "history", "1-abc.md"), "old\n")
	write(t, filepath.Join(dir, "personas", ".requests", "desktop.pid"), "1")
	write(t, filepath.Join(dir, "outside.md"), "outside soul")
	desktop := `{"app":{"personaId":"nova","personas":{
	  "custom":[
	    {"id":"nova","name":"Nova","job":"notes","soulPath":"/moved/away/personas/nova/SOUL.md","avatarPath":"/moved/away/personas/nova/avatar.png","createdAt":42},
	    {"id":"kit","name":"Kit","soulPath":"~/outside.md","avatarToken":"f:pebble:curio","createdAt":7}],
	  "preferences":{"nova":{"defaultModel":{"providerId":"p","modelId":"m"},"modelImported":true,
	    "heroComposer":{"presetId":"blue","glowColor":"#64b6f4","ringColor":"#4a9de8"},
	    "discord":{"enabled":true,"botToken":"tok","allowedUsers":["u"]}}}}}}`
	path := filepath.Join(dir, "cometline-desktop.json")
	write(t, path, desktop)

	s := newService(t)
	src := LegacySource{DataDir: dir, Home: dir}
	ok(t, s.ImportLegacy(ctx, src))
	r := must[Roster](t)(s.Roster(ctx))
	m, _ := r.FindMember("nova")
	if m.CreatedAt != 42 || m.Job != "notes" || m.AvatarRevision == "" {
		t.Fatalf("nova = %+v", m)
	}
	if k, _ := r.FindMember("kit"); k.AvatarToken != "f:pebble:curious" {
		t.Fatalf("kit = %+v", k)
	}
	if soul := must[string](t)(s.Soul(ctx, "kit")); soul != "outside soul" {
		t.Fatalf("kit soul = %q", soul)
	}
	p := r.Preferences["nova"]
	if p.DefaultModel.ModelID != "m" || p.Glow.PresetID != "blue" || p.Discord.BotToken != "tok" || !p.ModelImported {
		t.Fatalf("prefs = %+v", p)
	}
	reviews := must[[]SoulHistory](t)(s.Histories(ctx))
	if len(reviews) != 1 || len(reviews[0].History) != 2 || reviews[0].History[1] != (HistoryItem{ID: "proposal-5", CreatedAt: 5, Proposed: true}) {
		t.Fatalf("reviews = %+v", reviews)
	}
	if raw, _ := os.ReadFile(path); string(raw) != desktop {
		t.Fatal("import changed the source file")
	}

	ok(t, s.Delete(ctx, "nova"))
	ok(t, New(s.store).ImportLegacy(ctx, src))
	if _, back := must[Roster](t)(s.Roster(ctx)).FindMember("nova"); back {
		t.Fatal("second import restored a deleted persona")
	}
}

func TestImportLegacyGlowFromCombinedFile(t *testing.T) {
	dir := t.TempDir()
	write(t, filepath.Join(dir, "cometline-settings.json"), `{"app":{"personaId":"souma"},"appearance":{"heroComposer":{"glowColor":"#ABC","ringColor":"#123456"},"heroComposerByPersona":{"orb":{"glowColor":"#f43f5e","ringColor":"#fb7185"}}}}`)
	s := newService(t)
	ok(t, s.ImportLegacy(t.Context(), LegacySource{DataDir: dir, Home: dir}))
	prefs := must[Roster](t)(s.Roster(t.Context())).Preferences
	if g := prefs["orb"].Glow; g == nil || g.PresetID != "rose" || g.CustomPreset != nil {
		t.Fatalf("orb glow = %+v", g)
	}
	if g := prefs["souma"].Glow; g == nil || g.PresetID != "clay" || g.CustomPreset == nil || g.CustomPreset.GlowColor != "#aabbcc" {
		t.Fatalf("souma glow = %+v", g)
	}
}

func TestImportLegacyRetriesAfterFailure(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "cometline-desktop.json")
	write(t, path, `{broken`)
	s := newService(t)
	src := LegacySource{DataDir: dir, Home: dir}
	if err := s.ImportLegacy(t.Context(), src); err == nil {
		t.Fatal("expected an error for a broken file")
	}
	write(t, path, `{"app":{"personas":{"custom":[{"id":"nova","name":"Nova"}]}}}`)
	ok(t, s.ImportLegacy(t.Context(), src))
	if len(s.People()) != 2 {
		t.Fatal("retry did not import")
	}
}
