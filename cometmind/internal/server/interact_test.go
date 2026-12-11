package server

import (
	"bytes"
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/Cometline/cometline/cometmind/internal/interact"
	"github.com/Cometline/cometline/cometmind/internal/session"
)

func TestAnswerQuestionKeepsSelectedLabelsThroughStagedBody(t *testing.T) {
	gate := interact.NewGate()
	engine, _, cleanup := newTestEngineWithQuestions(t, func(session.Session, string, session.AgentMode) (Runner, error) {
		return nil, nil
	}, gate)
	defer cleanup()

	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, "/api/v1/sessions", bytes.NewBufferString(`{"workspace_path":`+mustJSON(t.TempDir())+`}`))
	req.Header.Set("Content-Type", "application/json")
	engine.ServeHTTP(rec, req)
	if rec.Code != http.StatusCreated {
		t.Fatalf("create status=%d body=%s", rec.Code, rec.Body.String())
	}
	var created struct {
		ID string `json:"id"`
	}
	decodeJSON(t, rec.Body.Bytes(), &created)

	askCtx, cancel := context.WithCancel(context.Background())
	defer cancel()
	got := make(chan []interact.Answer, 1)
	go func() {
		answers, err := gate.Ask(askCtx, interact.Request{
			ID:        "q-1",
			SessionID: created.ID,
			Questions: []interact.Question{{
				Header:   "Style",
				Question: "How?",
				Options:  []interact.Option{{Label: "deslop"}, {Label: "tdd"}},
				Multiple: true,
			}},
		})
		if err != nil {
			return
		}
		got <- answers
	}()
	waitForPending(t, gate, created.ID)

	body := `{"answers":[{"selected":["deslop","tdd"]},{"selected":[],"other":"show the work"}]}`
	answer := httptest.NewRequest(http.MethodPost, "/api/v1/sessions/"+created.ID+"/questions/q-1/answer", bytes.NewBufferString(body))
	answer.Header.Set("Content-Type", "application/json")
	answerRec := httptest.NewRecorder()
	engine.ServeHTTP(answerRec, answer)
	if answerRec.Code != http.StatusOK {
		t.Fatalf("accept status=%d body=%s", answerRec.Code, answerRec.Body.String())
	}

	select {
	case answers := <-got:
		if len(answers) != 2 || answers[0].Selected[0] != "deslop" || answers[0].Selected[1] != "tdd" {
			t.Fatalf("selected labels = %#v", answers)
		}
		if answers[1].Other != "show the work" || answers[1].Selected == nil || len(answers[1].Selected) != 0 {
			t.Fatalf("other answer = %#v", answers[1])
		}
	case <-time.After(2 * time.Second):
		t.Fatal("answer was not delivered")
	}

	empty := httptest.NewRequest(http.MethodPost, "/api/v1/sessions/"+created.ID+"/questions/q-1/answer", bytes.NewBufferString(`{"answers":[]}`))
	empty.Header.Set("Content-Type", "application/json")
	emptyRec := httptest.NewRecorder()
	engine.ServeHTTP(emptyRec, empty)
	if emptyRec.Code != http.StatusBadRequest || !bytes.Contains(emptyRec.Body.Bytes(), []byte("answers are required")) {
		t.Fatalf("reject status=%d body=%s", emptyRec.Code, emptyRec.Body.String())
	}
}

func waitForPending(t *testing.T, gate *interact.Gate, sessionID string) {
	t.Helper()
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		if _, ok := gate.Pending(sessionID); ok {
			return
		}
		time.Sleep(5 * time.Millisecond)
	}
	t.Fatal("question never became pending")
}
