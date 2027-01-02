// Package oauth holds helpers shared by the subscription sign-in flows.
package oauth

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

const (
	requestTimeout = 30 * time.Second
	maxBody        = 1 << 20
)

// Reply is one response from an authorization server.
type Reply struct {
	Status int
	Body   []byte
}

func (r Reply) OK() bool { return r.Status >= 200 && r.Status < 300 }

// Decode unmarshals the body.
func (r Reply) Decode(v any) error { return json.Unmarshal(r.Body, v) }

// Error returns the OAuth error code and a message safe to show.
func (r Reply) Error() (code, message string) {
	var e struct {
		Error json.RawMessage `json:"error"`
		Desc  string          `json:"error_description"`
	}
	_ = json.Unmarshal(r.Body, &e)
	if json.Unmarshal(e.Error, &code) != nil {
		var nested struct{ Code, Message string }
		if json.Unmarshal(e.Error, &nested) == nil {
			code = nested.Code
			if e.Desc == "" {
				e.Desc = nested.Message
			}
		}
	}
	message = e.Desc
	if message == "" {
		message = code
	}
	if message == "" {
		message = fmt.Sprintf("status %d", r.Status)
	}
	if len(message) > 300 {
		message = message[:300]
	}
	return code, message
}

func PostForm(ctx context.Context, client *http.Client, endpoint string, form url.Values) (Reply, error) {
	return post(ctx, client, endpoint, "application/x-www-form-urlencoded", []byte(form.Encode()))
}

func PostJSON(ctx context.Context, client *http.Client, endpoint string, body any) (Reply, error) {
	raw, err := json.Marshal(body)
	if err != nil {
		return Reply{}, err
	}
	return post(ctx, client, endpoint, "application/json", raw)
}

func post(ctx context.Context, client *http.Client, endpoint, contentType string, body []byte) (Reply, error) {
	ctx, cancel := context.WithTimeout(ctx, requestTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(body))
	if err != nil {
		return Reply{}, err
	}
	req.Header.Set("Content-Type", contentType)
	req.Header.Set("Accept", "application/json")
	req.Header.Set("User-Agent", "cometline")
	if client == nil {
		client = http.DefaultClient
	}
	resp, err := client.Do(req)
	if err != nil {
		return Reply{}, err
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(io.LimitReader(resp.Body, maxBody))
	if err != nil {
		return Reply{}, err
	}
	return Reply{Status: resp.StatusCode, Body: data}, nil
}

// Seconds accepts a number or a numeric string.
type Seconds float64

func (s *Seconds) UnmarshalJSON(b []byte) error {
	v, err := strconv.ParseFloat(strings.TrimSpace(strings.Trim(string(b), `"`)), 64)
	if err == nil && v > 0 && v < 1e9 {
		*s = Seconds(v)
	}
	return nil
}

// Or returns the duration, or fallback when unset.
func (s Seconds) Or(fallback time.Duration) time.Duration {
	if s <= 0 {
		return fallback
	}
	return time.Duration(float64(s) * float64(time.Second))
}

// Sleep waits for d or until ctx ends.
func Sleep(ctx context.Context, d time.Duration) error {
	t := time.NewTimer(d)
	defer t.Stop()
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-t.C:
		return nil
	}
}

// Claims decodes a JWT payload without verifying it.
func Claims(token string, v any) bool {
	parts := strings.Split(token, ".")
	if len(parts) < 2 {
		return false
	}
	payload, err := base64.RawURLEncoding.DecodeString(strings.TrimRight(parts[1], "="))
	return err == nil && json.Unmarshal(payload, v) == nil
}

// WriteFile replaces a credential file atomically with mode 0600.
func WriteFile(path string, v any) error {
	data, err := json.MarshalIndent(v, "", "  ")
	if err != nil {
		return err
	}
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	f, err := os.CreateTemp(dir, filepath.Base(path)+".*.tmp")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	_, err = f.Write(append(data, '\n'))
	if closeErr := f.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return err
	}
	return os.Rename(f.Name(), path)
}
