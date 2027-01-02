package settingsapply

import (
	"fmt"
	"maps"
	"slices"
	"strings"
)

// ApplyRestart means the serve process must start again.
const ApplyRestart ApplyAction = "restart"

// processKeys are read once when the serve process starts.
var processKeys = []string{"host", "port", "logLevel"}

// ClassifyClient is Classify for changes a user's client makes. Clients may
// change process-level settings, which restart the serve process.
func ClassifyClient(before, after map[string]any) (ClassifyResult, error) {
	for _, key := range processKeys {
		if changedAt(before, after, "cometmind", key) {
			return ClassifyResult{Action: ApplyRestart, Gateway: changedAt(before, after, "cometmind", "gateway")}, nil
		}
	}
	return Classify(before, after)
}

// RedactSecret returns the value clients see for a stored secret.
func RedactSecret(value string) string {
	if strings.TrimSpace(value) == "" {
		return ""
	}
	return SecretSentinel
}

var secretNames = map[string]bool{
	"apikey": true, "api_key": true, "bottoken": true, "bot_token": true,
	"clientsecret": true, "client_secret": true, "token": true, "secret": true,
	"password": true, "accesstoken": true, "access_token": true,
	"refreshtoken": true, "refresh_token": true, "authtoken": true, "bearertoken": true,
}

// isSecretMap reports a map of MCP environment or header values, all treated
// as secret. encoding/json matches field names without regard to case.
func isSecretMap(key string) bool {
	return strings.EqualFold(key, "env") || strings.EqualFold(key, "headers")
}

// LooksLikeDiscordToken reports a bot token pasted where an env var name belongs.
func LooksLikeDiscordToken(value string) bool {
	parts := strings.Split(strings.TrimSpace(value), ".")
	return len(parts) == 3 && len(parts[0]) >= 18 && len(parts[1]) >= 4 && len(parts[2]) >= 20
}

func isSecretField(key string, value any) bool {
	if secretNames[strings.ToLower(key)] {
		_, isString := value.(string)
		return isString || value == nil
	}
	if strings.EqualFold(key, "botTokenEnv") {
		s, _ := value.(string)
		return LooksLikeDiscordToken(s) || IsSecretSentinel(s)
	}
	return false
}

// RedactForClient returns a copy of doc in which every stored secret is
// SecretSentinel and every unset secret is "".
func RedactForClient(doc map[string]any) map[string]any {
	out := deepCloneMap(doc)
	redactClient(out)
	return out
}

func redactClient(v any) {
	switch t := v.(type) {
	case map[string]any:
		for k, child := range t {
			if raw, ok := isServerURL(k, child); ok {
				t[k] = redactURL(raw)
				continue
			}
			if isSecretMap(k) {
				if m, ok := child.(map[string]any); ok {
					for name, value := range m {
						s, _ := value.(string)
						m[name] = RedactSecret(s)
					}
					continue
				}
			}
			if isSecretField(k, child) {
				s, _ := child.(string)
				t[k] = RedactSecret(s)
				continue
			}
			redactClient(child)
		}
	case []any:
		for _, child := range t {
			redactClient(child)
		}
	}
}

// ImportTokenKey marks an MCP server in a patch as newly imported. The item
// replaces any stored server with the same id and takes its redacted secrets
// from the import. The key is never stored.
const ImportTokenKey = "importToken"

// ImportSource returns the imported server, with its secrets, that token names.
type ImportSource func(token string) (map[string]any, error)

// MergeClientPatch applies a JSON merge patch (RFC 7386) from a client:
// objects merge, null removes a key, and other values replace. A secret that
// is omitted or holds the sentinel keeps its stored value; "" clears it. A
// sentinel with no stored value behind it is an error.
//
// Two lists accept per-item patches: providers and cometmind.mcp.servers. An
// object keyed by item id merges into each named item, adds unknown ids, and
// removes items patched with null.
func MergeClientPatch(base, patch map[string]any, imports ImportSource) (map[string]any, error) {
	m := &merger{imports: imports, strict: true}
	out := m.object(deepCloneMap(base), patch, "")
	stripHasValueKeys(out)
	resolveEmbeddingSecret(out, base, patch)
	return out, m.err
}

// ReplaceClientDocument replaces base with doc, keeping stored secrets that
// doc omits or sends as the sentinel. Redacted secrets with nothing stored
// are dropped, so an export from another machine can be imported.
func ReplaceClientDocument(base, doc map[string]any) map[string]any {
	m := &merger{replace: true}
	out := m.object(deepCloneMap(base), doc, "")
	stripHasValueKeys(out)
	resolveEmbeddingSecret(out, base, doc)
	return out
}

type merger struct {
	imports ImportSource
	replace bool
	strict  bool
	err     error
}

func (m *merger) fail(err error) {
	if m.err == nil {
		m.err = err
	}
}

func (m *merger) missing(what string) {
	if m.strict {
		m.fail(fmt.Errorf("no saved value for %s; enter it again", what))
	}
}

const (
	embeddingKeyPath = "cometmind.memory.embedding.apiKey"
	serverPath       = "cometmind.mcp.servers[]"
)

func keyedList(path string) bool {
	return path == "providers" || path == "cometmind.mcp.servers"
}

func join(path, key string) string {
	if path == "" {
		return key
	}
	return path + "." + key
}

func (m *merger) object(base, patch map[string]any, path string) map[string]any {
	if base == nil {
		base = map[string]any{}
	}
	out := base
	if m.replace {
		out = map[string]any{}
		for k, v := range base {
			if _, given := patch[k]; !given && (isSecretField(k, v) || isSecretMap(k)) {
				out[k] = v
			}
		}
	}
	for k, pv := range patch {
		child := join(path, k)
		prev := base[k]
		if raw, ok := isServerURL(k, pv); ok {
			stored, _ := prev.(string)
			out[k] = restoreURL(raw, stored, func(name string) { m.missing(child + "?" + name) })
			continue
		}
		switch {
		case isSecretMap(k):
			if pm, ok := pv.(map[string]any); ok {
				out[k] = m.secretMap(base, k, child, pm)
				continue
			}
		case IsSecretSentinel(pv):
			// The embedding key is derived, and clients echo one that may
			// come from the environment.
			if s, _ := prev.(string); strings.TrimSpace(s) == "" && child != embeddingKeyPath {
				m.missing(child)
			}
			if prev == nil {
				prev = ""
			}
			out[k] = prev
			continue
		}
		if pv == nil && !m.replace {
			delete(out, k)
			continue
		}
		prevMap, prevIsMap := prev.(map[string]any)
		switch p := pv.(type) {
		case map[string]any:
			if keyedList(child) && !m.replace {
				list, _ := prev.([]any)
				out[k] = m.keyed(list, p, child)
				continue
			}
			if !prevIsMap {
				prevMap = map[string]any{}
			}
			out[k] = m.object(prevMap, p, child)
		case []any:
			list, _ := prev.([]any)
			out[k] = m.list(list, p, child)
		default:
			out[k] = pv
		}
	}
	return out
}

func itemID(v any) string {
	item, _ := v.(map[string]any)
	id, _ := item["id"].(string)
	return id
}

func byID(list []any) map[string]map[string]any {
	out := map[string]map[string]any{}
	for _, v := range list {
		if id := itemID(v); id != "" {
			out[id] = v.(map[string]any)
		}
	}
	return out
}

// list replaces a whole list, matching items to earlier ones by id.
func (m *merger) list(prev, next []any, path string) []any {
	known := byID(prev)
	whole := merger{imports: m.imports, replace: true, strict: m.strict}
	defer func() {
		if whole.err != nil {
			m.fail(whole.err)
		}
	}()
	out := make([]any, 0, len(next))
	for _, v := range next {
		item, ok := v.(map[string]any)
		if !ok {
			out = append(out, deepCloneValue(v))
			continue
		}
		out = append(out, whole.item(known[itemID(item)], item, path))
	}
	return out
}

func (m *merger) keyed(prev []any, patch map[string]any, path string) []any {
	out := make([]any, 0, len(prev)+len(patch))
	seen := map[string]bool{}
	for _, v := range prev {
		id := itemID(v)
		seen[id] = true
		pv, given := patch[id]
		if !given || id == "" {
			out = append(out, v)
			continue
		}
		if p, ok := pv.(map[string]any); ok {
			p = cloneMap(p)
			p["id"] = id
			out = append(out, m.item(v.(map[string]any), p, path))
		}
	}
	for _, id := range sortedKeys(patch) {
		if p, ok := patch[id].(map[string]any); ok && !seen[id] {
			p = cloneMap(p)
			p["id"] = id
			out = append(out, m.item(nil, p, path))
		}
	}
	return out
}

func (m *merger) item(prev, patch map[string]any, path string) map[string]any {
	child := path + "[]"
	raw, imported := patch[ImportTokenKey]
	if !imported || child != serverPath {
		return m.object(cloneMap(prev), patch, child)
	}
	patch = cloneMap(patch)
	delete(patch, ImportTokenKey)
	if m.imports == nil {
		return m.object(cloneMap(prev), patch, child)
	}
	token, _ := raw.(string)
	source, err := m.imports(token)
	if err != nil {
		m.fail(err)
		return map[string]any{}
	}
	base := map[string]any{"id": patch["id"]}
	for _, k := range []string{"env", "headers", "url"} {
		if v, ok := source[k]; ok {
			base[k] = deepCloneValue(v)
		}
	}
	whole := merger{replace: true, strict: m.strict}
	out := whole.object(base, patch, child)
	if whole.err != nil {
		m.fail(whole.err)
	}
	return out
}

func (m *merger) secretMap(owner map[string]any, field, path string, patch map[string]any) map[string]any {
	prev, _ := owner[field].(map[string]any)
	out := map[string]any{}
	if !m.replace {
		out = cloneMap(prev)
	}
	for name, v := range patch {
		switch {
		case v == nil:
			delete(out, name)
		case IsSecretSentinel(v):
			if stored, _ := prev[name].(string); stored != "" {
				out[name] = stored
			} else {
				m.missing(join(path, name))
				delete(out, name)
			}
		default:
			out[name] = v
		}
	}
	return out
}

// resolveEmbeddingSecret keeps the embedding key in step with the provider it
// was copied from. Clients copy a provider's redacted key into the embedding.
func resolveEmbeddingSecret(out, base, patch map[string]any) {
	emb, ok := getPath(out, "cometmind", "memory", "embedding").(map[string]any)
	if !ok {
		return
	}
	patched, _ := getPath(patch, "cometmind", "memory", "embedding").(map[string]any)
	given, present := patched["apiKey"]
	if present && !IsSecretSentinel(given) {
		return
	}
	id, _ := emb["providerId"].(string)
	prevID, _ := getPath(base, "cometmind", "memory", "embedding", "providerId").(string)
	prevKey, _ := getPath(base, "cometmind", "memory", "embedding", "apiKey").(string)
	keyOf := func(doc map[string]any) (string, bool) {
		list, _ := doc["providers"].([]any)
		p, ok := byID(list)[id]
		if !ok || !embedsWithKey(p) {
			return "", false
		}
		key, _ := p["apiKey"].(string)
		return key, true
	}
	key, known := keyOf(out)
	if !known {
		if id != prevID && prevID != "" {
			emb["apiKey"] = ""
		}
		return
	}
	oldKey, _ := keyOf(base)
	if id != prevID || prevKey == oldKey || (present && prevKey == "") {
		emb["apiKey"] = key
	}
}

// embedsWithKey reports a provider whose API key can serve embeddings.
func embedsWithKey(p map[string]any) bool {
	method, _ := p["method"].(string)
	switch strings.TrimSpace(method) {
	case "openai", "openai-compatible", "opencode-go":
		return true
	}
	return false
}

func sortedKeys(m map[string]any) []string {
	return slices.Sorted(maps.Keys(m))
}
