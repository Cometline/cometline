package codex

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"

	"github.com/Cometline/cometline/comet-sdk/internal/oauth"
)

const (
	defaultIssuer = "https://auth.openai.com"
	// CallbackPort and CallbackPath form the redirect URI registered for
	// the Codex OAuth client.
	CallbackPort = 1455
	CallbackPath = "/auth/callback"
	redirectURI  = "http://localhost:1455" + CallbackPath
	loginScope   = "openid profile email offline_access"
	// DeviceLoginTTL is how long a device code stays valid.
	DeviceLoginTTL = 15 * time.Minute
)

// ErrStateMismatch means a redirect does not belong to this login.
var ErrStateMismatch = errors.New("codex: the redirect does not belong to this sign-in")

// AuthPath returns the credential file shared with the Codex CLI.
func AuthPath() string { return codexAuthPath() }

// AuthStatus describes the stored session without revealing tokens.
type AuthStatus struct {
	SignedIn  bool
	AccountID string
	// Problem says why the session is unusable.
	Problem string
}

// Status reports whether a ChatGPT session is stored.
func Status() AuthStatus {
	data, err := os.ReadFile(codexAuthPath())
	if errors.Is(err, os.ErrNotExist) {
		return AuthStatus{Problem: "Not signed in"}
	}
	if err != nil {
		return AuthStatus{Problem: "Cannot read the Codex auth file"}
	}
	var auth authFile
	switch {
	case json.Unmarshal(data, &auth) != nil:
		return AuthStatus{Problem: "Cannot parse the Codex auth file"}
	case auth.AuthMode != "chatgpt":
		return AuthStatus{Problem: "Codex is not signed in with ChatGPT browser auth"}
	case strings.TrimSpace(auth.Tokens.AccessToken) == "":
		return AuthStatus{Problem: "Codex auth file has no access token"}
	}
	return AuthStatus{SignedIn: true, AccountID: auth.Tokens.AccountID}
}

// Login starts interactive ChatGPT sign-ins. The zero value is ready to use.
type Login struct {
	Client *http.Client
	// Issuer overrides the authorization server, for tests.
	Issuer string
}

func (l Login) issuer() string {
	if l.Issuer != "" {
		return strings.TrimRight(l.Issuer, "/")
	}
	return defaultIssuer
}

func (l Login) exchange(ctx context.Context, code, verifier, redirect string) error {
	reply, err := oauth.PostForm(ctx, l.Client, l.issuer()+"/oauth/token", url.Values{
		"grant_type":    {"authorization_code"},
		"client_id":     {codexClientID},
		"code":          {code},
		"redirect_uri":  {redirect},
		"code_verifier": {verifier},
	})
	if err != nil {
		return fmt.Errorf("codex: exchange code: %w", err)
	}
	var out struct {
		AccessToken  string `json:"access_token"`
		RefreshToken string `json:"refresh_token"`
		IDToken      string `json:"id_token"`
		AccountID    string `json:"account_id"`
	}
	decodeErr := reply.Decode(&out)
	if !reply.OK() {
		_, msg := reply.Error()
		return fmt.Errorf("ChatGPT sign-in failed: %s", msg)
	}
	if decodeErr != nil || out.AccessToken == "" {
		return errors.New("ChatGPT sign-in did not return an access token")
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	account := out.AccountID
	for _, token := range []string{out.IDToken, out.AccessToken} {
		if account == "" {
			account = accountID(token)
		}
	}
	now := time.Now().UTC().Format(time.RFC3339)
	return writeAuthFile(codexAuthPath(), authFile{AuthMode: "chatgpt", LastRefresh: now, Tokens: authTokens{
		AccessToken: out.AccessToken, RefreshToken: out.RefreshToken, IDToken: out.IDToken, AccountID: account, LastRefresh: now,
	}})
}

func accountID(token string) string {
	var c struct {
		AccountID string `json:"account_id"`
		Auth      struct {
			ID string `json:"chatgpt_account_id"`
		} `json:"https://api.openai.com/auth"`
	}
	if !oauth.Claims(token, &c) {
		return ""
	}
	if c.Auth.ID != "" {
		return c.Auth.ID
	}
	return c.AccountID
}

// BrowserLogin is one authorization-code flow with PKCE.
type BrowserLogin struct {
	login           Login
	state, verifier string
}

func randomString(n int) string {
	b := make([]byte, n)
	_, _ = rand.Read(b)
	return base64.RawURLEncoding.EncodeToString(b)
}

// StartBrowser prepares a sign-in that ends in a redirect to
// http://localhost:1455/auth/callback.
func (l Login) StartBrowser() *BrowserLogin {
	return &BrowserLogin{login: l, state: randomString(32), verifier: randomString(48)}
}

// URL is the page the user opens.
func (b *BrowserLogin) URL() string {
	sum := sha256.Sum256([]byte(b.verifier))
	q := url.Values{
		"response_type":              {"code"},
		"client_id":                  {codexClientID},
		"redirect_uri":               {redirectURI},
		"scope":                      {loginScope},
		"code_challenge":             {base64.RawURLEncoding.EncodeToString(sum[:])},
		"code_challenge_method":      {"S256"},
		"id_token_add_organizations": {"true"},
		"codex_cli_simplified_flow":  {"true"},
		"state":                      {b.state},
		"originator":                 {"cometline"},
	}
	return b.login.issuer() + "/oauth/authorize?" + q.Encode()
}

// Code checks the query of a redirect and returns its authorization code.
func (b *BrowserLogin) Code(q url.Values) (string, error) {
	if subtle.ConstantTimeCompare([]byte(q.Get("state")), []byte(b.state)) != 1 {
		return "", ErrStateMismatch
	}
	if e := q.Get("error"); e != "" {
		if d := q.Get("error_description"); d != "" {
			e = d
		}
		return "", fmt.Errorf("ChatGPT sign-in failed: %.200s", e)
	}
	code := q.Get("code")
	if code == "" {
		return "", errors.New("ChatGPT sign-in returned no authorization code")
	}
	return code, nil
}

// Exchange trades a code from Code for a session and stores it.
func (b *BrowserLogin) Exchange(ctx context.Context, code string) error {
	return b.login.exchange(ctx, code, b.verifier, redirectURI)
}

// DeviceLogin is the device-code flow of `codex login --device-auth`.
type DeviceLogin struct {
	UserCode        string
	VerificationURL string
	login           Login
	id              string
	interval        time.Duration
}

// StartDevice requests a one-time code the user enters on any device.
func (l Login) StartDevice(ctx context.Context) (*DeviceLogin, error) {
	reply, err := oauth.PostJSON(ctx, l.Client, l.issuer()+"/api/accounts/deviceauth/usercode", map[string]string{"client_id": codexClientID})
	if err != nil {
		return nil, fmt.Errorf("could not start ChatGPT device sign-in: %w", err)
	}
	if !reply.OK() {
		return nil, fmt.Errorf("ChatGPT device sign-in is unavailable (status %d)", reply.Status)
	}
	var out struct {
		ID       string        `json:"device_auth_id"`
		UserCode string        `json:"user_code"`
		Alt      string        `json:"usercode"`
		Interval oauth.Seconds `json:"interval"`
	}
	if err := reply.Decode(&out); err != nil {
		return nil, errors.New("ChatGPT device sign-in returned an unreadable reply")
	}
	if out.UserCode == "" {
		out.UserCode = out.Alt
	}
	if out.ID == "" || out.UserCode == "" {
		return nil, errors.New("ChatGPT device sign-in returned incomplete details")
	}
	return &DeviceLogin{UserCode: out.UserCode, VerificationURL: l.issuer() + "/codex/device", login: l, id: out.ID,
		interval: max(out.Interval.Or(5*time.Second), minPollInterval)}, nil
}

var minPollInterval = time.Second

// Wait blocks until the user approves, then stores the session.
func (d *DeviceLogin) Wait(ctx context.Context) error {
	ctx, cancel := context.WithTimeout(ctx, DeviceLoginTTL)
	defer cancel()
	issuer := d.login.issuer()
	for {
		reply, err := oauth.PostJSON(ctx, d.login.Client, issuer+"/api/accounts/deviceauth/token", map[string]string{"device_auth_id": d.id, "user_code": d.UserCode})
		if err != nil {
			return fmt.Errorf("ChatGPT device sign-in failed: %w", err)
		}
		switch {
		case reply.OK():
			var out struct {
				Code     string `json:"authorization_code"`
				Verifier string `json:"code_verifier"`
			}
			if reply.Decode(&out) != nil || out.Code == "" || out.Verifier == "" {
				return errors.New("ChatGPT device sign-in returned no authorization code")
			}
			return d.login.exchange(ctx, out.Code, out.Verifier, issuer+"/deviceauth/callback")
		case reply.Status == http.StatusForbidden || reply.Status == http.StatusNotFound:
			if err := oauth.Sleep(ctx, d.interval); err != nil {
				return err
			}
		default:
			return fmt.Errorf("ChatGPT device sign-in failed (status %d)", reply.Status)
		}
	}
}
