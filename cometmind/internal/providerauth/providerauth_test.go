package providerauth

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"slices"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/Cometline/cometline/comet-sdk/provider/codex"
	"github.com/Cometline/cometline/comet-sdk/provider/xai"
	"github.com/Cometline/cometline/cometmind/internal/paths"
)

type issuer struct {
	approved atomic.Bool
	m        *Manager
	addr     string
}

func newIssuer(t *testing.T) *issuer {
	t.Helper()
	t.Setenv("CODEX_HOME", t.TempDir())
	t.Setenv("XAI_HOME", t.TempDir())
	is := &issuer{}
	tokens := func(w http.ResponseWriter, _ *http.Request) {
		fmt.Fprint(w, `{"access_token":"SECRET-A","refresh_token":"SECRET-R","expires_in":3600}`)
	}
	mux := http.NewServeMux()
	mux.HandleFunc("/oauth/token", tokens)
	mux.HandleFunc("/oauth2/device/code", func(w http.ResponseWriter, _ *http.Request) {
		fmt.Fprint(w, `{"device_code":"SECRET-D","user_code":"WXYZ","verification_uri":"https://x.ai/d","interval":1}`)
	})
	mux.HandleFunc("/oauth2/token", func(w http.ResponseWriter, r *http.Request) {
		if !is.approved.Load() {
			w.WriteHeader(400)
			fmt.Fprint(w, `{"error":"authorization_pending"}`)
			return
		}
		tokens(w, r)
	})
	mux.HandleFunc("/api/accounts/deviceauth/usercode", func(w http.ResponseWriter, _ *http.Request) {
		fmt.Fprint(w, `{"device_auth_id":"SECRET-D","user_code":"CODE","interval":"1"}`)
	})
	mux.HandleFunc("/api/accounts/deviceauth/token", func(w http.ResponseWriter, _ *http.Request) {
		if !is.approved.Load() {
			w.WriteHeader(403)
			return
		}
		fmt.Fprint(w, `{"authorization_code":"c","code_verifier":"v"}`)
	})
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	is.addr = ln.Addr().String()
	_ = ln.Close()
	is.m = New(t.Context(), Config{CodexIssuer: srv.URL, XAIIssuer: srv.URL, CallbackAddr: is.addr})
	return is
}

func (is *issuer) start(t *testing.T, provider, method string) Flow {
	t.Helper()
	f, err := is.m.Start(t.Context(), provider, method)
	if err != nil {
		t.Fatal(err)
	}
	noSecrets(t, f)
	return f
}

func noSecrets(t *testing.T, v any) {
	t.Helper()
	if raw, _ := json.Marshal(v); strings.Contains(string(raw), "SECRET") {
		t.Fatalf("secret leaked: %s", raw)
	}
}

func query(f Flow) string {
	u, _ := url.Parse(f.URL)
	return "/auth/callback?code=c&state=" + u.Query().Get("state")
}

func TestDeviceFlows(t *testing.T) {
	is := newIssuer(t)
	for _, p := range []string{XAI, Codex} {
		if s, _ := is.m.Status(p); s.Authenticated {
			t.Fatal("signed in early")
		}
		f := is.start(t, p, MethodDevice)
		if f.UserCode == "" || f.Status != Pending {
			t.Fatalf("flow = %+v", f)
		}
		if _, err := is.m.SubmitRedirect(p, f.ID, "x"); !errors.Is(err, ErrInvalid) {
			t.Fatalf("err = %v", err)
		}
		if c, _ := is.m.Cancel(p, f.ID); c.Status != Cancelled {
			t.Fatalf("cancel = %+v", c)
		}
	}
	is.approved.Store(true)
	for _, p := range []string{XAI, Codex} {
		f := is.start(t, p, MethodDevice)
		for deadline := time.Now().Add(5 * time.Second); f.Status == Pending && time.Now().Before(deadline); {
			time.Sleep(10 * time.Millisecond)
			f, _ = is.m.Get(p, f.ID)
		}
		if f.Status != Succeeded {
			t.Fatalf("flow = %+v", f)
		}
		s, _ := is.m.Status(p)
		if !s.Authenticated {
			t.Fatalf("status = %+v", s)
		}
		noSecrets(t, s)
		if c, _ := is.m.Cancel(p, f.ID); c.Status != Succeeded {
			t.Fatal("cancel changed a finished flow")
		}
	}
}

func TestBrowserCallback(t *testing.T) {
	is := newIssuer(t)
	old := is.start(t, Codex, "")
	f := is.start(t, Codex, "")
	if !f.CallbackListening || f.Method != MethodBrowser {
		t.Fatalf("flow = %+v", f)
	}
	if _, err := is.m.Get(Codex, old.ID); !errors.Is(err, ErrNotFound) {
		t.Fatalf("err = %v", err)
	}
	get := func(path string) (int, string) {
		resp, err := http.Get("http://" + is.addr + path)
		if err != nil {
			t.Fatal(err)
		}
		defer resp.Body.Close()
		b, _ := io.ReadAll(resp.Body)
		return resp.StatusCode, string(b)
	}
	if code, _ := get(query(old)); code != 400 {
		t.Fatalf("stale state = %d", code)
	}
	if code, body := get(query(f)); code != 200 || !strings.Contains(body, "Signed in") {
		t.Fatalf("callback = %d %s", code, body)
	}
	if got, _ := is.m.Get(Codex, f.ID); got.Status != Succeeded {
		t.Fatalf("flow = %+v", got)
	}
}

func TestPastedRedirect(t *testing.T) {
	is := newIssuer(t)
	ln, err := net.Listen("tcp", is.addr)
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	f := is.start(t, Codex, MethodBrowser)
	if f.CallbackListening {
		t.Fatal("listening on a taken port")
	}
	for _, bad := range []string{"", "c", "http://localhost:1455/auth/callback?code=c&state=nope", "http://evil.test" + query(f)} {
		if _, err := is.m.SubmitRedirect(Codex, f.ID, bad); !errors.Is(err, ErrInvalid) {
			t.Errorf("%q: %v", bad, err)
		}
	}
	got, err := is.m.SubmitRedirect(Codex, f.ID, " http://localhost:1455"+query(f)+"\n")
	if err != nil || got.Status != Succeeded {
		t.Fatalf("flow = %+v, %v", got, err)
	}
	if _, err := is.m.SubmitRedirect(Codex, f.ID, "http://localhost:1455"+query(f)); !errors.Is(err, ErrConflict) {
		t.Fatalf("err = %v", err)
	}
	f = is.start(t, Codex, "")
	got, err = is.m.SubmitRedirect(Codex, f.ID, "http://localhost:1455"+query(f)+"&error=access_denied")
	if err != nil || got.Status != Failed || !strings.Contains(got.Error, "access_denied") {
		t.Fatalf("flow = %+v, %v", got, err)
	}
}

func TestRejections(t *testing.T) {
	is := newIssuer(t)
	if _, err := is.m.Start(t.Context(), "openai", ""); !errors.Is(err, ErrNotFound) {
		t.Error(err)
	}
	if _, err := is.m.Start(t.Context(), XAI, MethodBrowser); !errors.Is(err, ErrInvalid) {
		t.Error(err)
	}
	m := New(t.Context(), Config{XAIIssuer: "http://127.0.0.1:1"})
	if _, err := m.Start(t.Context(), XAI, ""); !errors.Is(err, ErrUpstream) {
		t.Error(err)
	}
}

func TestCredentialFilesMatchSDK(t *testing.T) {
	t.Setenv("HOME", t.TempDir())
	for _, custom := range []string{"", t.TempDir()} {
		t.Setenv("CODEX_HOME", custom)
		t.Setenv("XAI_HOME", custom)
		if got := paths.CredentialFiles(); !slices.Equal(got, []string{codex.AuthPath(), xai.AuthPath()}) {
			t.Fatalf("CredentialFiles = %v", got)
		}
	}
}
