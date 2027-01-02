package runtimesettings

import (
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"github.com/Cometline/cometline/cometmind/internal/paths"
)

// defaultsJSON is the document a fresh runtime starts with. The renderer's
// schema test checks that it matches the defaults the UI assumes.
//
//go:embed defaults.json
var defaultsJSON []byte

// Defaults returns a fresh default document.
func Defaults() Doc {
	var doc Doc
	if err := json.Unmarshal(defaultsJSON, &doc); err != nil {
		panic(err)
	}
	return doc
}

// FileStore keeps the document in a private JSON file.
type FileStore struct{ Path string }

func (f FileStore) Load() (Doc, error) {
	raw, err := paths.ReadFile(f.Path)
	if errors.Is(err, fs.ErrNotExist) {
		return Doc{}, nil
	}
	if err != nil {
		return nil, fmt.Errorf("read settings: %w", err)
	}
	var doc Doc
	if err := json.Unmarshal(raw, &doc); err != nil {
		return nil, fmt.Errorf("parse settings: %w", err)
	}
	if doc == nil {
		doc = Doc{}
	}
	return doc, nil
}

func (f FileStore) Save(doc Doc) error {
	raw, err := json.MarshalIndent(doc, "", "  ")
	if err != nil {
		return fmt.Errorf("encode settings: %w", err)
	}
	tmp, err := os.CreateTemp(filepath.Dir(f.Path), ".settings-*.tmp")
	if err != nil {
		return fmt.Errorf("write settings: %w", err)
	}
	defer os.Remove(tmp.Name())
	_, err = tmp.Write(append(raw, '\n'))
	if closeErr := tmp.Close(); err == nil {
		err = closeErr
	}
	if err == nil {
		err = os.Rename(tmp.Name(), f.Path)
	}
	if err != nil {
		return fmt.Errorf("write settings: %w", err)
	}
	return nil
}

// Seed writes the default document when none exists.
func (f FileStore) Seed() error {
	if _, err := os.Stat(f.Path); !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	return f.Save(Defaults())
}

func str(v any) string {
	s, _ := v.(string)
	return strings.TrimSpace(s)
}

func trimURL(s string) string { return strings.TrimRight(strings.TrimSpace(s), "/") }

func obj(v any) Doc {
	m, _ := v.(Doc)
	return m
}

func objects(v any) []Doc {
	list, _ := v.([]any)
	out := make([]Doc, 0, len(list))
	for _, item := range list {
		if m := obj(item); m != nil {
			out = append(out, m)
		}
	}
	return out
}

func strs(v any) []string {
	list, _ := v.([]any)
	out := make([]string, 0, len(list))
	for _, item := range list {
		if s := str(item); s != "" {
			out = append(out, s)
		}
	}
	return out
}

// fill adds default values for keys doc lacks. The config loader reads a
// missing boolean as false, so a partial document must be completed before a
// patch touches one of its leaves.
func fill(doc, defaults Doc) {
	for k, def := range defaults {
		cur, ok := doc[k]
		if !ok || cur == nil {
			doc[k] = def
			continue
		}
		if d, c := obj(def), obj(cur); d != nil && c != nil {
			fill(c, d)
		}
	}
}

func (s *Service) complete(doc Doc) Doc {
	defaults := Defaults()
	if doc["cometmind"] == nil {
		doc["cometmind"] = Doc{}
	}
	cm := obj(doc["cometmind"])
	if cm != nil {
		delete(cm, "systemPromptPath")
		fill(cm, obj(defaults["cometmind"]))
		if discord := obj(obj(cm["gateway"])["discord"]); discord != nil && str(discord["workspacePath"]) == "" {
			discord["workspacePath"] = s.deps.DefaultWorkspace
		}
	}
	if doc["providers"] == nil {
		doc["providers"] = []any{}
	}
	if list, ok := doc["providers"].([]any); ok {
		doc["providers"] = withBuiltinProviders(list, objects(defaults["providers"]))
	}
	for _, k := range []string{"defaultProviderId", "defaultModelId"} {
		if _, ok := doc[k]; !ok {
			doc[k] = ""
		}
	}
	return doc
}

// withBuiltinProviders lists the built-in providers first, then custom ones.
func withBuiltinProviders(list []any, builtins []Doc) []any {
	byID := map[string]Doc{}
	for _, p := range objects(list) {
		byID[str(p["id"])] = p
	}
	out := make([]any, 0, len(list)+len(builtins))
	seen := map[string]bool{}
	for _, b := range builtins {
		id := str(b["id"])
		seen[id] = true
		if p, ok := byID[id]; ok {
			fill(p, b)
			out = append(out, p)
			continue
		}
		out = append(out, b)
	}
	for _, item := range list {
		if p := obj(item); p != nil && seen[str(p["id"])] {
			continue
		}
		out = append(out, item)
	}
	return out
}

func usable(p Doc) bool {
	enabled, _ := p["enabled"].(bool)
	return enabled && len(strs(p["enabledModels"])) > 0
}

// normalizeProviders drops keys from providers that never use one and keeps
// the default model pointing at an enabled model.
func normalizeProviders(doc, before Doc) {
	providers := objects(doc["providers"])
	for _, p := range providers {
		switch str(p["method"]) {
		case "codex", "xai", "ollama":
			p["apiKey"] = ""
		}
		if models := strs(p["enabledModels"]); len(models) > 0 {
			p["selectedModel"] = models[0]
		}
	}
	pick := func(id string) Doc {
		for _, p := range providers {
			if usable(p) && str(p["id"]) == id {
				return p
			}
		}
		return nil
	}
	chosen := pick(str(doc["defaultProviderId"]))
	if chosen == nil {
		chosen = pick(str(before["defaultProviderId"]))
	}
	if chosen == nil {
		if i := slices.IndexFunc(providers, usable); i >= 0 {
			chosen = providers[i]
		}
	}
	if chosen == nil {
		return
	}
	models := strs(chosen["enabledModels"])
	doc["defaultProviderId"] = str(chosen["id"])
	if !slices.Contains(models, str(doc["defaultModelId"])) {
		doc["defaultModelId"] = models[0]
	}
}
