package turnreview

import (
	"encoding/json"
	"strings"

	"github.com/Cometline/cometline/cometmind/internal/event"
	"github.com/Cometline/cometline/cometmind/internal/hiddenchild"
	"github.com/Cometline/cometline/cometmind/internal/skills"
)

func skillWrites(calls []hiddenchild.Call) []event.SkillReviewChange {
	var out []event.SkillReviewChange
	for _, call := range calls {
		if call.Tool != "write_skill" || !call.Succeeded {
			continue
		}
		var args struct {
			Name      string `json:"name"`
			Content   string `json:"content"`
			Overwrite bool   `json:"overwrite"`
		}
		if err := json.Unmarshal([]byte(call.Arguments), &args); err != nil || strings.TrimSpace(args.Name) == "" {
			continue
		}
		action := "created"
		if args.Overwrite {
			action = "updated"
		}
		out = append(out, event.SkillReviewChange{
			Name:        strings.TrimSpace(args.Name),
			Action:      action,
			Description: skills.SkillMarkdownDescription(args.Content),
		})
	}
	return out
}

func wikiPaths(calls []hiddenchild.Call) []string {
	var out []string
	used := map[string]bool{}
	for _, call := range calls {
		if (call.Tool != "edit_file" && call.Tool != "write_file") || !call.Succeeded {
			continue
		}
		var args struct {
			Path string `json:"path"`
		}
		if err := json.Unmarshal([]byte(call.Arguments), &args); err != nil {
			continue
		}
		path := wikiDisplayPath(args.Path)
		if path == "" || used[path] {
			continue
		}
		used[path] = true
		out = append(out, path)
	}
	return out
}

func wikiDisplayPath(path string) string {
	path = strings.TrimSpace(path)
	if path == "" {
		return ""
	}
	slash := strings.ReplaceAll(path, "\\", "/")
	if strings.HasPrefix(slash, "@runtime/wiki/") || slash == "@runtime/wiki" {
		return slash
	}
	slash = strings.TrimPrefix(slash, "/")
	return "@runtime/wiki/" + slash
}
