package discovery

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/url"
	"regexp"
	"runtime"
	"strings"
	"sync"
	"time"

	"github.com/Cometline/cometline/cometmind/internal/provider"
)

// OllamaHealth reports whether a local daemon answers.
type OllamaHealth struct {
	OK      bool   `json:"ok"`
	State   string `json:"state"`
	BaseURL string `json:"base_url"`
	Version string `json:"version,omitempty"`
	Error   string `json:"error,omitempty"`
}

// OllamaModel is one installed model.
type OllamaModel struct {
	Name       string `json:"name"`
	Size       int64  `json:"size,omitempty"`
	Digest     string `json:"digest,omitempty"`
	ModifiedAt string `json:"modified_at,omitempty"`
}

// OllamaList is the installed models of one daemon.
type OllamaList struct {
	BaseURL string        `json:"base_url"`
	Models  []OllamaModel `json:"models"`
}

// ErrInvalidOllama rejects a request before it reaches the daemon.
var ErrInvalidOllama = errors.New("invalid ollama request")

type ollamaInputError string

func (e ollamaInputError) Error() string        { return string(e) }
func (e ollamaInputError) Is(target error) bool { return target == ErrInvalidOllama }

func ollamaBase(raw string) (string, error) {
	base := provider.NormalizeOllamaNativeBase(raw)
	u, err := url.Parse(base)
	if err == nil && (u.Scheme == "http" || u.Scheme == "https") {
		switch strings.ToLower(u.Hostname()) {
		case "127.0.0.1", "localhost", "::1":
			return base, nil
		}
	}
	return "", ollamaInputError("Ollama Local only allows loopback endpoints (127.0.0.1 / localhost)")
}

func ollamaHTTP() *http.Client {
	return &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
}

func ollamaGet(ctx context.Context, target string, timeout time.Duration) (*http.Response, context.CancelFunc, error) {
	ctx, cancel := context.WithTimeout(ctx, timeout)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
	if err != nil {
		cancel()
		return nil, nil, err
	}
	resp, err := ollamaHTTP().Do(req)
	if err != nil {
		cancel()
		return nil, nil, err
	}
	return resp, cancel, nil
}

func snippet(r io.Reader) string {
	b, _ := io.ReadAll(io.LimitReader(r, 200))
	return string(b)
}

// OllamaHealth checks whether the daemon at base answers.
func (c *Client) OllamaHealth(ctx context.Context, base string) (OllamaHealth, error) {
	base, err := ollamaBase(base)
	if err != nil {
		return OllamaHealth{}, err
	}
	resp, cancel, err := ollamaGet(ctx, base+"/api/version", 4*time.Second)
	if err != nil {
		return OllamaHealth{State: "missing", BaseURL: base, Error: err.Error()}, nil
	}
	defer cancel()
	defer resp.Body.Close()
	if resp.StatusCode/100 != 2 {
		return OllamaHealth{State: "unreachable", BaseURL: base, Error: fmt.Sprintf("Ollama returned %d", resp.StatusCode)}, nil
	}
	var body struct {
		Version string `json:"version"`
	}
	_ = json.NewDecoder(io.LimitReader(resp.Body, 1<<16)).Decode(&body)
	return OllamaHealth{OK: true, State: "healthy", BaseURL: base, Version: body.Version}, nil
}

// OllamaModels lists installed models.
func (c *Client) OllamaModels(ctx context.Context, base string) (OllamaList, error) {
	base, err := ollamaBase(base)
	if err != nil {
		return OllamaList{}, err
	}
	resp, cancel, err := ollamaGet(ctx, base+"/api/tags", 10*time.Second)
	if err != nil {
		return OllamaList{}, userError(fmt.Sprintf("Failed to reach %s: %v", base, err))
	}
	defer cancel()
	defer resp.Body.Close()
	if resp.StatusCode/100 != 2 {
		return OllamaList{}, userError(fmt.Sprintf("Failed to list Ollama models: %d %s", resp.StatusCode, snippet(resp.Body)))
	}
	var body struct {
		Models []struct {
			Name       string `json:"name"`
			Size       int64  `json:"size"`
			Digest     string `json:"digest"`
			ModifiedAt string `json:"modified_at"`
		} `json:"models"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 16<<20)).Decode(&body); err != nil {
		return OllamaList{}, fmt.Errorf("read Ollama models: %w", err)
	}
	out := OllamaList{BaseURL: base, Models: []OllamaModel{}}
	for _, m := range body.Models {
		if name := strings.TrimSpace(m.Name); name != "" {
			out.Models = append(out.Models, OllamaModel{Name: name, Size: m.Size, Digest: strings.TrimSpace(m.Digest), ModifiedAt: strings.TrimSpace(m.ModifiedAt)})
		}
	}
	return out, nil
}

// ollamaCatalog mirrors cometline/src/lib/ollama/catalog.ts: macOS name, then
// the name for other platforms.
var ollamaCatalog = map[string][2]string{
	"private-memory":             {"qwen3-embedding:0.6b", "qwen3-embedding:0.6b"},
	"local-companion-efficient":  {"gemma4:e2b-mlx", "gemma4:e2b"},
	"local-companion-better":     {"gemma4:e4b-mlx", "gemma4:e4b"},
	"private-memory-lightweight": {"embeddinggemma", "embeddinggemma"},
}

var ollamaName = regexp.MustCompile(`^[a-zA-Z0-9]([a-zA-Z0-9._:-]{0,198}[a-zA-Z0-9])?$`)

func pullName(catalogID, name, goos string) (string, error) {
	if id := strings.TrimSpace(catalogID); id != "" {
		entry, ok := ollamaCatalog[id]
		if !ok {
			return "", ollamaInputError("Unknown Ollama catalog model: " + id)
		}
		if goos == "darwin" {
			return entry[0], nil
		}
		return entry[1], nil
	}
	name = strings.TrimSpace(name)
	if !ollamaName.MatchString(name) {
		return "", ollamaInputError("Invalid Ollama model name")
	}
	return name, nil
}

// PullProgress is one update of a model download.
type PullProgress struct {
	Model     string `json:"model"`
	Status    string `json:"status"`
	Total     int64  `json:"total,omitempty"`
	Completed int64  `json:"completed,omitempty"`
	Percent   int    `json:"percent,omitempty"`
	Done      bool   `json:"done"`
}

// PullResult is the outcome of a finished download.
type PullResult struct {
	Model  string        `json:"model"`
	Models []OllamaModel `json:"models"`
}

// Puller runs one Ollama download at a time.
type Puller struct {
	Client *Client

	mu     sync.Mutex
	cancel context.CancelFunc
	model  string
}

// ErrPullBusy means another download is running.
var ErrPullBusy = errors.New("another Ollama model pull is already in progress")

// Pull downloads a model and reports progress until it finishes.
func (p *Puller) Pull(ctx context.Context, base, catalogID, name string, progress func(PullProgress)) (PullResult, error) {
	base, err := ollamaBase(base)
	if err != nil {
		return PullResult{}, err
	}
	model, err := pullName(catalogID, name, runtime.GOOS)
	if err != nil {
		return PullResult{}, err
	}
	ctx, cancel := context.WithTimeout(ctx, time.Hour)
	defer cancel()
	p.mu.Lock()
	if p.cancel != nil {
		p.mu.Unlock()
		return PullResult{}, ErrPullBusy
	}
	p.cancel, p.model = cancel, model
	p.mu.Unlock()
	defer func() {
		p.mu.Lock()
		p.cancel, p.model = nil, ""
		p.mu.Unlock()
	}()

	res, err := p.pull(ctx, base, model, progress)
	if err != nil && ctx.Err() != nil {
		return PullResult{}, userError("Ollama pull cancelled")
	}
	return res, err
}

func (p *Puller) pull(ctx context.Context, base, model string, progress func(PullProgress)) (PullResult, error) {
	health, err := p.Client.OllamaHealth(ctx, base)
	if err != nil {
		return PullResult{}, err
	}
	if !health.OK {
		return PullResult{}, userError(health.Error)
	}
	body, _ := json.Marshal(map[string]any{"name": model, "stream": true})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, base+"/api/pull", bytes.NewReader(body))
	if err != nil {
		return PullResult{}, err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := ollamaHTTP().Do(req)
	if err != nil {
		return PullResult{}, err
	}
	defer resp.Body.Close()
	if resp.StatusCode/100 != 2 {
		return PullResult{}, userError(fmt.Sprintf("Ollama pull failed: %d %s", resp.StatusCode, snippet(resp.Body)))
	}
	scan := bufio.NewScanner(resp.Body)
	scan.Buffer(make([]byte, 0, 4096), 64<<10)
	status := ""
	for scan.Scan() {
		var ev struct {
			Status    string `json:"status"`
			Total     int64  `json:"total"`
			Completed int64  `json:"completed"`
			Error     string `json:"error"`
		}
		line := bytes.TrimSpace(scan.Bytes())
		if len(line) == 0 || json.Unmarshal(line, &ev) != nil {
			continue
		}
		if ev.Error != "" {
			return PullResult{}, userError(ev.Error)
		}
		if ev.Status != "" {
			status = ev.Status
		}
		up := PullProgress{Model: model, Status: status, Total: ev.Total, Completed: ev.Completed, Done: ev.Status == "success"}
		if ev.Total > 0 {
			up.Percent = min(100, int(math.Round(float64(ev.Completed)/float64(ev.Total)*100)))
		}
		progress(up)
	}
	if err := scan.Err(); err != nil {
		return PullResult{}, fmt.Errorf("read Ollama pull progress: %w", err)
	}
	listed, err := p.Client.OllamaModels(ctx, base)
	if err != nil {
		return PullResult{}, err
	}
	return PullResult{Model: model, Models: listed.Models}, nil
}

// Cancel stops the running download and returns its model, or "".
func (p *Puller) Cancel() string {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.cancel == nil {
		return ""
	}
	p.cancel()
	return p.model
}
