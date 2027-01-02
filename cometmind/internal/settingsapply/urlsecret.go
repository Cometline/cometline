package settingsapply

import (
	"net/url"
	"regexp"
	"strings"
)

// credentialParam matches the names of query parameters and headers that
// carry a credential, such as API_KEY, tavilyApiKey, or access_token.
var credentialParam = regexp.MustCompile(`(?i)(?:^|[_.-]|[a-z0-9])(?:api[_.-]?key|api[_.-]?token|access[_.-]?token|auth[_.-]?token|token|secret|password|passwd)$|(?i)(?:^|[_.-])(?:key|auth|sig|signature)$|(?-i:[a-z0-9]Key)$`)

// IsCredentialParam reports whether a URL query parameter holds a secret.
func IsCredentialParam(name string) bool {
	return credentialParam.MatchString(strings.TrimSpace(name))
}

// mapQuerySecrets rewrites the raw value of each credential query parameter
// and leaves the rest of raw untouched.
func mapQuerySecrets(raw string, fn func(name, value string) string) string {
	base, rest, ok := strings.Cut(raw, "?")
	if !ok || strings.Contains(base, "#") {
		return raw
	}
	query, fragment, hasFragment := strings.Cut(rest, "#")
	pairs := strings.Split(query, "&")
	for i, pair := range pairs {
		rawName, value, ok := strings.Cut(pair, "=")
		if !ok {
			continue
		}
		name, err := url.QueryUnescape(rawName)
		if err != nil {
			name = rawName
		}
		if IsCredentialParam(name) {
			pairs[i] = rawName + "=" + fn(name, value)
		}
	}
	out := base + "?" + strings.Join(pairs, "&")
	if hasFragment {
		out += "#" + fragment
	}
	return out
}

func redactURL(raw string) string {
	return mapQuerySecrets(raw, func(_, value string) string {
		if value == "" {
			return ""
		}
		return SecretSentinel
	})
}

// restoreURL puts back the stored values of redacted query parameters. A
// parameter with no stored value is reported to missing and dropped.
func restoreURL(raw, prev string, missing func(name string)) string {
	if !strings.Contains(raw, SecretSentinel) {
		return raw
	}
	stored := map[string]string{}
	mapQuerySecrets(prev, func(name, value string) string {
		if value != "" {
			stored[strings.ToLower(name)] = value
		}
		return value
	})
	const drop = "\x00"
	out := mapQuerySecrets(raw, func(name, value string) string {
		if value != SecretSentinel {
			return value
		}
		if v, ok := stored[strings.ToLower(name)]; ok {
			return v
		}
		missing(name)
		return drop
	})
	if !strings.Contains(out, drop) {
		return out
	}
	base, rest, _ := strings.Cut(out, "?")
	query, fragment, hasFragment := strings.Cut(rest, "#")
	var kept []string
	for _, pair := range strings.Split(query, "&") {
		if !strings.HasSuffix(pair, "="+drop) {
			kept = append(kept, pair)
		}
	}
	if len(kept) > 0 {
		base += "?" + strings.Join(kept, "&")
	}
	if hasFragment {
		base += "#" + fragment
	}
	return base
}

func isServerURL(key string, v any) (string, bool) {
	s, ok := v.(string)
	return s, ok && strings.EqualFold(key, "url")
}

var queryInText = regexp.MustCompile(`([?&])([^=&?#\s"']+)=([^&#\s"']+)`)

// RedactURLSecretsInText hides credential query parameters in free text,
// such as an error that quotes a URL.
func RedactURLSecretsInText(text string) string {
	if !strings.Contains(text, "=") {
		return text
	}
	return queryInText.ReplaceAllStringFunc(text, func(match string) string {
		parts := queryInText.FindStringSubmatch(match)
		name, err := url.QueryUnescape(parts[2])
		if err != nil {
			name = parts[2]
		}
		if !IsCredentialParam(name) {
			return match
		}
		return parts[1] + parts[2] + "=" + SecretSentinel
	})
}
