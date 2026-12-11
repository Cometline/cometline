package interact

import (
	"context"
	"encoding/json"

	"github.com/Cometline/cometline/cometmind/internal/interact"
	"github.com/Cometline/cometline/cometmind/internal/tools/toolkit"
)

// UpdateTodos replaces or merges the visible turn checklist.
type UpdateTodos struct {
	Store *interact.TodoStore
}

func (UpdateTodos) Spec() toolkit.ToolSpec {
	return toolkit.ToolSpec{
		Name:        "update_todos",
		Description: "Replace or merge the visible turn checklist. Keep one item in_progress. Use merge=true to update existing ids.",
		Parameters: json.RawMessage(`{
			"type":"object",
			"properties":{
				"merge":{"type":"boolean","description":"When true, update matching ids and append new ones. When false, replace the list."},
				"todos":{"type":"array","description":"Checklist items","items":{"type":"object","properties":{
					"id":{"type":"string"},
					"content":{"type":"string"},
					"status":{"type":"string","enum":["pending","in_progress","completed"]}
				},"required":["id","content","status"]}}
			},
			"required":["todos"]
		}`),
	}
}

func (t UpdateTodos) Execute(ctx context.Context, input json.RawMessage) (toolkit.Result, error) {
	todos, merge, err := interact.NormalizeTodos(input)
	if err != nil {
		return toolkit.Result{OK: false, Output: err.Error()}, nil
	}
	sessionID := toolkit.ToolSessionFrom(ctx)
	if sessionID == "" {
		return toolkit.Result{OK: false, Output: "missing session"}, nil
	}
	next, err := t.Store.Update(sessionID, todos, merge)
	if err != nil {
		return toolkit.Result{OK: false, Output: err.Error()}, nil
	}
	out, err := json.Marshal(map[string]any{"todos": next})
	if err != nil {
		return toolkit.Result{}, err
	}
	return toolkit.Result{OK: true, Output: string(out)}, nil
}

// AskUser blocks until the user answers in the UI.
type AskUser struct {
	Gate *interact.Gate
}

func (AskUser) Spec() toolkit.ToolSpec {
	return toolkit.ToolSpec{
		Name:        "ask_user",
		Description: "Ask the user to pick among options. The UI adds Other and pauses until they answer. Do not add an Other option yourself. Do not guess the answer.",
		Parameters: json.RawMessage(`{
			"type":"object",
			"properties":{
				"questions":{"type":"array","description":"One to four questions","items":{"type":"object","properties":{
					"header":{"type":"string","description":"Short label, 30 characters or fewer"},
					"question":{"type":"string"},
					"multiple":{"type":"boolean"},
					"options":{"type":"array","items":{"type":"object","properties":{
						"label":{"type":"string"},
						"description":{"type":"string"}
					},"required":["label"]}}
				},"required":["header","question","options"]}}
			},
			"required":["questions"]
		}`),
	}
}

func (t AskUser) Execute(ctx context.Context, input json.RawMessage) (toolkit.Result, error) {
	questions, err := interact.NormalizeQuestions(input)
	if err != nil {
		return toolkit.Result{OK: false, Output: err.Error()}, nil
	}
	sessionID := toolkit.ToolSessionFrom(ctx)
	callID := toolkit.ToolCallFrom(ctx)
	if sessionID == "" || callID == "" {
		return toolkit.Result{OK: false, Output: "missing session or tool call id"}, nil
	}
	answers, err := t.Gate.Ask(ctx, interact.Request{ID: callID, SessionID: sessionID, Questions: questions})
	if err != nil {
		return toolkit.Result{OK: false, Output: err.Error()}, nil
	}
	text := interact.FormatAnswers(questions, answers)
	out, err := json.Marshal(map[string]any{"answers": answers, "text": text})
	if err != nil {
		return toolkit.Result{}, err
	}
	return toolkit.Result{OK: true, Output: string(out)}, nil
}

// Register adds the workflow tools when their stores are configured.
func Register(add func(toolkit.Tool), store *interact.TodoStore, gate *interact.Gate) {
	if store != nil {
		add(UpdateTodos{Store: store})
	}
	if gate != nil {
		add(AskUser{Gate: gate})
	}
}
