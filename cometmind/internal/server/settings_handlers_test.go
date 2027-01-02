package server

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"github.com/Cometline/cometline/cometmind/internal/config"
	"github.com/Cometline/cometline/cometmind/internal/gatewaysup"
	"github.com/Cometline/cometline/cometmind/internal/runtimesettings"
	"github.com/Cometline/cometline/cometmind/internal/session"
	"github.com/Cometline/cometline/cometmind/internal/sqlite"
)

type nopApplier struct{}

func (nopApplier) Reload(context.Context) error          { return nil }
func (nopApplier) RestartGateways(context.Context) error { return nil }
func (nopApplier) Restart()                              {}
func (nopApplier) Status() []gatewaysup.Status {
	return []gatewaysup.Status{{PersonaID: "orb", Running: true}}
}

func TestSettingsAPI(t *testing.T) {
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/v1/models":
			if r.Header.Get("Authorization") != "Bearer sk-hidden" {
				w.WriteHeader(401)
				return
			}
			fmt.Fprint(w, `{"data":[{"id":"m1"}]}`)
		case "/api/version":
			fmt.Fprint(w, `{"version":"1"}`)
		case "/api/tags":
			fmt.Fprint(w, `{"models":[{"name":"m:1","size":5}]}`)
		case "/api/pull":
			fmt.Fprintln(w, `{"status":"success"}`)
		}
	}))
	defer upstream.Close()

	dir := t.TempDir()
	conn, err := sqlite.Open(context.Background(), filepath.Join(dir, "t.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	cfg := &config.Config{Memory: config.MemoryConfig{Enabled: true, Embedding: config.MemoryEmbeddingConfig{Provider: "openai", Model: "embed", BaseURL: "https://e", APIKey: "emb-hidden"}}}
	settings := runtimesettings.New(runtimesettings.Deps{Store: runtimesettings.FileStore{Path: filepath.Join(dir, "s.json")}, Applier: nopApplier{}, CursorConfig: filepath.Join(dir, "none.json")})
	engine, err := newTestServer(conn, Deps{Config: cfg, Sessions: session.New(conn), Settings: settings, Gateways: nopApplier{}}, nil)
	if err != nil {
		t.Fatal(err)
	}
	c := apiClient{t, engine}
	clean := func(body string) string {
		t.Helper()
		if strings.Contains(body, "hidden") {
			t.Fatalf("secret leaked: %s", body)
		}
		return body
	}

	c.call("GET", "/settings", "", 200, "RuntimeSettingsSnapshot")
	clean(c.call("PATCH", "/settings", `{"patch":{"providers":{"custom":{"method":"openai-compatible","enabled":true,"baseURL":"`+upstream.URL+`","apiKey":"sk-hidden","models":["m1"],"enabledModels":["m1"]}}}}`, 200, "RuntimeSettingsResult"))
	c.call("PATCH", "/settings", `{"patch":{}}`, 200, "RuntimeSettingsResult")
	c.call("PATCH", "/settings", `{"patch":{},"base_revision":"old"}`, 409, "")
	c.call("PATCH", "/settings", `{"patch":{"app":{}}}`, 400, "")
	clean(c.call("GET", "/settings", "", 200, "RuntimeSettingsSnapshot"))
	exported := clean(c.call("GET", "/settings/export", "", 200, "RuntimeSettingsExport"))
	clean(c.call("POST", "/settings/import", exported, 200, "RuntimeSettingsResult"))
	c.call("POST", "/settings/mcp/cursor-imports", `{}`, 404, "")
	c.call("GET", "/gateways", "", 200, "GatewayList")

	lookup := `{"provider_id":"custom","method":"openai-compatible","base_url":"` + upstream.URL + `"`
	c.call("POST", "/providers/model-lookups", lookup+`,"api_key":"__REDACTED__"}`, 200, "FetchProviderModelsResponse")
	c.call("POST", "/providers/model-lookups", lookup+`}`, 200, "FetchProviderModelsResponse")
	c.call("POST", "/providers/model-lookups", lookup+`,"api_key":"wrong"}`, 400, "")

	c.call("GET", "/ollama/health?base_url="+upstream.URL, "", 200, "OllamaHealth")
	c.call("GET", "/ollama/health?base_url=http://example.com", "", 400, "")
	c.call("GET", "/ollama/models?base_url="+upstream.URL, "", 200, "OllamaModelList")
	if body := c.call("POST", "/ollama/pulls", `{"base_url":"`+upstream.URL+`","model":"m:1"}`, 200, ""); !strings.Contains(body, `"type":"result"`) {
		t.Fatalf("pull = %s", body)
	}
	c.call("POST", "/ollama/pulls/current/cancellation", "", 200, "OllamaPullCancellation")

	mem := clean(c.call("GET", "/memories/settings", "", 200, ""))
	clean(c.call("PUT", "/memories/settings", mem, 200, ""))
	if cfg.Memory.Embedding.APIKey != "emb-hidden" {
		t.Fatalf("embedding key = %q", cfg.Memory.Embedding.APIKey)
	}

	for _, origin := range []string{"https://evil.test", "null", "file://"} {
		req := httptest.NewRequest("PATCH", "/api/v1/settings", strings.NewReader(`{"patch":{}}`))
		req.Header.Set("Origin", origin)
		rec := httptest.NewRecorder()
		engine.ServeHTTP(rec, req)
		if rec.Code != http.StatusForbidden {
			t.Fatalf("origin %s = %d", origin, rec.Code)
		}
	}
}
