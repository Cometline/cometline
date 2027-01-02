package settingsapply

import "testing"

func TestRedactURL(t *testing.T) {
	for in, want := range map[string]string{
		"https://x/mcp":                              "https://x/mcp",
		"https://x/mcp?org=a&monkey=b&key=":          "https://x/mcp?org=a&monkey=b&key=",
		"https://x/mcp?TYPEFULLY_API_KEY=s&org=a#f":  "https://x/mcp?TYPEFULLY_API_KEY=__REDACTED__&org=a#f",
		"https://x/mcp?tavilyApiKey=s&key=t&token=u": "https://x/mcp?tavilyApiKey=__REDACTED__&key=__REDACTED__&token=__REDACTED__",
		"https://x/mcp?api%5Fkey=s":                  "https://x/mcp?api%5Fkey=__REDACTED__",
		"https://x/mcp#frag?token=s":                 "https://x/mcp#frag?token=s",
	} {
		got := redactURL(in)
		if got != want {
			t.Errorf("redactURL(%q) = %q, want %q", in, got, want)
		}
		if back := restoreURL(got, in, func(n string) { t.Errorf("missing %s", n) }); back != in {
			t.Errorf("restoreURL(%q) = %q", got, back)
		}
	}
	if got := restoreURL("https://x/?token=__REDACTED__#f", "", func(string) {}); got != "https://x/#f" {
		t.Errorf("dropped = %q", got)
	}
	if got := RedactURLSecretsInText(`Post "https://x/mcp?a=1&api_key=s3cret": EOF`); got != `Post "https://x/mcp?a=1&api_key=__REDACTED__": EOF` {
		t.Errorf("text = %q", got)
	}
}
