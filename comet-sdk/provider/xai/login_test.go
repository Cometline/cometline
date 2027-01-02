package xai

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func fakeIssuer(t *testing.T, replies ...string) Login {
	t.Helper()
	t.Setenv("XAI_HOME", t.TempDir())
	prev := slowDownStep
	slowDownStep = time.Millisecond
	t.Cleanup(func() { slowDownStep = prev })
	var n atomic.Int32
	mux := http.NewServeMux()
	mux.HandleFunc("/oauth2/device/code", func(w http.ResponseWriter, r *http.Request) {
		if r.FormValue("client_id") != clientID || r.FormValue("scope") != loginScope {
			t.Errorf("form = %v", r.Form)
		}
		fmt.Fprint(w, `{"device_code":"dev","user_code":"WXYZ","verification_uri":"https://x.ai/device","verification_uri_complete":"https://x.ai/device?c=WXYZ","expires_in":600,"interval":5}`)
	})
	mux.HandleFunc("/oauth2/token", func(w http.ResponseWriter, r *http.Request) {
		if r.FormValue("device_code") != "dev" || r.FormValue("grant_type") != deviceGrantType {
			t.Errorf("form = %v", r.Form)
		}
		reply := replies[min(int(n.Add(1)), len(replies))-1]
		if reply == "ok" {
			fmt.Fprint(w, `{"access_token":"acc","refresh_token":"ref","expires_in":3600}`)
			return
		}
		w.WriteHeader(400)
		fmt.Fprintf(w, `{"error":%q}`, reply)
	})
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)
	return Login{Issuer: srv.URL}
}

func startDevice(t *testing.T, l Login) *DeviceLogin {
	t.Helper()
	d, err := l.StartDevice(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	d.interval = time.Millisecond
	return d
}

func TestDeviceLogin(t *testing.T) {
	d := startDevice(t, fakeIssuer(t, "authorization_pending", "slow_down", "ok"))
	if Status().SignedIn || d.UserCode != "WXYZ" || d.VerificationURL != "https://x.ai/device?c=WXYZ" || d.ExpiresIn != 10*time.Minute {
		t.Fatalf("device = %+v", d)
	}
	if err := d.Wait(t.Context()); err != nil {
		t.Fatal(err)
	}
	if tok, err := BorrowToken(t.Context(), http.DefaultClient); err != nil || tok != "acc" || !Status().SignedIn {
		t.Fatalf("token = %q, %v", tok, err)
	}
	if info, _ := os.Stat(AuthPath()); info.Mode().Perm() != 0o600 {
		t.Fatal("auth file mode")
	}
}

func TestDeviceLoginFailures(t *testing.T) {
	for code, want := range map[string]string{"access_denied": "denied", "expired_token": "expired", "boom": "boom"} {
		if err := startDevice(t, fakeIssuer(t, code)).Wait(t.Context()); err == nil || !strings.Contains(err.Error(), want) {
			t.Errorf("%s: %v", code, err)
		}
	}
	d := startDevice(t, fakeIssuer(t, "authorization_pending"))
	ctx, cancel := context.WithTimeout(t.Context(), 20*time.Millisecond)
	defer cancel()
	if err := d.Wait(ctx); !errors.Is(err, context.DeadlineExceeded) || Status().SignedIn {
		t.Fatalf("err = %v", err)
	}
}
