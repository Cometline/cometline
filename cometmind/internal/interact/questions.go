package interact

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"sync"
	"time"
)

const waitTimeout = 30 * time.Minute

// Option is one numbered choice. The UI adds Other itself.
type Option struct {
	Label       string `json:"label"`
	Description string `json:"description,omitempty"`
}

// Question is one prompt inside an ask_user call.
type Question struct {
	Header   string   `json:"header"`
	Question string   `json:"question"`
	Options  []Option `json:"options"`
	Multiple bool     `json:"multiple,omitempty"`
}

// Answer is the user's pick for one question.
type Answer struct {
	Selected []string `json:"selected,omitempty"`
	Other    string   `json:"other,omitempty"`
}

// Request is a pending ask_user call.
type Request struct {
	ID        string     `json:"id"`
	SessionID string     `json:"session_id"`
	Questions []Question `json:"questions"`
}

// Gate holds pending questions for one process.
type Gate struct {
	mu      sync.Mutex
	pending map[string]*wait
}

type wait struct {
	req  Request
	done chan []Answer
}

// NewGate returns an empty question gate.
func NewGate() *Gate {
	return &Gate{pending: map[string]*wait{}}
}

// Ask registers a question and blocks until Answer or ctx ends.
func (g *Gate) Ask(ctx context.Context, req Request) ([]Answer, error) {
	if g == nil {
		return nil, fmt.Errorf("question gate is not configured")
	}
	req.ID = strings.TrimSpace(req.ID)
	req.SessionID = strings.TrimSpace(req.SessionID)
	if req.ID == "" || req.SessionID == "" || len(req.Questions) == 0 {
		return nil, fmt.Errorf("question id, session, and questions are required")
	}
	w := &wait{req: req, done: make(chan []Answer, 1)}
	g.mu.Lock()
	if _, exists := g.pending[req.ID]; exists {
		g.mu.Unlock()
		return nil, fmt.Errorf("question %s is already pending", req.ID)
	}
	g.pending[req.ID] = w
	g.mu.Unlock()
	defer g.drop(req.ID)

	timer := time.NewTimer(waitTimeout)
	defer timer.Stop()
	select {
	case answers := <-w.done:
		return answers, nil
	case <-ctx.Done():
		return nil, ctx.Err()
	case <-timer.C:
		return nil, fmt.Errorf("timed out waiting for an answer")
	}
}

// Answer completes a pending question. Unknown ids fail closed.
func (g *Gate) Answer(id string, answers []Answer) error {
	if g == nil {
		return fmt.Errorf("question gate is not configured")
	}
	g.mu.Lock()
	w, ok := g.pending[strings.TrimSpace(id)]
	g.mu.Unlock()
	if !ok {
		return fmt.Errorf("no pending question %s", id)
	}
	select {
	case w.done <- answers:
		return nil
	default:
		return fmt.Errorf("question %s was already answered", id)
	}
}

// Pending returns the open question for a session, if any.
func (g *Gate) Pending(sessionID string) (Request, bool) {
	if g == nil {
		return Request{}, false
	}
	g.mu.Lock()
	defer g.mu.Unlock()
	for _, w := range g.pending {
		if w.req.SessionID == sessionID {
			return w.req, true
		}
	}
	return Request{}, false
}

func (g *Gate) drop(id string) {
	g.mu.Lock()
	delete(g.pending, id)
	g.mu.Unlock()
}

// NormalizeQuestions checks the model payload and drops a model-supplied Other.
func NormalizeQuestions(raw json.RawMessage) ([]Question, error) {
	var in struct {
		Questions []Question `json:"questions"`
	}
	if err := json.Unmarshal(raw, &in); err != nil {
		return nil, err
	}
	if len(in.Questions) == 0 {
		return nil, fmt.Errorf("questions is required")
	}
	if len(in.Questions) > 4 {
		return nil, fmt.Errorf("ask at most 4 questions at once")
	}
	out := make([]Question, 0, len(in.Questions))
	for _, q := range in.Questions {
		q.Header = strings.TrimSpace(q.Header)
		q.Question = strings.TrimSpace(q.Question)
		if q.Header == "" || q.Question == "" {
			return nil, fmt.Errorf("each question needs a header and a question")
		}
		if len([]rune(q.Header)) > 30 {
			return nil, fmt.Errorf("header %q is longer than 30 characters", q.Header)
		}
		options := make([]Option, 0, len(q.Options))
		for _, opt := range q.Options {
			opt.Label = strings.TrimSpace(opt.Label)
			opt.Description = strings.TrimSpace(opt.Description)
			if opt.Label == "" || strings.EqualFold(opt.Label, "other") {
				continue
			}
			options = append(options, opt)
		}
		if len(options) < 2 {
			return nil, fmt.Errorf("question %q needs at least 2 options", q.Header)
		}
		q.Options = options
		out = append(out, q)
	}
	return out, nil
}

// FormatAnswers renders answers as text the model can read.
func FormatAnswers(questions []Question, answers []Answer) string {
	var b strings.Builder
	for i, q := range questions {
		if i > 0 {
			b.WriteByte('\n')
		}
		fmt.Fprintf(&b, "%s: ", q.Header)
		var ans Answer
		if i < len(answers) {
			ans = answers[i]
		}
		if text := strings.TrimSpace(ans.Other); text != "" {
			fmt.Fprintf(&b, "Other: %s", text)
			continue
		}
		if len(ans.Selected) == 0 {
			b.WriteString("(no answer)")
			continue
		}
		b.WriteString(strings.Join(ans.Selected, ", "))
	}
	return b.String()
}
