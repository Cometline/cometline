package runtimesettings

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"

	"github.com/Cometline/cometline/cometmind/internal/config"
	"github.com/Cometline/cometline/cometmind/internal/settingsapply"
)

const sentinel = settingsapply.SecretSentinel

type fakeApplier struct {
	mu        sync.Mutex
	calls     []string
	reloadErr error
	active    atomic.Int32
	overlap   atomic.Bool
}

func (f *fakeApplier) note(c string) {
	if f.active.Add(1) > 1 {
		f.overlap.Store(true)
	}
	defer f.active.Add(-1)
	f.mu.Lock()
	f.calls = append(f.calls, c)
	f.mu.Unlock()
}

func (f *fakeApplier) Reload(context.Context) error          { f.note("reload"); return f.reloadErr }
func (f *fakeApplier) RestartGateways(context.Context) error { f.note("gateway"); return nil }
func (f *fakeApplier) Restart()                              { f.note("restart") }

type fixture struct {
	*Service
	t       *testing.T
	store   FileStore
	applier *fakeApplier
	events  []string
}

func doc(t *testing.T, raw string) Doc {
	t.Helper()
	var d Doc
	if err := json.Unmarshal([]byte(raw), &d); err != nil {
		t.Fatal(err)
	}
	return d
}

func encode(v any) string {
	raw, _ := json.Marshal(v)
	return string(raw)
}

func newFixture(t *testing.T, initial string) *fixture {
	t.Helper()
	dir := t.TempDir()
	f := &fixture{t: t, store: FileStore{Path: filepath.Join(dir, "cometline-settings.json")}, applier: &fakeApplier{}}
	if initial == "" {
		if err := f.store.Seed(); err != nil {
			t.Fatal(err)
		}
	} else if err := os.WriteFile(f.store.Path, []byte(initial), 0o600); err != nil {
		t.Fatal(err)
	}
	f.Service = New(Deps{Store: f.store, Applier: f.applier, Changed: func(r string) { f.events = append(f.events, r) }, DefaultWorkspace: "/ws", CursorConfig: filepath.Join(dir, "mcp.json")})
	return f
}

func (f *fixture) patch(raw string) Result {
	f.t.Helper()
	res, err := f.Patch(f.t.Context(), PatchRequest{Patch: doc(f.t, raw)})
	if err != nil {
		f.t.Fatal(err)
	}
	return res
}

func (f *fixture) stored() Doc {
	d, err := f.store.Load()
	if err != nil {
		f.t.Fatal(err)
	}
	return d
}

func provider(d Doc, id string) Doc {
	for _, p := range objects(d["providers"]) {
		if p["id"] == id {
			return p
		}
	}
	return nil
}

func at(d Doc, path string) any {
	var cur any = d
	for _, k := range strings.Split(path, ".") {
		cur = obj(cur)[k]
	}
	return cur
}

const openai = `{"providers":{"openai":{"enabled":true,"apiKey":"sk-one","models":["gpt","embed-1"],"enabledModels":["gpt","embed-1"]}}}`

func TestDefaultsAreValid(t *testing.T) {
	if err := config.ValidateCometlineSettingsJSON(defaultsJSON); err != nil {
		t.Fatal(err)
	}
}

func TestPatchKeepsSecretsAndOtherFields(t *testing.T) {
	f := newFixture(t, "")
	res := f.patch(openai)
	if res.Action != settingsapply.ApplyReload || res.Reload.Action != "reload" || len(f.events) != 1 {
		t.Fatalf("res = %+v events %v", res, f.events)
	}
	if res.Settings["defaultProviderId"] != "openai" || res.Settings["defaultModelId"] != "gpt" {
		t.Fatalf("default = %v/%v", res.Settings["defaultProviderId"], res.Settings["defaultModelId"])
	}
	if strings.Contains(encode(res), "sk-one") || provider(res.Settings, "openai")["apiKey"] != sentinel {
		t.Fatal("secret leaked")
	}
	if info, _ := os.Stat(f.store.Path); info.Mode().Perm() != 0o600 {
		t.Fatalf("mode = %v", info.Mode())
	}

	// Echoing the whole redacted document changes nothing.
	again, err := f.Patch(t.Context(), PatchRequest{Patch: doc(t, encode(res.Settings)), BaseRevision: res.Revision})
	if err != nil || again.Action != settingsapply.ApplyNone || again.Reload != nil {
		t.Fatalf("echo = %+v, %v", again, err)
	}

	f.patch(`{"cometmind":{"titleModelId":"gpt"}}`)
	f.patch(`{"providers":[{"id":"openai","method":"openai","enabled":true,"models":["gpt"],"enabledModels":["gpt"]}]}`)
	d := f.stored()
	if provider(d, "openai")["apiKey"] != "sk-one" || at(d, "cometmind.titleModelId") != "gpt" {
		t.Fatalf("stored = %s", encode(d))
	}
	if _, err := f.Patch(t.Context(), PatchRequest{Patch: Doc{}, BaseRevision: res.Revision}); !errors.Is(err, ErrConflict) {
		t.Fatalf("stale base: %v", err)
	}
	f.patch(`{"providers":{"openai":{"apiKey":""}}}`)
	if provider(f.stored(), "openai")["apiKey"] != "" {
		t.Fatal("empty key did not clear")
	}
}

func TestPartialDocumentGetsDefaults(t *testing.T) {
	f := newFixture(t, `{"providers":[{"id":"anthropic","method":"anthropic","enabled":true,"models":["m"],"enabledModels":["m"]}],"app":{"personaId":"x"},"cometmind":{"systemPromptPath":"/old"}}`)
	snap, err := f.Get()
	if err != nil {
		t.Fatal(err)
	}
	if _, ok := snap.Settings["app"]; ok || at(snap.Settings, "cometmind.systemPromptPath") != nil {
		t.Fatal("legacy keys served")
	}
	res := f.patch(`{"cometmind":{"memory":{"maxRetrieved":7}}}`)
	if res.Action != settingsapply.ApplyReload {
		t.Fatalf("action = %s", res.Action)
	}
	d := f.stored()
	if at(d, "cometmind.memory.enabled") != true || at(d, "cometmind.gateway.discord.workspacePath") != "/ws" || at(d, "app.personaId") != "x" {
		t.Fatalf("stored = %s", encode(d))
	}
}

func TestApplyDecisions(t *testing.T) {
	f := newFixture(t, "")
	if res := f.patch(`{"cometmind":{"gateway":{"discord":{"workspacePath":"/other"}}}}`); res.Action != settingsapply.ApplyGateway {
		t.Fatalf("action = %s", res.Action)
	}
	if res := f.patch(`{"cometmind":{"logLevel":"debug"}}`); res.Action != settingsapply.ApplyRestart {
		t.Fatalf("action = %s", res.Action)
	}
	res, err := f.Patch(t.Context(), PatchRequest{Patch: Doc{}, Exception: ExceptionSetupWizard})
	if err != nil || res.Action != settingsapply.ApplyRestart {
		t.Fatalf("setup = %+v %v", res, err)
	}
	f.applier.reloadErr = errors.New("boom")
	if res := f.patch(`{"cometmind":{"titleModelId":"x"}}`); res.Reload.Action != "restart-fallback" || res.Reload.Error != "boom" {
		t.Fatalf("reload = %+v", res.Reload)
	}
	if got := strings.Join(f.applier.calls, ","); got != "gateway,restart,restart,reload,restart" {
		t.Fatalf("calls = %s", got)
	}
	for _, bad := range []PatchRequest{{}, {Patch: Doc{}, Exception: "x"}, {Patch: doc(t, `{"app":{}}`)}, {Patch: doc(t, `{"personas":{}}`)}, {Patch: doc(t, `{"cometmind":{"systemPromptPath":"/x"}}`)}, {Patch: doc(t, `{"cometmind":{"maxSteps":1,"memory":{"enabled":"yes"}}}`)}} {
		if _, err := f.Patch(t.Context(), bad); !errors.Is(err, ErrInvalid) {
			t.Errorf("%v: err = %v", bad, err)
		}
	}
}

func TestConcurrentPatchesSerialize(t *testing.T) {
	f := newFixture(t, "")
	var wg sync.WaitGroup
	for i := range 8 {
		wg.Go(func() {
			id := fmt.Sprintf("p%d", i)
			if _, err := f.Patch(t.Context(), PatchRequest{Patch: Doc{"providers": Doc{id: Doc{"name": id}}}}); err != nil {
				t.Error(err)
			}
		})
	}
	wg.Wait()
	if f.applier.overlap.Load() || len(objects(f.stored()["providers"])) != 15 {
		t.Fatal("patches overlapped or were lost")
	}
}

func TestEmbeddingKeyFollowsProvider(t *testing.T) {
	f := newFixture(t, "")
	f.patch(openai)
	f.patch(`{"providers":{"other":{"method":"openai-compatible","enabled":true,"apiKey":"sk-two","models":["embed-2"],"enabledModels":["embed-2"]}}}`)
	key := func() any { return at(f.stored(), "cometmind.memory.embedding.apiKey") }
	f.patch(`{"cometmind":{"memory":{"embedding":{"providerId":"openai","model":"embed-1","apiKey":"__REDACTED__"}}}}`)
	if key() != "sk-one" {
		t.Fatalf("key = %v", key())
	}
	f.patch(`{"providers":{"openai":{"apiKey":"sk-rotated"}}}`)
	if key() != "sk-rotated" {
		t.Fatalf("key = %v", key())
	}
	f.patch(`{"cometmind":{"memory":{"embedding":{"providerId":"other","model":"embed-2"}}}}`)
	if key() != "sk-two" {
		t.Fatalf("key = %v", key())
	}
}

func TestMCPSecretsAndCursorImport(t *testing.T) {
	f := newFixture(t, "")
	if _, err := f.CursorServers(nil); !errors.Is(err, ErrNoCursorConfig) {
		t.Fatalf("err = %v", err)
	}
	cursor := `{"mcpServers":{"My FS":{"command":"npx","args":["-y","fs"],"env":{"TOKEN":"env-secret"}},"web":{"url":"https://x","headers":{"Authorization":"Bearer hdr-secret"},"disabled":true},"bad":{}}}`
	if err := os.WriteFile(f.deps.CursorConfig, []byte(cursor), 0o600); err != nil {
		t.Fatal(err)
	}
	servers, err := f.CursorServers([]string{"my-fs"})
	if err != nil || len(servers) != 2 {
		t.Fatalf("servers = %v, %v", servers, err)
	}
	if strings.Contains(encode(servers), "secret") || obj(servers[0])["id"] != "my-fs-2" || obj(servers[1])["enabled"] != false {
		t.Fatalf("servers = %s", encode(servers))
	}
	res := f.patch(`{"cometmind":{"mcp":{"enabled":true,"servers":` + encode(servers) + `}}}`)
	stored := encode(f.stored())
	if !strings.Contains(stored, "env-secret") || !strings.Contains(stored, "hdr-secret") || strings.Contains(encode(res), "secret") {
		t.Fatalf("stored = %s", stored)
	}
	f.patch(`{"cometmind":{"mcp":{"servers":{"my-fs-2":{"env":{"OTHER":"v"}}}}}}`)
	got := objects(at(f.stored(), "cometmind.mcp.servers"))[0]
	if encode(got["env"]) != `{"OTHER":"v","TOKEN":"env-secret"}` {
		t.Fatalf("env = %v", got["env"])
	}
	f.patch(`{"cometmind":{"mcp":{"servers":{"my-fs-2":{"env":{"TOKEN":null}},"web":null}}}}`)
	list := objects(at(f.stored(), "cometmind.mcp.servers"))
	if len(list) != 1 || encode(list[0]["env"]) != `{"OTHER":"v"}` {
		t.Fatalf("list = %v", list)
	}
}

func TestImportAndAgentPatch(t *testing.T) {
	f := newFixture(t, "")
	f.patch(openai)
	snap, _ := f.Get()
	exported := doc(t, encode(snap.Settings))
	exported["app"] = Doc{}
	obj(exported["cometmind"])["titleModelId"] = "imported"
	if _, err := f.Import(t.Context(), exported); err != nil {
		t.Fatal(err)
	}
	d := f.stored()
	if provider(d, "openai")["apiKey"] != "sk-one" || at(d, "cometmind.titleModelId") != "imported" || d["app"] != nil {
		t.Fatalf("stored = %s", encode(d))
	}
	events := len(f.events)
	applied, err := f.AgentPatch(t.Context(), doc(t, `{"cometmind":{"titleModelId":"agent"}}`))
	if err != nil || len(applied) != 1 || applied[0] != "reload" || len(f.events) != events+1 {
		t.Fatalf("applied = %v, %v", applied, err)
	}
	if _, err := f.AgentPatch(t.Context(), doc(t, `{"personas":[]}`)); err == nil {
		t.Fatal("agent wrote personas through settings")
	}
}

func TestProviderKey(t *testing.T) {
	f := newFixture(t, "")
	f.patch(openai)
	if key, err := f.ProviderKey("openai", "openai", "https://api.openai.com/v1/"); err != nil || key != "sk-one" {
		t.Fatalf("key = %q, %v", key, err)
	}
	if _, err := f.ProviderKey("openai", "openai", "https://evil.test/v1"); !errors.Is(err, ErrInvalid) {
		t.Fatalf("err = %v", err)
	}
}
