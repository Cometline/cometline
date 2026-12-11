package interact

import (
	"encoding/json"
	"fmt"
	"strings"
)

// Todo is one visible step in the current turn.
type Todo struct {
	ID      string `json:"id"`
	Content string `json:"content"`
	Status  string `json:"status"`
}

var todoStatuses = map[string]bool{
	"pending":     true,
	"in_progress": true,
	"completed":   true,
}

// NormalizeTodos validates a todo list. At most one item may be in progress.
func NormalizeTodos(raw json.RawMessage) ([]Todo, bool, error) {
	var in struct {
		Merge bool   `json:"merge"`
		Todos []Todo `json:"todos"`
	}
	if err := json.Unmarshal(raw, &in); err != nil {
		return nil, false, err
	}
	if len(in.Todos) == 0 {
		return nil, in.Merge, fmt.Errorf("todos is required")
	}
	seen := map[string]bool{}
	active := 0
	out := make([]Todo, 0, len(in.Todos))
	for _, item := range in.Todos {
		item.ID = strings.TrimSpace(item.ID)
		item.Content = strings.TrimSpace(item.Content)
		item.Status = strings.TrimSpace(item.Status)
		if item.ID == "" || item.Content == "" {
			return nil, in.Merge, fmt.Errorf("each todo needs an id and content")
		}
		if seen[item.ID] {
			return nil, in.Merge, fmt.Errorf("duplicate todo id %q", item.ID)
		}
		seen[item.ID] = true
		if !todoStatuses[item.Status] {
			return nil, in.Merge, fmt.Errorf("todo %q has invalid status %q", item.ID, item.Status)
		}
		if item.Status == "in_progress" {
			active++
		}
		out = append(out, item)
	}
	if active > 1 {
		return nil, in.Merge, fmt.Errorf("only one todo may be in_progress")
	}
	return out, in.Merge, nil
}

// MergeTodos applies a patch. merge=false replaces the list.
func MergeTodos(current []Todo, patch []Todo, merge bool) ([]Todo, error) {
	if !merge {
		return patch, nil
	}
	index := map[string]int{}
	out := append([]Todo(nil), current...)
	for i, item := range out {
		index[item.ID] = i
	}
	for _, item := range patch {
		if i, ok := index[item.ID]; ok {
			out[i] = item
			continue
		}
		index[item.ID] = len(out)
		out = append(out, item)
	}
	active := 0
	for _, item := range out {
		if item.Status == "in_progress" {
			active++
		}
	}
	if active > 1 {
		return nil, fmt.Errorf("only one todo may be in_progress")
	}
	return out, nil
}
