package tools

import (
	"encoding/json"
	"slices"
	"strings"
	"testing"
)

func TestRenderArtifactRegistrationAndSchema(t *testing.T) {
	root := t.TempDir()
	reg := NewRegistry(root)
	if !reg.Has("render_artifact") {
		t.Fatal("missing parent tool")
	}
	if NewInboxProcessRegistry(root, RegistryOptions{}).Has("render_artifact") ||
		NewSubagentRegistry(root, nil, nil, SubagentModeResearch).Has("render_artifact") {
		t.Fatal("unexpected preview tool outside parent chat")
	}
	for _, spec := range reg.CometSDK() {
		if spec.Name != "render_artifact" {
			continue
		}
		var schema struct {
			Type       string
			Required   []string
			Properties map[string]struct {
				Type      string
				MaxLength int
			}
			AdditionalProperties *bool
		}
		if err := json.Unmarshal(spec.Parameters, &schema); err != nil {
			t.Fatal(err)
		}
		if schema.Type != "object" || !slices.Equal(schema.Required, []string{"title", "html"}) ||
			len(schema.Properties) != 2 || schema.Properties["title"].Type != "string" ||
			schema.Properties["title"].MaxLength != 120 || schema.Properties["html"].Type != "string" ||
			schema.AdditionalProperties == nil || *schema.AdditionalProperties {
			t.Fatalf("unexpected schema: %s", spec.Parameters)
		}
		return
	}
	t.Fatal("missing render_artifact in SDK specs")
}

func TestRenderArtifactValidation(t *testing.T) {
	reg := NewRegistry(t.TempDir())
	title := strings.Repeat("界", 120)
	html := strings.Repeat("🌕", (256<<10)/4)
	input := func(title, html string) string {
		b, err := json.Marshal(map[string]string{"title": title, "html": html})
		if err != nil {
			t.Fatal(err)
		}
		return string(b)
	}
	for _, tc := range []struct {
		name, raw string
		ok        bool
	}{
		{"fragment", input("Demo", `<style>button{color:red}</style><button>Click</button><script>let x=1</script>`), true},
		{"limits", input(title, html), true},
		{"title too long", input(title+"a", html), false},
		{"html too large", input(title, html+"a"), false},
		{"missing title", `{"html":"x"}`, false},
		{"missing html", `{"title":"x"}`, false},
		{"blank title", input(" \t", "x"), false},
		{"blank html", input("x", "\n"), false},
		{"wrong type", `{"title":"x","html":42}`, false},
		{"extra", `{"title":"x","html":"y","url":"z"}`, false},
		{"malformed", `{`, false},
		{"invalid UTF8", `{"title":"x","html":"` + "\xff" + `"}`, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			got, err := reg.Execute(t.Context(), "render_artifact", json.RawMessage(tc.raw))
			if err != nil || got.OK != tc.ok || got.Output == "" || (got.Output == "Preview ready") != tc.ok {
				t.Fatalf("OK=%t output=%.80q err=%v", got.OK, got.Output, err)
			}
		})
	}
}
