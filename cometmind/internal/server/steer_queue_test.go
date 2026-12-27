package server

import (
	"testing"

	"github.com/Cometline/cometline/cometmind/internal/db"
)

func TestSteerQueuePopsOneAndDropsDuplicate(t *testing.T) {
	app := &App{}
	first, ok := app.enqueueUserSteer("sess", steerItem{Text: "one", DisplayText: "one"})
	if !ok || first == "" {
		t.Fatalf("first enqueue = %q, %v", first, ok)
	}
	second, ok := app.enqueueUserSteer("sess", steerItem{Text: "two", DisplayText: "two"})
	if !ok || second == "" {
		t.Fatalf("second enqueue = %q, %v", second, ok)
	}
	if _, ok := app.enqueueUserSteer("sess", steerItem{Text: "two", DisplayText: "two"}); ok {
		t.Fatal("duplicate payload was queued")
	}
	app.enqueueHandoffSteer("sess", handoffResult{SessionID: "other", Status: "completed", Reply: "hidden"})

	popped, ok := app.popSteer("sess")
	if !ok || popped.ID != first || popped.Source != steerSourceUser {
		t.Fatalf("first pop = %#v, %v", popped, ok)
	}
	if !app.hasSteer("sess") {
		t.Fatal("later items were popped with the first")
	}
	next, ok := app.popSteer("sess")
	if !ok || next.ID != second {
		t.Fatalf("second pop = %#v, %v", next, ok)
	}
	handoff, ok := app.popSteer("sess")
	if !ok || handoff.Source != steerSourceHandoff || handoff.Handoff.Reply != "hidden" {
		t.Fatalf("handoff pop = %#v, %v", handoff, ok)
	}
	if app.hasSteer("sess") {
		t.Fatal("queue still has items")
	}
}

func TestAssistantReplyStopsAtTheNextUserMessage(t *testing.T) {
	rows := []db.Message{
		{ID: "q1", Role: "user", Content: "question"},
		{ID: "a1", Role: "assistant", Content: "first answer"},
		{ID: "q2", Role: "user", Content: "later"},
		{ID: "a2", Role: "assistant", Content: "not this handoff"},
	}
	reply, ok := assistantReplyBetweenQuestion(rows, "q1")
	if !ok || reply != "first answer" {
		t.Fatalf("reply = %q, %v", reply, ok)
	}
	if _, ok := assistantReplyBetweenQuestion(rows, "missing"); ok {
		t.Fatal("missing question returned a reply")
	}
}

func TestRemoveSteerDropsUntakenUserItem(t *testing.T) {
	app := &App{}
	id, ok := app.enqueueUserSteer("sess", steerItem{Text: "later"})
	if !ok {
		t.Fatal("enqueue failed")
	}
	if !app.removeSteer("sess", id) {
		t.Fatal("remove failed")
	}
	if app.hasSteer("sess") {
		t.Fatal("removed item is still queued")
	}
	if app.removeSteer("sess", id) {
		t.Fatal("remove succeeded twice")
	}
}
