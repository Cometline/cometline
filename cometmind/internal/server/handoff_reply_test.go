package server

import "testing"

func TestAssistantReplyStopsAtTheNextUserMessage(t *testing.T) {
	rows := []handoffTranscriptRow{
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
