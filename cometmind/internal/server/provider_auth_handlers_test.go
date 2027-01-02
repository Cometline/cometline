package server

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"path/filepath"
	"strings"
	"testing"

	"github.com/Cometline/cometline/cometmind/internal/clientauth"
	"github.com/Cometline/cometline/cometmind/internal/config"
	"github.com/Cometline/cometline/cometmind/internal/providerauth"
	"github.com/Cometline/cometline/cometmind/internal/session"
	"github.com/Cometline/cometline/cometmind/internal/sqlite"
)

func TestProviderAuthAPI(t *testing.T) {
	t.Setenv("CODEX_HOME", t.TempDir())
	t.Setenv("XAI_HOME", t.TempDir())
	issuer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/oauth/token" {
			w.WriteHeader(500)
			return
		}
		fmt.Fprint(w, `{"access_token":"SECRET-A","refresh_token":"SECRET-R"}`)
	}))
	defer issuer.Close()
	conn, err := sqlite.Open(t.Context(), filepath.Join(t.TempDir(), "t.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	m := providerauth.New(t.Context(), providerauth.Config{CodexIssuer: issuer.URL, XAIIssuer: issuer.URL, CallbackAddr: "127.0.0.1:0"})
	engine, err := newTestServer(conn, Deps{Config: &config.Config{}, Sessions: session.New(conn), ProviderAuth: m}, nil)
	if err != nil {
		t.Fatal(err)
	}
	c := apiClient{t, engine}
	flow := func(method, path, body string) providerauth.Flow {
		t.Helper()
		raw := c.call(method, path, body, 200, "ProviderAuthFlow")
		if strings.Contains(raw, "SECRET") {
			t.Fatalf("token leaked: %s", raw)
		}
		var f providerauth.Flow
		_ = json.Unmarshal([]byte(raw), &f)
		return f
	}
	const base = "/provider-auth/codex"
	c.call("GET", base, "", 200, "ProviderAuthStatus")
	c.call("GET", "/provider-auth/other", "", 404, "")
	c.call("POST", "/provider-auth/xai/flows", `{"method":"browser"}`, 400, "")
	c.call("POST", "/provider-auth/xai/flows", `{}`, 502, "")

	f := flow("POST", base+"/flows", `{}`)
	if got := flow("POST", base+"/flows/"+f.ID+"/cancellation", ""); got.Status != providerauth.Cancelled {
		t.Fatalf("cancel = %+v", got)
	}
	f = flow("POST", base+"/flows", `{"method":"browser"}`)
	path := base + "/flows/" + f.ID
	flow("GET", path, "")
	c.call("POST", path+"/redirect", `{"redirect_url":"http://localhost:1455/auth/callback?code=c&state=x"}`, 400, "")
	u, _ := url.Parse(f.URL)
	body := `{"redirect_url":"http://localhost:1455/auth/callback?code=c&state=` + u.Query().Get("state") + `"}`
	if got := flow("POST", path+"/redirect", body); got.Status != providerauth.Succeeded {
		t.Fatalf("flow = %+v", got)
	}
	c.call("POST", path+"/redirect", body, 409, "")
	if raw := c.call("GET", base, "", 200, "ProviderAuthStatus"); !strings.Contains(raw, `"authenticated":true`) || strings.Contains(raw, "SECRET") {
		t.Fatalf("status = %s", raw)
	}

	token, _ := clientauth.Parse(strings.Repeat("t", 40))
	guarded := authEngine(t, BearerToken{Token: token})
	for _, p := range []string{base, path} {
		if got := status(guarded, "GET", "/api/v1"+p, ""); got != 401 {
			t.Errorf("GET %s without token = %d", p, got)
		}
	}
}
