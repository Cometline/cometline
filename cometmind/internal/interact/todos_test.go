package interact

import (
	"encoding/json"
	"testing"
)

func TestNormalizeTodosRejectsTwoActive(t *testing.T) {
	_, _, err := NormalizeTodos(json.RawMessage(`{
		"todos":[
			{"id":"a","content":"one","status":"in_progress"},
			{"id":"b","content":"two","status":"in_progress"}
		]
	}`))
	if err == nil {
		t.Fatal("expected two in_progress items to fail")
	}
}

func TestMergeTodosUpdatesByID(t *testing.T) {
	current := []Todo{{ID: "a", Content: "one", Status: "in_progress"}}
	patch := []Todo{{ID: "a", Content: "one", Status: "completed"}, {ID: "b", Content: "two", Status: "pending"}}
	got, err := MergeTodos(current, patch, true)
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 2 || got[0].Status != "completed" || got[1].ID != "b" {
		t.Fatalf("merged = %+v", got)
	}
}

func TestNormalizeQuestionsDropsOther(t *testing.T) {
	got, err := NormalizeQuestions(json.RawMessage(`{
		"questions":[{
			"header":"Pick",
			"question":"Which one?",
			"options":[{"label":"One"},{"label":"Two"},{"label":"Other"}]
		}]
	}`))
	if err != nil {
		t.Fatal(err)
	}
	if len(got[0].Options) != 2 {
		t.Fatalf("options = %+v, want Other dropped", got[0].Options)
	}
}
