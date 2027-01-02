package codex

import (
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"sync/atomic"
	"testing"
	"time"
)

func fakeIssuer(t *testing.T, check func(form url.Values)) Login {
	t.Helper()
	t.Setenv("CODEX_HOME", filepath.Join(t.TempDir(), "codex"))
	id := "h." + base64.RawURLEncoding.EncodeToString([]byte(`{"https://api.openai.com/auth":{"chatgpt_account_id":"acct"}}`)) + ".s"
	var polls atomic.Int32
	mux := http.NewServeMux()
	mux.HandleFunc("/oauth/token", func(w http.ResponseWriter, r *http.Request) {
		_ = r.ParseForm()
		if r.Form.Get("client_id") != codexClientID || r.Form.Get("grant_type") != "authorization_code" {
			t.Errorf("form = %v", r.Form)
		}
		if r.Form.Get("code") == "bad" {
			w.WriteHeader(400)
			fmt.Fprint(w, `{"error":{"code":"invalid","message":"bad code"}}`)
			return
		}
		check(r.Form)
		_ = json.NewEncoder(w).Encode(map[string]string{"access_token": "acc", "refresh_token": "ref", "id_token": id})
	})
	mux.HandleFunc("/api/accounts/deviceauth/usercode", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, `{"device_auth_id":"dev","user_code":"ABCD-1234","interval":"1"}`)
	})
	mux.HandleFunc("/api/accounts/deviceauth/token", func(w http.ResponseWriter, r *http.Request) {
		var in map[string]string
		_ = json.NewDecoder(r.Body).Decode(&in)
		if in["device_auth_id"] != "dev" || in["user_code"] != "ABCD-1234" {
			t.Errorf("poll = %v", in)
		}
		if polls.Add(1) == 1 {
			w.WriteHeader(403)
			return
		}
		fmt.Fprint(w, `{"authorization_code":"dcode","code_challenge":"c","code_verifier":"dver"}`)
	})
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)
	return Login{Issuer: srv.URL}
}

func wantSignedIn(t *testing.T) {
	t.Helper()
	if s := Status(); !s.SignedIn || s.AccountID != "acct" {
		t.Fatalf("status = %+v", s)
	}
	if info, err := os.Stat(AuthPath()); err != nil || info.Mode().Perm() != 0o600 {
		t.Fatalf("auth file: %v %v", info, err)
	}
	h := http.Header{}
	if err := Authorize(t.Context(), http.DefaultClient, h); err != nil || h.Get("Authorization") != "Bearer acc" {
		t.Fatalf("authorize: %v", err)
	}
}

func TestBrowserLogin(t *testing.T) {
	var challenge string
	l := fakeIssuer(t, func(f url.Values) {
		sum := sha256.Sum256([]byte(f.Get("code_verifier")))
		if f.Get("code") != "c1" || f.Get("redirect_uri") != "http://localhost:1455/auth/callback" || base64.RawURLEncoding.EncodeToString(sum[:]) != challenge {
			t.Errorf("exchange = %v", f)
		}
	})
	if s := Status(); s.SignedIn || s.Problem == "" {
		t.Fatalf("status = %+v", s)
	}
	b := l.StartBrowser()
	u, _ := url.Parse(b.URL())
	challenge = u.Query().Get("code_challenge")
	state := u.Query().Get("state")
	if _, err := b.Code(url.Values{"state": {"x"}, "code": {"c1"}}); !errors.Is(err, ErrStateMismatch) {
		t.Fatalf("err = %v", err)
	}
	if _, err := b.Code(url.Values{"state": {state}, "error": {"access_denied"}}); err == nil {
		t.Fatal("accepted an error redirect")
	}
	if err := b.Exchange(t.Context(), "bad"); err == nil || err.Error() != "ChatGPT sign-in failed: bad code" {
		t.Fatalf("err = %v", err)
	}
	code, err := b.Code(url.Values{"state": {state}, "code": {"c1"}})
	if err != nil {
		t.Fatal(err)
	}
	if err := b.Exchange(t.Context(), code); err != nil {
		t.Fatal(err)
	}
	wantSignedIn(t)
}

func TestDeviceLogin(t *testing.T) {
	prev := minPollInterval
	minPollInterval = 0
	defer func() { minPollInterval = prev }()
	var l Login
	l = fakeIssuer(t, func(f url.Values) {
		if f.Get("code") != "dcode" || f.Get("code_verifier") != "dver" || f.Get("redirect_uri") != l.Issuer+"/deviceauth/callback" {
			t.Errorf("exchange = %v", f)
		}
	})
	d, err := l.StartDevice(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	if d.UserCode != "ABCD-1234" || d.VerificationURL != l.Issuer+"/codex/device" {
		t.Fatalf("device = %+v", d)
	}
	d.interval = time.Millisecond
	if err := d.Wait(t.Context()); err != nil {
		t.Fatal(err)
	}
	wantSignedIn(t)
}
