package discovery

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
)

func serve(t *testing.T, h http.HandlerFunc) string {
	t.Helper()
	srv := httptest.NewServer(h)
	t.Cleanup(srv.Close)
	return srv.URL
}

func TestModels(t *testing.T) {
	base := serve(t, func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/v1/models":
			if r.Header.Get("x-api-key") == "k" && r.Header.Get("anthropic-version") != "" {
				fmt.Fprint(w, `{"data":[{"id":"claude"}]}`)
				return
			}
			if r.Header.Get("Authorization") == "Bearer bad" {
				w.WriteHeader(401)
				fmt.Fprint(w, "invalid key bad")
				return
			}
			fmt.Fprint(w, `{"data":[{"id":"b"},{"id":"a"},{"id":"a"},{}]}`)
		case "/arr/v1/models":
			fmt.Fprint(w, `["z"]`)
		case "/empty/v1/models":
			fmt.Fprint(w, `{"data":[]}`)
		case "/codex/models":
			fmt.Fprint(w, `{"models":[{"slug":"gpt"},{"slug":"x","visibility":"hidden"},{"slug":"y","supported_in_api":false}]}`)
		}
	})
	c := &Client{
		codexAuth: func(_ context.Context, _ *http.Client, h http.Header) error {
			h.Set("Authorization", "Bearer t")
			return nil
		},
		xaiToken: func(context.Context, *http.Client) (string, error) { return "t", nil },
	}
	for _, tc := range []struct {
		req  Request
		want []string
		err  string
	}{
		{req: Request{"openai", base, "k"}, want: []string{"a", "b"}},
		{req: Request{"openai", base + "/v1/chat/completions", "k"}, want: []string{"a", "b"}},
		{req: Request{"anthropic", base, "k"}, want: []string{"claude"}},
		{req: Request{"openai-compatible", base + "/arr", "k"}, want: []string{"z"}},
		{req: Request{"anthropic", base + "/arr", "k"}, err: "No models returned by Anthropic"},
		{req: Request{"opencode-go", base, ""}, want: []string{"a", "b"}},
		{req: Request{"xai", base, ""}, want: []string{"a", "b"}},
		{req: Request{"codex", base + "/codex", ""}, want: []string{"gpt"}},
		{req: Request{"openai", base, "bad"}, err: "401: invalid key [redacted]"},
		{req: Request{"openai", base + "/empty", "k"}, err: "No models returned by provider"},
		{req: Request{"openai", "", "k"}, err: "Base URL is required"},
		{req: Request{"openai", base, ""}, err: "API key is required"},
		{req: Request{"openai", "file:///etc", "k"}, err: "http or https"},
		{req: Request{"openai", "http://127.0.0.1:1", "k"}, err: "Failed to reach"},
	} {
		got, err := c.Models(t.Context(), tc.req)
		if tc.err != "" {
			if err == nil || !strings.Contains(err.Error(), tc.err) {
				t.Errorf("%+v: err = %v, want %q", tc.req, err, tc.err)
			}
			continue
		}
		if err != nil || !slices.Equal(got, tc.want) {
			t.Errorf("%+v = %v, %v", tc.req, got, err)
		}
	}
	for _, method := range []string{"codex", "xai"} {
		if _, err := (&Client{}).Models(t.Context(), Request{Method: method, BaseURL: base}); err == nil || !strings.Contains(err.Error(), "only works with") {
			t.Errorf("%s: err = %v", method, err)
		}
	}
}

func TestOllama(t *testing.T) {
	block := make(chan struct{})
	base := serve(t, func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/version":
			fmt.Fprint(w, `{"version":"0.9"}`)
		case "/api/tags":
			fmt.Fprint(w, `{"models":[{"name":"m:1","size":10,"modified_at":"now"},{"name":""}]}`)
		case "/api/pull":
			var buf [200]byte
			n, _ := r.Body.Read(buf[:])
			body := string(buf[:n])
			switch {
			case strings.Contains(body, "fail"):
				fmt.Fprintln(w, `{"error":"no such model"}`)
			case strings.Contains(body, "slow"):
				fmt.Fprintln(w, `{"status":"pulling"}`)
				w.(http.Flusher).Flush()
				<-block
			default:
				fmt.Fprintln(w, `{"status":"pulling","total":200,"completed":50}`)
				fmt.Fprintln(w, `{"status":"success"}`)
			}
		}
	})
	defer close(block)
	ctx := t.Context()
	c := &Client{}
	if h, err := c.OllamaHealth(ctx, base+"/v1"); err != nil || !h.OK || h.Version != "0.9" || h.BaseURL != base {
		t.Fatalf("health = %+v, %v", h, err)
	}
	if h, _ := c.OllamaHealth(ctx, "http://127.0.0.1:1"); h.State != "missing" {
		t.Fatalf("health = %+v", h)
	}
	if _, err := c.OllamaHealth(ctx, "http://example.com:11434"); !errors.Is(err, ErrInvalidOllama) {
		t.Fatalf("err = %v", err)
	}
	if got, err := c.Models(ctx, Request{Method: "ollama", BaseURL: base}); err != nil || !slices.Equal(got, []string{"m:1"}) {
		t.Fatalf("models = %v, %v", got, err)
	}

	p := &Puller{Client: c}
	var seen []PullProgress
	res, err := p.Pull(ctx, base, "", "m:1", func(u PullProgress) { seen = append(seen, u) })
	if err != nil || res.Model != "m:1" || len(res.Models) != 1 || len(seen) != 2 || seen[0].Percent != 25 || !seen[1].Done {
		t.Fatalf("pull = %+v %+v %v", res, seen, err)
	}
	if _, err := p.Pull(ctx, base, "", "fail", func(PullProgress) {}); err == nil || err.Error() != "no such model" {
		t.Fatalf("err = %v", err)
	}
	for _, bad := range []string{"", "a/b", "http://x"} {
		if _, err := p.Pull(ctx, base, "", bad, nil); !errors.Is(err, ErrInvalidOllama) {
			t.Errorf("%q: err = %v", bad, err)
		}
	}
	started := make(chan struct{})
	done := make(chan error)
	go func() {
		_, err := p.Pull(ctx, base, "", "slow", func(PullProgress) { close(started) })
		done <- err
	}()
	<-started
	if _, err := p.Pull(ctx, base, "", "m:1", nil); !errors.Is(err, ErrPullBusy) {
		t.Fatalf("err = %v", err)
	}
	if p.Cancel() != "slow" {
		t.Fatal("cancel missed the pull")
	}
	if err := <-done; err == nil || err.Error() != "Ollama pull cancelled" {
		t.Fatalf("err = %v", err)
	}
	if name, _ := pullName("local-companion-better", "", "linux"); name != "gemma4:e4b" {
		t.Fatalf("name = %q", name)
	}
}
