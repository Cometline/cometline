package interact

import (
	"context"
	"encoding/json"
	"strings"
	"unicode/utf8"

	"github.com/Cometline/cometline/cometmind/internal/tools/toolkit"
)

// RenderArtifact leaves the preview in the tool call input for live and replay clients.
type RenderArtifact struct{}

func (RenderArtifact) Spec() toolkit.ToolSpec {
	return toolkit.ToolSpec{
		Name:        "render_artifact",
		Description: "Use for interactive inline visuals in chat. Supply a self-contained HTML fragment with inline CSS and JavaScript only. Do not use external resources or network requests.",
		Parameters: json.RawMessage(`{
			"type":"object",
			"properties":{
			 "title":{"type":"string","minLength":1,"maxLength":120,"description":"Short preview title"},
			 "html":{"type":"string","minLength":1,"description":"Self-contained HTML/CSS/JS fragment, at most 256 KiB in UTF-8"}
			},
			"required":["title","html"],
			"additionalProperties":false

		}`),
	}
}

func (RenderArtifact) Execute(_ context.Context, input json.RawMessage) (toolkit.Result, error) {
	var args map[string]string
	if !utf8.Valid(input) || json.Unmarshal(input, &args) != nil {
		return toolkit.Result{Output: "expected a UTF-8 JSON object with title and html strings"}, nil
	}
	title, html := args["title"], args["html"]
	switch {
	case strings.TrimSpace(title) == "":
		return toolkit.Result{Output: "title is required"}, nil
	case utf8.RuneCountInString(title) > 120:
		return toolkit.Result{Output: "title exceeds 120 characters"}, nil
	case strings.TrimSpace(html) == "":
		return toolkit.Result{Output: "html is required"}, nil
	case len(html) > 256<<10:
		return toolkit.Result{Output: "html exceeds 256 KiB in UTF-8"}, nil
	case len(args) != 2:
		return toolkit.Result{Output: "only title and html are allowed"}, nil
	}
	return toolkit.Result{OK: true, Output: "Preview ready"}, nil
}
