package persona

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/Cometline/cometline/cometmind/internal/settingsapply"
	"github.com/Cometline/cometline/cometmind/internal/sqlite"
)

const image = "data:image/png;base64,YQ=="

func ptr[T any](v T) *T { return &v }

func newService(t *testing.T) *Service {
	t.Helper()
	conn, err := sqlite.Open(t.Context(), filepath.Join(t.TempDir(), "p.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = conn.Close() })
	return New(NewSQLiteStore(conn))
}

func must[T any](t *testing.T) func(T, error) T {
	return func(v T, err error) T {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
		return v
	}
}

func ok(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

func wantErr(t *testing.T, err, kind error, text string) {
	t.Helper()
	if !errors.Is(err, kind) || !strings.Contains(err.Error(), text) {
		t.Fatalf("err = %v, want %v containing %q", err, kind, text)
	}
}

func ids(list []Persona) []string {
	out := []string{}
	for _, p := range list {
		out = append(out, p.ID)
	}
	return out
}

func TestRosterMembership(t *testing.T) {
	for _, tc := range []struct {
		saved           []string
		members, spaces []string
	}{
		{nil, []string{"orb"}, []string{"orb", "minako", "souma"}},
		{[]string{"nova"}, []string{"orb", "nova"}, []string{"orb", "minako", "souma", "nova"}},
		{[]string{"nova", "souma", "minako"}, []string{"orb", "nova", "souma", "minako"}, []string{"orb", "minako", "souma", "nova"}},
		{[]string{"nova", "orb"}, []string{"orb", "nova"}, []string{"orb", "minako", "souma", "nova"}},
		{[]string{"nova", "nova"}, []string{"orb", "nova"}, []string{"orb", "minako", "souma", "nova"}},
	} {
		var rows []Profile
		for _, id := range tc.saved {
			rows = append(rows, Profile{ID: id, Name: id})
		}
		r := buildRoster(rows)
		if !slices.Equal(ids(r.Members), tc.members) || !slices.Equal(ids(r.Spaces), tc.spaces) {
			t.Errorf("%v: members %v spaces %v", tc.saved, ids(r.Members), ids(r.Spaces))
		}
	}
}

func TestCompletePersona(t *testing.T) {
	orbJob := builtins[0].job
	for _, tc := range []struct {
		id    string
		saved *Profile
		want  Persona
	}{
		{"orb", nil, Persona{Name: "Orb", Job: orbJob, AvatarToken: "f:circle:cobalt", CanReset: true}},
		{"orb", &Profile{Name: "Boss", AvatarToken: "🌙"}, Persona{Name: "Boss", AvatarToken: "🌙", CanReset: true, Saved: true}},
		{"orb", &Profile{Name: "Orb"}, Persona{Name: "Orb", AvatarToken: "f:circle:cobalt", CanReset: true, Saved: true}},
		{"minako", nil, Persona{Name: "Minako", AvatarToken: "f:minako:cobalt", CanInstall: true}},
		{"souma", &Profile{Name: "Ren", Job: "Review"}, Persona{Name: "Ren", Job: "Review", AvatarToken: "f:souma:cobalt", CanDelete: true, Saved: true}},
		{"minako", &Profile{Name: "M", AvatarRevision: "r1"}, Persona{Name: "M", AvatarRevision: "r1", CanDelete: true, Saved: true}},
		{"nova", &Profile{Name: "Nova"}, Persona{Name: "Nova", AvatarToken: "f:" + defaultFaceShape("nova") + ":cobalt", CanDelete: true, Saved: true}},
		{"nova", &Profile{Name: "Nova", AvatarToken: "✦", AvatarRevision: "r1"}, Persona{Name: "Nova", AvatarToken: "✦", CanDelete: true, Saved: true}},
	} {
		tc.want.ID = tc.id
		tc.want.Builtin = tc.id != "nova"
		if got := complete(tc.id, tc.saved); got != tc.want {
			t.Errorf("%s: got %+v, want %+v", tc.id, got, tc.want)
		}
	}
}

func TestAvatarTokenFixture(t *testing.T) {
	raw, err := os.ReadFile("testdata/avatar-tokens.json")
	ok(t, err)
	var f struct {
		Tokens map[string]string `json:"tokens"`
		Seeds  map[string]string `json:"seeds"`
	}
	ok(t, json.Unmarshal(raw, &f))
	if len(f.Tokens) == 0 || len(f.Seeds) == 0 {
		t.Fatal("empty fixture")
	}
	for in, want := range f.Tokens {
		if got := sanitizeAvatarToken(in); got != want {
			t.Errorf("sanitizeAvatarToken(%q) = %q, want %q", in, got, want)
		}
	}
	for seed, want := range f.Seeds {
		if got := defaultFaceShape(seed); got != want {
			t.Errorf("defaultFaceShape(%q) = %q, want %q", seed, got, want)
		}
	}
}

func TestSlugAndIDs(t *testing.T) {
	if got := Slug(" ../My Persona/../../ "); got != "my-persona" {
		t.Errorf("Slug = %q", got)
	}
	if Slug("...") != "" || len(Slug(strings.Repeat("a", 60))) != 48 {
		t.Error("unexpected slug bounds")
	}
	rows := []Profile{{ID: "my-persona"}}
	if got := nextID("", "My Persona", rows, 1); got != "my-persona-2" {
		t.Errorf("nextID = %q", got)
	}
	if got := nextID("", "Souma", nil, 1); got != "souma-2" {
		t.Errorf("nextID = %q", got)
	}
	if got := nextID("", "月", nil, 1); got != "persona" {
		t.Errorf("nextID = %q", got)
	}
}

func TestDecodeAvatar(t *testing.T) {
	for _, mt := range []string{"png", "jpeg", "webp"} {
		a, err := decodeAvatar("data:image/" + mt + ";base64,YQ==")
		if err != nil || string(a.Data) != "a" {
			t.Errorf("%s: %v", mt, err)
		}
	}
	for _, bad := range []string{"data:image/jpg;base64,YQ==", "data:image/gif;base64,YQ==", "data:image/png;base64,not valid", "data:image/png;base64,YR=="} {
		_, err := decodeAvatar(bad)
		wantErr(t, err, ErrInvalid, "PNG")
	}
	big := base64.StdEncoding.EncodeToString(make([]byte, MaxAvatarBytes+1))
	_, err := decodeAvatar("data:image/png;base64," + big)
	wantErr(t, err, ErrInvalid, "20 MB")
}

func TestSaveRules(t *testing.T) {
	ctx := t.Context()
	s := newService(t)
	save := must[Persona](t)
	var changes []Change
	s.OnChange(func(c Change) { changes = append(changes, c) })

	if soul := must[string](t)(s.Prompt(ctx, "")); soul != strings.TrimSpace(builtins[1].soul()) || soul == "" {
		t.Fatal("legacy sessions should use Minako's shipped SOUL")
	}
	_, err := s.Prompt(ctx, "ghost")
	wantErr(t, err, ErrNotFound, "ghost")

	orb := save(s.Save(ctx, SaveRequest{ID: "orb", Name: "Orb", Soul: "mine"}))
	if orb.Job != builtins[0].job {
		t.Fatalf("first orb override job = %q", orb.Job)
	}
	save(s.Save(ctx, SaveRequest{ID: "orb", Name: "Orb", Soul: "mine", Job: ptr("")}))
	if orb = save(s.Save(ctx, SaveRequest{ID: "orb", Name: "Orb", Soul: "again"})); orb.Job != "" {
		t.Fatalf("cleared job came back: %q", orb.Job)
	}

	nova := save(s.Save(ctx, SaveRequest{Name: " Nova ", Soul: " first ", Job: ptr(" notes "), AvatarDataURL: ptr(image)}))
	if nova.ID != "nova" || nova.Job != "notes" || nova.AvatarToken != "" || nova.AvatarRevision == "" {
		t.Fatalf("nova = %+v", nova)
	}
	if soul := must[string](t)(s.Soul(ctx, "nova")); soul != "first\n" {
		t.Fatalf("soul = %q", soul)
	}
	before := len(changes)
	_, err = s.Save(ctx, SaveRequest{ID: "nova", Name: "X", Soul: "second", Job: ptr("y"), ExpectedJob: ptr("old")})
	wantErr(t, err, ErrConflict, "Persona job changed.")
	_, err = s.Save(ctx, SaveRequest{ID: "gone", Name: "X", Soul: "s", RequireExisting: true})
	wantErr(t, err, ErrNotFound, "not found")
	_, err = s.Save(ctx, SaveRequest{ID: "nova", Name: "X", Soul: "s", AvatarToken: ptr("f:nope:nope")})
	wantErr(t, err, ErrInvalid, "Invalid avatar token.")
	_, err = s.Save(ctx, SaveRequest{ID: "nova", Name: "X", Soul: "s", AvatarToken: ptr("✦"), AvatarDataURL: ptr(image)})
	wantErr(t, err, ErrInvalid, "one avatar")
	_, err = s.Save(ctx, SaveRequest{Name: " ", Soul: "s"})
	wantErr(t, err, ErrInvalid, "name")
	_, err = s.Save(ctx, SaveRequest{Name: "x", Soul: " "})
	wantErr(t, err, ErrInvalid, "SOUL")
	if len(changes) != before {
		t.Fatal("rejected saves notified listeners")
	}

	kept := save(s.Save(ctx, SaveRequest{ID: "nova", Name: "Nova", Soul: "second", AvatarToken: ptr("")}))
	if kept != nova {
		t.Fatalf("omitted fields changed: %+v", kept)
	}
	face := save(s.Save(ctx, SaveRequest{ID: "nova", Name: "Nova", Soul: "second", AvatarToken: ptr("f:pebble:curio")}))
	if face.AvatarToken != "f:pebble:curious" || face.AvatarRevision != "" {
		t.Fatalf("face = %+v", face)
	}
	_, err = s.Avatar(ctx, "nova")
	wantErr(t, err, ErrNotFound, "Avatar")
	if r := must[Roster](t)(s.Roster(ctx)); r.Revision != int64(len(changes)) {
		t.Fatalf("revision = %d, changes = %d", r.Revision, len(changes))
	}
}

func TestInstallRaceResetAndDelete(t *testing.T) {
	ctx := t.Context()
	s := newService(t)
	var wg sync.WaitGroup
	errs := make([]error, 4)
	for i := range errs {
		wg.Go(func() { _, errs[i] = s.Install(ctx, "souma") })
	}
	wg.Wait()
	won := 0
	for _, err := range errs {
		if err == nil {
			won++
		} else {
			wantErr(t, err, ErrConflict, "already installed")
		}
	}
	if won != 1 {
		t.Fatalf("%d installs won", won)
	}
	_, err := s.Install(ctx, "nova")
	wantErr(t, err, ErrNotFound, "catalog")

	model := PreferencePatch{Changes: PreferenceChanges{DefaultModel: Set(Model{"openai", "gpt"})}}
	patch := must[Roster](t)
	patch(s.PatchPreferences(ctx, "souma", model))
	patch(s.PatchPreferences(ctx, "orb", model))
	must[Persona](t)(s.Save(ctx, SaveRequest{ID: "orb", Name: "Boss", Soul: "x"}))
	wantErr(t, s.Delete(ctx, "orb"), ErrInvalid, "Orb cannot be deleted.")
	wantErr(t, s.Delete(ctx, "minako"), ErrNotFound, "not found")
	wantErr(t, s.Reset(ctx, "nova"), ErrInvalid, "not built in")

	ok(t, s.Reset(ctx, "orb"))
	if soul := must[string](t)(s.Soul(ctx, "orb")); soul != builtins[0].soul() {
		t.Fatal("reset kept the edited SOUL")
	}
	ok(t, s.Delete(ctx, "souma"))
	r := must[Roster](t)(s.Roster(ctx))
	if !slices.Equal(ids(r.Members), []string{"orb"}) || len(r.Preferences) != 1 || r.Preferences["orb"].DefaultModel == nil {
		t.Fatalf("roster = %+v", r)
	}
}

func TestSaveFromAgent(t *testing.T) {
	ctx := t.Context()
	s := newService(t)
	save := must[Person](t)
	_, err := s.SaveFromAgent(ctx, "orb", AgentChange{Name: "kitty", Soul: strings.Repeat("a", MaxAgentChangeBytes)})
	wantErr(t, err, ErrInvalid, "1 MiB")
	_, err = s.SaveFromAgent(ctx, "souma", AgentChange{Name: "kitty", Soul: "s"})
	wantErr(t, err, ErrNotFound, "installed")
	must[Persona](t)(s.Save(ctx, SaveRequest{ID: "kitty", Name: "Kitty", Soul: "s", Job: ptr("j"), AvatarToken: ptr("✦")}))
	_, err = s.SaveFromAgent(ctx, "kitty", AgentChange{ID: "Orb", Soul: "s"})
	wantErr(t, err, ErrInvalid, "only orb")
	if got := save(s.SaveFromAgent(ctx, "orb", AgentChange{Name: "Kitty", Soul: "t"})); got != (Person{ID: "kitty", Name: "Kitty", Job: "j"}) {
		t.Fatalf("got %+v", got)
	}
	if got := save(s.SaveFromAgent(ctx, "kitty", AgentChange{ID: "kitty", Job: ptr("k")})); got != (Person{ID: "kitty", Name: "Kitty", Job: "k"}) {
		t.Fatalf("got %+v", got)
	}
	if soul := must[string](t)(s.Prompt(ctx, "kitty")); soul != "t" {
		t.Fatalf("soul = %q", soul)
	}
	m, _ := must[Roster](t)(s.Roster(ctx)).FindMember("kitty")
	if m.AvatarToken != "✦" {
		t.Fatal("agent save changed the avatar")
	}
	if !s.Installed(ctx, "kitty") || s.Installed(ctx, "souma") {
		t.Fatal("Installed mismatch")
	}
}

func decodePatch(t *testing.T, raw string) PreferencePatch {
	t.Helper()
	var p PreferencePatch
	ok(t, json.Unmarshal([]byte(raw), &p))
	return p
}

func TestPreferences(t *testing.T) {
	ctx := t.Context()
	s := newService(t)
	patch := func(raw string) Preferences {
		t.Helper()
		return must[Roster](t)(s.PatchPreferences(ctx, "orb", decodePatch(t, raw))).Preferences["orb"]
	}
	patch(`{"changes":{"default_model":{"provider_id":"openai","model_id":"gpt"}},"expected":{"default_model":null}}`)
	got := patch(`{"changes":{"glow":null}}`)
	if got.DefaultModel == nil || !got.ModelImported {
		t.Fatalf("prefs = %+v", got)
	}
	_, err := s.PatchPreferences(ctx, "orb", decodePatch(t, `{"changes":{"default_model":null},"expected":{"default_model":null}}`))
	wantErr(t, err, ErrConflict, "Persona preferences changed.")
	_, err = s.PatchPreferences(ctx, "souma", decodePatch(t, `{"changes":{"glow":null}}`))
	wantErr(t, err, ErrNotFound, "Space no longer exists.")
	_, err = s.PatchPreferences(ctx, "orb", decodePatch(t, `{"changes":{"glow":{"preset_id":"neon"}}}`))
	wantErr(t, err, ErrInvalid, "glow")
	var bad PreferencePatch
	if json.Unmarshal([]byte(`{"changes":{"other":1}}`), &bad) == nil {
		t.Fatal("unknown field accepted")
	}
	if got = patch(`{"changes":{"default_model":null}}`); got.DefaultModel != nil || !got.ModelImported {
		t.Fatalf("prefs = %+v", got)
	}

	var last Change
	s.OnChange(func(c Change) { last = c })
	patch(`{"changes":{"discord":{"enabled":true,"bot_token":"secret"}}}`)
	if !last.Discord {
		t.Fatal("discord change not flagged")
	}
	r := must[Roster](t)(s.Roster(ctx))
	if r.Redacted().Preferences["orb"].Discord.BotToken != settingsapply.SecretSentinel || r.Preferences["orb"].Discord.BotToken != "secret" {
		t.Fatal("redaction failed")
	}
	got = patch(`{"changes":{"discord":{"enabled":true,"bot_token":"__REDACTED__","require_mention":true}},"expected":{"discord":{"enabled":true,"bot_token":"__REDACTED__"}}}`)
	if got.Discord.BotToken != "secret" || !got.Discord.RequireMention {
		t.Fatalf("sentinel lost the token: %+v", got.Discord)
	}
	if got = patch(`{"changes":{"discord":{"enabled":true}}}`); got.Discord.BotToken != "secret" {
		t.Fatal("omitted token lost the stored one")
	}
	if g := must[map[string]Discord](t)(s.Gateways(ctx)); g["orb"].BotToken != "secret" {
		t.Fatalf("gateways = %+v", g)
	}
	if got = patch(`{"changes":{"discord":{"enabled":true,"bot_token":""}}}`); got.Discord.BotToken != "" {
		t.Fatal("empty token did not clear")
	}
}

func TestLegacyModelImport(t *testing.T) {
	ctx := t.Context()
	s := newService(t)
	model := Model{"openai", "gpt"}
	imp := func(key string, f Field[Model]) (Preferences, error) {
		r, err := s.PatchPreferences(ctx, "orb", PreferencePatch{ImportKey: key, Changes: PreferenceChanges{DefaultModel: f}})
		return r.Preferences["orb"], err
	}
	_, err := imp("other:model", Set(model))
	wantErr(t, err, ErrInvalid, "Mismatched legacy model.")
	get := must[Preferences](t)
	if got := get(imp("openai:gpt", Clear[Model]())); !got.ModelImported || got.LegacyModelID != "openai:gpt" {
		t.Fatalf("got %+v", got)
	}
	if got := get(imp("openai:gpt", Set(model))); got.DefaultModel == nil || got.LegacyModelID != "" {
		t.Fatalf("got %+v", got)
	}
	get(imp("openai:gpt", Set(model)))
	if r := must[Roster](t)(s.Roster(ctx)); r.Revision != 2 {
		t.Fatalf("revision = %d", r.Revision)
	}
}

func TestAgentEditKeepsFallbackSoul(t *testing.T) {
	ctx := t.Context()
	s := newService(t)
	s.SetFallbackSoul("host soul")
	save := must[Person](t)
	save(s.SaveFromAgent(ctx, "orb", AgentChange{ID: "orb", Name: "Orby"}))
	save(s.SaveFromAgent(ctx, "orb", AgentChange{ID: "orb", Job: ptr("j")}))
	if got := must[string](t)(s.PromptOr(ctx, "orb", "host soul")); got != "host soul" {
		t.Fatalf("prompt = %q", got)
	}
	if got := must[string](t)(s.Prompt(ctx, "orb")); got != strings.TrimSpace(builtins[0].soul()) {
		t.Fatal("without a fallback the shipped SOUL should apply")
	}
	save(s.SaveFromAgent(ctx, "orb", AgentChange{ID: "orb", Soul: "own"}))
	h := must[[]SoulHistory](t)(s.Histories(ctx))
	if len(h) != 1 || len(h[0].History) != 1 {
		t.Fatalf("histories = %+v", h)
	}
	must[Persona](t)(s.Restore(ctx, "orb", h[0].History[0].ID))
	if got := must[string](t)(s.Prompt(ctx, "orb")); got != "host soul" {
		t.Fatalf("restored %q", got)
	}
}

func TestSoulHistory(t *testing.T) {
	ctx := t.Context()
	s := newService(t)
	histories := func() []SoulHistory { return must[[]SoulHistory](t)(s.Histories(ctx)) }
	save := func(id, soul string) {
		must[Person](t)(s.SaveFromAgent(ctx, "orb", AgentChange{ID: id, Name: id, Soul: soul}))
	}
	save("fresh", "one")
	if len(histories()) != 0 {
		t.Fatal("creating a persona wrote history")
	}
	save("orb", "next soul")
	save("orb", " next soul\n")
	orb, _ := must[Roster](t)(s.Roster(ctx)).FindMember("orb")
	if !orb.Saved || orb.Job != builtins[0].job || orb.AvatarToken != "f:circle:cobalt" {
		t.Fatalf("orb = %+v", orb)
	}
	list := histories()
	if len(list) != 1 || len(list[0].History) != 1 {
		t.Fatalf("histories = %+v", list)
	}
	must[Persona](t)(s.Restore(ctx, "orb", list[0].History[0].ID))
	if soul := must[string](t)(s.Prompt(ctx, "orb")); soul != strings.TrimSpace(builtins[0].soul()) {
		t.Fatal("restore failed")
	}
	if len(histories()[0].History) != 2 {
		t.Fatal("restore did not keep the replaced SOUL")
	}
	_, err := s.Restore(ctx, "orb", "../SOUL")
	wantErr(t, err, ErrNotFound, "History entry")

	kitty := must[Persona](t)(s.Save(ctx, SaveRequest{ID: "kitty", Name: "kitty", Soul: "one", AvatarDataURL: ptr(image)}))
	save("kitty", "two")
	list = histories()
	if got := must[Persona](t)(s.Restore(ctx, "kitty", list[len(list)-1].History[0].ID)); got != kitty {
		t.Fatalf("restore changed the profile: %+v", got)
	}
}

func TestWatchReportsOtherWriters(t *testing.T) {
	s := newService(t)
	other := New(s.store)
	got := make(chan Change, 4)
	s.OnChange(func(c Change) { got <- c })
	ctx, cancel := context.WithCancel(t.Context())
	done := make(chan struct{})
	go func() { s.Watch(ctx, 5*time.Millisecond); close(done) }()
	defer func() { cancel(); <-done }()
	deadline := time.After(5 * time.Second)
	for {
		must[Persona](t)(other.Save(ctx, SaveRequest{ID: "nova", Name: "Nova", Soul: "s"}))
		select {
		case <-got:
			return
		case <-deadline:
			t.Fatal("no change reported")
		case <-time.After(20 * time.Millisecond):
		}
	}
}

// The renderer draws this roster until CometMind answers.
func TestDefaultRosterFixture(t *testing.T) {
	got, err := json.MarshalIndent(buildRoster(nil), "", "\t")
	ok(t, err)
	const path = "testdata/default-roster.json"
	want, err := os.ReadFile(path)
	ok(t, err)
	var a, b any
	ok(t, json.Unmarshal(got, &a))
	ok(t, json.Unmarshal(want, &b))
	if !reflect.DeepEqual(a, b) {
		t.Fatalf("%s is stale; want:\n%s", path, got)
	}
}
