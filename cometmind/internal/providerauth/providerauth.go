// Package providerauth runs interactive sign-ins for subscription providers
// on behalf of API clients. Credentials stay in the files comet-sdk reads;
// nothing returned here contains a token.
package providerauth

import (
	"context"
	"errors"
	"fmt"
	"html"
	"net"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/Cometline/cometline/comet-sdk/provider/codex"
	"github.com/Cometline/cometline/comet-sdk/provider/xai"
	"github.com/Cometline/cometline/cometmind/internal/id"
)

// Providers that support interactive sign-in.
const (
	Codex = "codex"
	XAI   = "xai"
)

// Sign-in methods.
const (
	MethodBrowser = "browser"
	MethodDevice  = "device"
)

// Flow states.
const (
	Pending   = "pending"
	Succeeded = "succeeded"
	Failed    = "failed"
	Cancelled = "cancelled"
)

const browserTTL = 10 * time.Minute

// Error kinds. Match them with errors.Is.
var (
	ErrInvalid  = errors.New("invalid sign-in request")
	ErrNotFound = errors.New("sign-in not found")
	ErrConflict = errors.New("sign-in already finished")
	ErrUpstream = errors.New("sign-in provider failed")
)

type kindError struct {
	kind error
	msg  string
}

func (e kindError) Error() string        { return e.msg }
func (e kindError) Is(target error) bool { return target == e.kind }

// Status describes the stored session of one provider.
type Status struct {
	Provider      string `json:"provider"`
	Authenticated bool   `json:"authenticated"`
	AccountID     string `json:"account_id,omitempty"`
	Message       string `json:"message,omitempty"`
}

// Flow is the client-visible state of one sign-in.
type Flow struct {
	ID       string `json:"id"`
	Provider string `json:"provider"`
	Method   string `json:"method"`
	Status   string `json:"status"`
	// URL is the page the user opens.
	URL string `json:"url"`
	// UserCode is the code the user enters in a device flow.
	UserCode string `json:"user_code,omitempty"`
	// CallbackListening reports that this host catches the browser redirect.
	// Either way the client may submit the redirect URL.
	CallbackListening bool   `json:"callback_listening"`
	ExpiresAt         int64  `json:"expires_at"`
	Error             string `json:"error,omitempty"`
}

// Config overrides endpoints for tests. The zero value uses the real ones.
type Config struct {
	CodexIssuer  string
	XAIIssuer    string
	CallbackAddr string
}

// Set only through -ldflags -X in end-to-end test builds.
var testIssuer, testCallbackAddr string

type flow struct {
	Flow
	ctx       context.Context
	cancel    context.CancelFunc
	browser   *codex.BrowserLogin
	server    *http.Server
	listener  net.Listener
	exchanged bool
}

// Manager keeps at most one flow per provider.
type Manager struct {
	ctx      context.Context
	codex    codex.Login
	xai      xai.Login
	callback string

	startMu sync.Mutex
	mu      sync.Mutex
	flows   map[string]*flow
}

// New returns a Manager whose flows end with ctx.
func New(ctx context.Context, cfg Config) *Manager {
	if cfg.CodexIssuer == "" {
		cfg.CodexIssuer = testIssuer
	}
	if cfg.XAIIssuer == "" {
		cfg.XAIIssuer = testIssuer
	}
	if cfg.CallbackAddr == "" {
		cfg.CallbackAddr = testCallbackAddr
	}
	if cfg.CallbackAddr == "" {
		cfg.CallbackAddr = net.JoinHostPort("127.0.0.1", strconv.Itoa(codex.CallbackPort))
	}
	return &Manager{ctx: ctx, codex: codex.Login{Issuer: cfg.CodexIssuer}, xai: xai.Login{Issuer: cfg.XAIIssuer}, callback: cfg.CallbackAddr, flows: map[string]*flow{}}
}

func unknown(provider string) error {
	return kindError{ErrNotFound, fmt.Sprintf("provider %q has no sign-in", provider)}
}

// Status reports whether provider has a stored session.
func (m *Manager) Status(provider string) (Status, error) {
	switch provider {
	case Codex:
		s := codex.Status()
		return Status{Provider: provider, Authenticated: s.SignedIn, AccountID: s.AccountID, Message: s.Problem}, nil
	case XAI:
		s := xai.Status()
		return Status{Provider: provider, Authenticated: s.SignedIn, Message: s.Problem}, nil
	}
	return Status{}, unknown(provider)
}

// Start begins a sign-in and cancels any earlier one for the provider. An
// empty method picks the browser flow for Codex and the device flow for xAI.
func (m *Manager) Start(ctx context.Context, provider, method string) (Flow, error) {
	switch {
	case provider != Codex && provider != XAI:
		return Flow{}, unknown(provider)
	case method == "" && provider == Codex:
		method = MethodBrowser
	case method == "":
		method = MethodDevice
	case method != MethodDevice && (method != MethodBrowser || provider != Codex):
		return Flow{}, kindError{ErrInvalid, fmt.Sprintf("%s does not support sign-in method %q", provider, method)}
	}
	m.startMu.Lock()
	defer m.startMu.Unlock()

	m.mu.Lock()
	if old := m.flows[provider]; old != nil {
		m.finish(old, Cancelled, "")
	}
	m.mu.Unlock()

	f := &flow{Flow: Flow{ID: id.New(), Provider: provider, Method: method, Status: Pending}}
	var ttl time.Duration
	var wait func(context.Context) error
	switch {
	case provider == XAI:
		d, err := m.xai.StartDevice(ctx)
		if err != nil {
			return Flow{}, kindError{ErrUpstream, err.Error()}
		}
		f.URL, f.UserCode, ttl, wait = d.VerificationURL, d.UserCode, d.ExpiresIn, d.Wait
	case method == MethodDevice:
		d, err := m.codex.StartDevice(ctx)
		if err != nil {
			return Flow{}, kindError{ErrUpstream, err.Error()}
		}
		f.URL, f.UserCode, ttl, wait = d.VerificationURL, d.UserCode, codex.DeviceLoginTTL, d.Wait
	default:
		f.browser = m.codex.StartBrowser()
		f.URL, ttl = f.browser.URL(), browserTTL
	}
	f.ExpiresAt = time.Now().Add(ttl).Unix()
	f.ctx, f.cancel = context.WithTimeout(m.ctx, ttl)

	m.mu.Lock()
	defer m.mu.Unlock()
	m.flows[provider] = f
	if f.browser != nil {
		m.listen(f)
	}
	context.AfterFunc(f.ctx, func() {
		m.mu.Lock()
		defer m.mu.Unlock()
		if errors.Is(f.ctx.Err(), context.DeadlineExceeded) {
			m.finish(f, Failed, "Sign-in timed out. Try again.")
		} else {
			m.finish(f, Cancelled, "")
		}
	})
	if wait != nil {
		go func() { m.settle(f, wait(f.ctx)) }()
	}
	return f.Flow, nil
}

// listen catches the redirect when the browser runs on this host. A taken
// port only leaves the pasted redirect. Callers hold m.mu.
func (m *Manager) listen(f *flow) {
	ln, err := net.Listen("tcp", m.callback)
	if err != nil {
		return
	}
	mux := http.NewServeMux()
	mux.HandleFunc("GET "+codex.CallbackPath, func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("Cache-Control", "no-store")
		if err := m.complete(f, r.URL.Query()); err != nil {
			w.WriteHeader(http.StatusBadRequest)
			_, _ = fmt.Fprintf(w, "<h1>ChatGPT sign-in failed</h1><p>%s</p>", html.EscapeString(err.Error()))
			return
		}
		_, _ = fmt.Fprint(w, "<h1>Signed in with ChatGPT</h1><p>You can return to Cometline.</p>")
	})
	srv := &http.Server{Handler: mux, ReadHeaderTimeout: 5 * time.Second}
	f.server, f.listener, f.CallbackListening = srv, ln, true
	go func() { _ = srv.Serve(ln) }()
}

// finish ends a pending flow. Callers hold m.mu.
func (m *Manager) finish(f *flow, status, msg string) {
	if f.Status != Pending {
		return
	}
	f.Status, f.Error, f.CallbackListening = status, msg, false
	f.cancel()
	if srv := f.server; srv != nil {
		// Free the port now and let a callback reply finish.
		_ = f.listener.Close()
		go func() {
			ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
			defer cancel()
			_ = srv.Shutdown(ctx)
		}()
	}
}

func (m *Manager) settle(f *flow, err error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	switch {
	case err == nil:
		m.finish(f, Succeeded, "")
	case errors.Is(f.ctx.Err(), context.DeadlineExceeded):
		m.finish(f, Failed, "Sign-in timed out. Try again.")
	case f.ctx.Err() != nil:
		m.finish(f, Cancelled, "")
	default:
		m.finish(f, Failed, err.Error())
	}
}

// complete handles a redirect. A wrong state leaves the flow pending, so a
// stray request cannot end it.
func (m *Manager) complete(f *flow, q url.Values) error {
	code, codeErr := f.browser.Code(q)
	if errors.Is(codeErr, codex.ErrStateMismatch) {
		return kindError{ErrInvalid, "This address does not belong to the current sign-in."}
	}
	m.mu.Lock()
	if f.Status != Pending || f.exchanged {
		m.mu.Unlock()
		return kindError{ErrConflict, "This sign-in has already finished."}
	}
	f.exchanged = true
	m.mu.Unlock()
	err := codeErr
	if err == nil {
		err = f.browser.Exchange(f.ctx, code)
	}
	m.settle(f, err)
	return err
}

func (m *Manager) find(provider, flowID string) (*flow, error) {
	if provider != Codex && provider != XAI {
		return nil, unknown(provider)
	}
	f := m.flows[provider]
	if f == nil || f.ID != flowID {
		return nil, kindError{ErrNotFound, "Sign-in not found."}
	}
	return f, nil
}

// Get returns the current state of a flow.
func (m *Manager) Get(provider, flowID string) (Flow, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	f, err := m.find(provider, flowID)
	if err != nil {
		return Flow{}, err
	}
	return f.Flow, nil
}

// Cancel ends a pending flow. Finished flows keep their state.
func (m *Manager) Cancel(provider, flowID string) (Flow, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	f, err := m.find(provider, flowID)
	if err != nil {
		return Flow{}, err
	}
	m.finish(f, Cancelled, "")
	return f.Flow, nil
}

// SubmitRedirect completes a browser flow with the address the user's
// browser was sent to.
func (m *Manager) SubmitRedirect(provider, flowID, redirect string) (Flow, error) {
	m.mu.Lock()
	f, err := m.find(provider, flowID)
	m.mu.Unlock()
	if err != nil {
		return Flow{}, err
	}
	if f.browser == nil {
		return Flow{}, kindError{ErrInvalid, "This sign-in does not use a redirect address."}
	}
	u, err := url.Parse(strings.TrimSpace(redirect))
	if err != nil || u.Path != codex.CallbackPath || (u.Hostname() != "localhost" && u.Hostname() != "127.0.0.1") {
		return Flow{}, kindError{ErrInvalid, "Paste the full address that starts with http://localhost:1455/auth/callback."}
	}
	if err := m.complete(f, u.Query()); errors.Is(err, ErrInvalid) || errors.Is(err, ErrConflict) {
		return Flow{}, err
	}
	return m.Get(provider, flowID)
}
