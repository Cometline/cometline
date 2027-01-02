// Package discovery asks model providers which models they offer and manages
// a local Ollama daemon, so clients never need provider credentials.
package discovery

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"time"

	"github.com/Cometline/cometline/comet-sdk/provider/codex"
	"github.com/Cometline/cometline/comet-sdk/provider/xai"
)

const (
	fetchTimeout = 30 * time.Second
	codexBase    = "https://chatgpt.com/backend-api/codex"
	xaiBase      = "https://api.x.ai/v1"
	opencodeBase = "https://opencode.ai/zen/go/v1"
)

// Request names a provider endpoint and the credential to use.
type Request struct {
	Method  string
	BaseURL string
	APIKey  string
}

// Client discovers models. The zero value is ready to use.
type Client struct {
	HTTP      *http.Client
	codexAuth func(context.Context, *http.Client, http.Header) error
	xaiToken  func(context.Context, *http.Client) (string, error)
}

func (c *Client) http() *http.Client {
	if c.HTTP != nil {
		return c.HTTP
	}
	return &http.Client{
		// Credentials must not follow a redirect to another host.
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if req.URL.Host != via[0].URL.Host || len(via) > 5 {
				return http.ErrUseLastResponse
			}
			return nil
		},
	}
}

func trimBase(s string) string { return strings.TrimRight(strings.TrimSpace(s), "/") }

func orDefault(s, def string) string {
	if s = trimBase(s); s == "" {
		return def
	}
	return s
}

// modelsURL tolerates base URLs that already end in /v1.
func modelsURL(base string) (string, error) {
	base = trimBase(base)
	if base == "" {
		return "", userError("Base URL is required")
	}
	if len(base) >= 17 && strings.EqualFold(base[len(base)-17:], "/chat/completions") {
		base = base[:len(base)-17]
	}
	if strings.HasSuffix(base, "/v1") {
		return base + "/models", nil
	}
	return base + "/v1/models", nil
}

type userError string

func (e userError) Error() string { return string(e) }

// Models lists the model ids a provider offers. Error text is part of the
// contract with clients: "Failed to reach ..." and "5xx: ..." are retried.
func (c *Client) Models(ctx context.Context, req Request) ([]string, error) {
	header := http.Header{"Accept": {"application/json"}}
	var target, empty string
	var err error
	allowArray := true
	secret := ""
	switch req.Method {
	case "opencode-go":
		target, err = modelsURL(orDefault(req.BaseURL, opencodeBase))
		empty = "No models returned by OpenCode Go"
	case "codex":
		return c.codexModels(ctx, req.BaseURL)
	case "xai":
		borrow := c.xaiToken
		if borrow == nil {
			borrow = xai.BorrowToken
			if err := pinned(req.BaseURL, xaiBase); err != nil {
				return nil, err
			}
		}
		if secret, err = borrow(ctx, c.http()); err != nil {
			return nil, err
		}
		target, err = modelsURL(orDefault(req.BaseURL, xaiBase))
		header.Set("Authorization", "Bearer "+secret)
		header.Set("User-Agent", "cometline")
		empty = "No models returned by xAI"
	case "ollama":
		listed, err := c.OllamaModels(ctx, req.BaseURL)
		if err != nil {
			return nil, err
		}
		if len(listed.Models) == 0 {
			return nil, userError("No models installed in Ollama yet. Pull a model first.")
		}
		out := make([]string, 0, len(listed.Models))
		for _, m := range listed.Models {
			out = append(out, m.Name)
		}
		return out, nil
	default:
		if target, err = modelsURL(req.BaseURL); err != nil {
			return nil, err
		}
		if secret = strings.TrimSpace(req.APIKey); secret == "" {
			return nil, userError("API key is required")
		}
		if req.Method == "anthropic" {
			header.Set("x-api-key", secret)
			header.Set("anthropic-version", "2023-06-01")
			empty, allowArray = "No models returned by Anthropic", false
		} else {
			header.Set("Authorization", "Bearer "+secret)
			empty = "No models returned by provider"
		}
	}
	if err != nil {
		return nil, err
	}
	payload, err := c.get(ctx, target, header, secret)
	if err != nil {
		return nil, err
	}
	var items []any
	switch p := payload.(type) {
	case map[string]any:
		items, _ = p["data"].([]any)
	case []any:
		if allowArray {
			items = p
		}
	}
	return collect(items, empty, "id")
}

func (c *Client) codexModels(ctx context.Context, base string) ([]string, error) {
	auth := c.codexAuth
	if auth == nil {
		auth = codex.Authorize
		if err := pinned(base, codexBase); err != nil {
			return nil, err
		}
	}
	header := http.Header{"Accept": {"application/json"}}
	if err := auth(ctx, c.http(), header); err != nil {
		return nil, err
	}
	secret := strings.TrimPrefix(header.Get("Authorization"), "Bearer ")
	payload, err := c.get(ctx, orDefault(base, codexBase)+"/models?client_version=1.0.0", header, secret)
	if err != nil {
		return nil, err
	}
	obj, _ := payload.(map[string]any)
	items, ok := obj["models"].([]any)
	if !ok {
		items, _ = obj["data"].([]any)
	}
	items = slices.DeleteFunc(items, func(v any) bool {
		m, _ := v.(map[string]any)
		return m["supported_in_api"] == false || m["visibility"] == "hidden"
	})
	return collect(items, "No models returned by Codex", "slug", "id")
}

// pinned keeps a subscription session on its own provider's host.
func pinned(base, def string) error {
	got, err := url.Parse(orDefault(base, def))
	want, _ := url.Parse(def)
	if err != nil || got.Scheme != want.Scheme || !strings.EqualFold(got.Host, want.Host) {
		return userError("This provider only works with " + def)
	}
	return nil
}

func collect(items []any, empty string, keys ...string) ([]string, error) {
	var out []string
	for _, v := range items {
		id, _ := v.(string)
		if m, ok := v.(map[string]any); ok {
			for _, k := range keys {
				if id, _ = m[k].(string); id != "" {
					break
				}
			}
		}
		if id = strings.TrimSpace(id); id != "" {
			out = append(out, id)
		}
	}
	if len(out) == 0 {
		return nil, userError(empty)
	}
	slices.Sort(out)
	return slices.Compact(out), nil
}

func (c *Client) get(ctx context.Context, target string, header http.Header, secret string) (any, error) {
	u, err := url.Parse(target)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		return nil, userError("Base URL must be an http or https URL")
	}
	ctx, cancel := context.WithTimeout(ctx, fetchTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
	if err != nil {
		return nil, err
	}
	req.Header = header
	resp, err := c.http().Do(req)
	if err != nil {
		if errors.Is(err, context.DeadlineExceeded) {
			return nil, userError(fmt.Sprintf("Timed out after %ds contacting %s. Check the base URL, VPN or network access, and that the provider exposes GET /v1/models.", int(fetchTimeout.Seconds()), target))
		}
		var uerr *url.Error
		if errors.As(err, &uerr) {
			err = uerr.Err
		}
		return nil, userError(fmt.Sprintf("Failed to reach %s: %v", target, err))
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, 16<<20))
	if err != nil {
		return nil, userError(fmt.Sprintf("Failed to reach %s: %v", target, err))
	}
	if resp.StatusCode < 200 || resp.StatusCode > 299 {
		detail := strings.TrimSpace(string(body))
		if secret != "" {
			detail = strings.ReplaceAll(detail, secret, "[redacted]")
		}
		if len(detail) > 2000 {
			detail = detail[:2000]
		}
		if detail == "" {
			detail = http.StatusText(resp.StatusCode)
		}
		return nil, userError(fmt.Sprintf("%d: %s", resp.StatusCode, detail))
	}
	var payload any
	if err := json.Unmarshal(body, &payload); err != nil {
		return nil, userError("Provider did not return JSON from " + target)
	}
	return payload, nil
}
