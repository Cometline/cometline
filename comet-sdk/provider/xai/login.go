package xai

import (
	"context"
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
	defaultIssuer   = "https://auth.x.ai"
	loginScope      = "openid profile email offline_access grok-cli:access api:access"
	deviceGrantType = "urn:ietf:params:oauth:grant-type:device_code"
	defaultLoginTTL = 5 * time.Minute
)

var (
	minPollInterval = time.Second
	slowDownStep    = 5 * time.Second
)

// AuthPath returns the file that holds the subscription session.
func AuthPath() string { return authPath() }

// AuthStatus describes the stored session without revealing tokens.
type AuthStatus struct {
	SignedIn bool
	// Problem says why the session is unusable.
	Problem string
}

// Status reports whether a Grok subscription session is stored.
func Status() AuthStatus {
	data, err := os.ReadFile(authPath())
	if errors.Is(err, os.ErrNotExist) {
		return AuthStatus{Problem: "Not signed in"}
	}
	if err != nil {
		return AuthStatus{Problem: "Cannot read the Grok auth file"}
	}
	var auth authFile
	switch {
	case json.Unmarshal(data, &auth) != nil:
		return AuthStatus{Problem: "Cannot parse the Grok auth file"}
	case auth.AuthMode != "subscription":
		return AuthStatus{Problem: "Grok auth file is not a subscription session"}
	case strings.TrimSpace(auth.Tokens.AccessToken) == "":
		return AuthStatus{Problem: "Grok auth file has no access token"}
	}
	return AuthStatus{SignedIn: true}
}

// Login starts interactive Grok sign-ins. The zero value is ready to use.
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

// DeviceLogin is one OAuth device authorization grant.
type DeviceLogin struct {
	UserCode string
	// VerificationURL is where the user enters UserCode. It may embed the code.
	VerificationURL string
	ExpiresIn       time.Duration
	login           Login
	deviceCode      string
	interval        time.Duration
}

func webURL(raw string) bool {
	u, err := url.Parse(raw)
	return err == nil && (u.Scheme == "https" || u.Scheme == "http") && u.Host != ""
}

// StartDevice requests a one-time code for the user to confirm.
func (l Login) StartDevice(ctx context.Context) (*DeviceLogin, error) {
	reply, err := oauth.PostForm(ctx, l.Client, l.issuer()+"/oauth2/device/code", url.Values{"client_id": {clientID}, "scope": {loginScope}})
	if err != nil {
		return nil, fmt.Errorf("could not start Grok device sign-in: %w", err)
	}
	if code, msg := reply.Error(); !reply.OK() || code != "" {
		return nil, fmt.Errorf("could not start Grok device sign-in: %s", msg)
	}
	var out struct {
		DeviceCode string        `json:"device_code"`
		UserCode   string        `json:"user_code"`
		URI        string        `json:"verification_uri"`
		Complete   string        `json:"verification_uri_complete"`
		ExpiresIn  oauth.Seconds `json:"expires_in"`
		Interval   oauth.Seconds `json:"interval"`
	}
	if reply.Decode(&out) != nil || out.DeviceCode == "" || out.UserCode == "" || !webURL(out.URI) {
		return nil, errors.New("xai: sign-in returned incomplete authorization details")
	}
	link := out.URI
	if webURL(out.Complete) {
		link = out.Complete
	}
	return &DeviceLogin{UserCode: out.UserCode, VerificationURL: link, ExpiresIn: out.ExpiresIn.Or(defaultLoginTTL),
		login: l, deviceCode: out.DeviceCode, interval: max(out.Interval.Or(5*time.Second), minPollInterval)}, nil
}

// Wait blocks until the user approves, then stores the session.
func (d *DeviceLogin) Wait(ctx context.Context) error {
	ctx, cancel := context.WithTimeout(ctx, d.ExpiresIn)
	defer cancel()
	interval := d.interval
	for {
		reply, err := oauth.PostForm(ctx, d.login.Client, d.login.issuer()+"/oauth2/token", url.Values{
			"client_id": {clientID}, "grant_type": {deviceGrantType}, "device_code": {d.deviceCode},
		})
		if err != nil {
			return fmt.Errorf("xai: sign-in failed: %w", err)
		}
		var out struct {
			AccessToken  string        `json:"access_token"`
			RefreshToken string        `json:"refresh_token"`
			ExpiresIn    oauth.Seconds `json:"expires_in"`
		}
		if reply.OK() && reply.Decode(&out) == nil && out.AccessToken != "" {
			return store(ctx, out.AccessToken, out.RefreshToken, out.ExpiresIn.Or(0))
		}
		switch code, msg := reply.Error(); code {
		case "authorization_pending":
		case "slow_down":
			interval += slowDownStep
		case "access_denied", "authorization_denied":
			return errors.New("xai: sign-in was denied")
		case "expired_token":
			return errors.New("xai: sign-in code expired; try again")
		default:
			return fmt.Errorf("xai: sign-in failed: %s", msg)
		}
		if err := oauth.Sleep(ctx, interval); err != nil {
			return err
		}
	}
}

func store(ctx context.Context, access, refresh string, ttl time.Duration) error {
	path := authPath()
	unlock, err := lockAuthFile(ctx, path)
	if err != nil {
		return err
	}
	defer unlock()
	if err := ctx.Err(); err != nil {
		return err
	}
	now := time.Now()
	tokens := authTokens{AccessToken: access, RefreshToken: refresh, LastRefresh: now.Format(time.RFC3339)}
	if ttl > 0 {
		tokens.ExpiresAt = now.Add(ttl).UnixMilli()
	}
	return writeAuthFile(path, authFile{AuthMode: "subscription", Tokens: tokens})
}
