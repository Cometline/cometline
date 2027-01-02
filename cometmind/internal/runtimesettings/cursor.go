package runtimesettings

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"regexp"
	"strconv"
	"strings"

	"github.com/Cometline/cometline/cometmind/internal/settingsapply"
)

// ErrNoCursorConfig means Cursor has no MCP config on this machine.
var ErrNoCursorConfig = errors.New("cursor MCP config not found at ~/.cursor/mcp.json")

type cursorEntry struct {
	Command  string         `json:"command"`
	Args     []any          `json:"args"`
	Env      map[string]any `json:"env"`
	URL      string         `json:"url"`
	Headers  map[string]any `json:"headers"`
	Disabled bool           `json:"disabled"`
}

var nonSlug = regexp.MustCompile(`[^a-z0-9]+`)

func slugID(name string, taken map[string]bool) string {
	base := strings.Trim(nonSlug.ReplaceAllString(strings.ToLower(name), "-"), "-")
	if base == "" {
		base = "server"
	}
	id := base
	for n := 2; taken[id]; n++ {
		id = base + "-" + strconv.Itoa(n)
	}
	taken[id] = true
	return id
}

func text(v any) string {
	switch t := v.(type) {
	case nil:
		return ""
	case string:
		return strings.TrimSpace(t)
	default:
		return fmt.Sprint(t)
	}
}

func textMap(in map[string]any) Doc {
	out := Doc{}
	for k, v := range in {
		if k, v := strings.TrimSpace(k), text(v); k != "" && v != "" {
			out[k] = v
		}
	}
	return out
}

// readCursor returns Cursor's servers in file order with their secrets.
func readCursor(path string, taken map[string]bool) ([]Doc, error) {
	raw, err := os.ReadFile(path)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, ErrNoCursorConfig
	}
	if err != nil {
		return nil, fmt.Errorf("read cursor MCP config: %w", err)
	}
	var file struct {
		Servers json.RawMessage `json:"mcpServers"`
	}
	if err := json.Unmarshal(raw, &file); err != nil {
		return nil, invalidf("cursor MCP config is not valid JSON")
	}
	var out []Doc
	dec := json.NewDecoder(bytes.NewReader(file.Servers))
	if tok, err := dec.Token(); err != nil || tok != json.Delim('{') {
		return out, nil
	}
	for dec.More() {
		tok, err := dec.Token()
		if err != nil {
			return nil, invalidf("cursor MCP config is not valid JSON")
		}
		name, _ := tok.(string)
		var body json.RawMessage
		if err := dec.Decode(&body); err != nil {
			return nil, invalidf("cursor MCP config is not valid JSON")
		}
		var e cursorEntry
		if json.Unmarshal(body, &e) != nil {
			continue
		}
		server := Doc{"name": name, "enabled": !e.Disabled, "transport": "stdio", "command": "", "args": []any{}, "env": Doc{}, "url": "", "headers": Doc{}}
		if url := strings.TrimSpace(e.URL); url != "" {
			server["transport"], server["url"], server["headers"] = "http", url, textMap(e.Headers)
		} else if cmd := strings.TrimSpace(e.Command); cmd != "" {
			args := []any{}
			for _, a := range e.Args {
				if a := text(a); a != "" {
					args = append(args, a)
				}
			}
			server["command"], server["args"], server["env"] = cmd, args, textMap(e.Env)
		} else {
			continue
		}
		server["id"] = slugID(name, taken)
		out = append(out, server)
	}
	return out, nil
}

// CursorServers reads Cursor's MCP servers for a client to add to its draft.
// Their secrets stay here and fill in when the client saves those servers.
func (s *Service) CursorServers(existing []string) ([]any, error) {
	taken := map[string]bool{}
	for _, id := range existing {
		taken[id] = true
	}
	servers, err := readCursor(s.deps.CursorConfig, taken)
	if err != nil {
		return nil, err
	}
	s.mu.Lock()
	list := make([]any, 0, len(servers))
	for _, server := range servers {
		s.staged[str(server["id"])] = server
		list = append(list, server)
	}
	s.mu.Unlock()
	redacted := settingsapply.RedactForClient(Doc{"servers": list})
	out, _ := redacted["servers"].([]any)
	return out, nil
}

// stagedSecret runs under s.mu.
func (s *Service) stagedSecret(item map[string]any, field, name string) string {
	server := s.staged[str(item["id"])]
	if server == nil || str(server["name"]) != str(item["name"]) {
		// The draft may predate a restart of this process.
		server = nil
		servers, _ := readCursor(s.deps.CursorConfig, map[string]bool{})
		for _, candidate := range servers {
			if str(candidate["name"]) == str(item["name"]) {
				server = candidate
			}
		}
	}
	return str(obj(server[field])[name])
}
