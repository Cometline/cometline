package spaces

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
	"unicode/utf8"

	"github.com/Cometline/cometline/cometmind/internal/db"
	"github.com/Cometline/cometline/cometmind/internal/session"
)

type fakeStore struct {
	sessions map[string]session.Session
	messages map[string][]db.Message
	order    []string
}

func (f fakeStore) GetSession(_ context.Context, id string) (session.Session, error) {
	sess, ok := f.sessions[id]
	if !ok {
		return session.Session{}, session.ErrSessionNotFound
	}
	return sess, nil
}

func (f fakeStore) ListSessionsInSpace(_ context.Context, _, personaID string) ([]session.Session, error) {
	out := make([]session.Session, 0)
	for _, id := range f.order {
		sess := f.sessions[id]
		if sess.Persona() == personaID {
			out = append(out, sess)
		}
	}
	return out, nil
}

func (f fakeStore) ListMessageRows(_ context.Context, sessionID string) ([]db.Message, error) {
	return f.messages[sessionID], nil
}

func chat(id, title, persona string) session.Session {
	return session.Session{ID: id, Title: title, PersonaID: persona, Origin: "user"}
}

func row(role, text string) db.Message {
	return db.Message{Role: role, Content: text}
}

func TestReadPageDefaultsToLatestWindow(t *testing.T) {
	store := fakeStore{
		sessions: map[string]session.Session{
			"from":   chat("from", "now", "minako"),
			"review": chat("review", "review", "minako"),
		},
		messages: map[string][]db.Message{
			"review": {
				row("user", "one"),
				row("assistant", "two"),
				row("user", "three"),
				row("assistant", "four"),
				row("user", "five"),
			},
		},
	}
	page, err := ReadPage(context.Background(), store, "from", "review", 0, 2)
	if err != nil {
		t.Fatal(err)
	}
	if page.Title != "review" || page.Total != 5 || page.Offset != 4 || page.Limit != 2 || !page.HasMore {
		t.Fatalf("page = %+v", page)
	}
	if len(page.Messages) != 2 || page.Messages[0].Text != "four" || page.Messages[1].Text != "five" {
		t.Fatalf("messages = %+v", page.Messages)
	}
}

func TestReadPageHonorsOffsetAndBudget(t *testing.T) {
	long := strings.Repeat("あ", 5000)
	store := fakeStore{
		sessions: map[string]session.Session{
			"from":   chat("from", "now", "minako"),
			"review": chat("review", "review", "minako"),
		},
		messages: map[string][]db.Message{
			"review": {row("user", "keep"), row("assistant", long), row("user", "later")},
		},
	}
	page, err := ReadPage(context.Background(), store, "from", "review", 2, 2)
	if err != nil {
		t.Fatal(err)
	}
	raw, _ := json.Marshal(page)
	if utf8.RuneCount(raw) > session.MaxToolResultPromptRunes {
		t.Fatalf("page runes = %d", utf8.RuneCount(raw))
	}
	if len(page.Messages) != 1 || !page.Messages[0].Truncated || !page.HasMore {
		t.Fatalf("page = %+v", page)
	}
}

func TestGrepSessionReturnsOffsets(t *testing.T) {
	store := fakeStore{
		sessions: map[string]session.Session{
			"from":   chat("from", "now", "minako"),
			"review": chat("review", "review", "minako"),
		},
		messages: map[string][]db.Message{
			"review": {row("user", "hello"), row("assistant", "ship the spec today"), row("user", "later")},
		},
	}
	hits, err := GrepSession(context.Background(), store, "from", "review", "ship the spec", true)
	if err != nil {
		t.Fatal(err)
	}
	if len(hits) != 1 || hits[0].Title != "review" || hits[0].Offset != 2 || hits[0].Role != "assistant" {
		t.Fatalf("hits = %+v", hits)
	}
	if !strings.Contains(hits[0].Excerpt, "ship the spec") {
		t.Fatalf("excerpt = %q", hits[0].Excerpt)
	}
}

func TestSearchSpaceToolIncludesTitle(t *testing.T) {
	store := fakeStore{
		sessions: map[string]session.Session{
			"from":   chat("from", "now", "minako"),
			"review": chat("review", "review", "minako"),
		},
		order: []string{"from", "review"},
		messages: map[string][]db.Message{
			"review": {row("user", "ship the spec")},
		},
	}
	tool := SearchSpace{Sessions: store, SessionID: "from"}
	res, err := tool.Execute(context.Background(), []byte(`{"query":"ship the spec"}`))
	if err != nil || !res.OK {
		t.Fatalf("result = %+v err=%v", res, err)
	}
	if want := `{"hits":[{"session_id":"review","title":"review","excerpt":"ship the spec"}]}`; res.Output != want {
		t.Fatalf("output = %s", res.Output)
	}
}

func TestReadSpaceSessionToolReturnsPage(t *testing.T) {
	store := fakeStore{
		sessions: map[string]session.Session{
			"from":   chat("from", "now", "minako"),
			"review": chat("review", "review", "minako"),
		},
		messages: map[string][]db.Message{
			"review": {row("user", "one"), row("assistant", "two")},
		},
	}
	tool := ReadSpaceSession{Sessions: store, SessionID: "from"}
	res, err := tool.Execute(context.Background(), []byte(`{"session_id":"review","offset":1,"limit":1}`))
	if err != nil || !res.OK {
		t.Fatalf("result = %+v err=%v", res, err)
	}
	if !strings.Contains(res.Output, `"title":"review"`) || !strings.Contains(res.Output, `"offset":1`) {
		t.Fatalf("output = %s", res.Output)
	}
}

func TestSearchSpaceToolGrepsOneChat(t *testing.T) {
	store := fakeStore{
		sessions: map[string]session.Session{
			"from":   chat("from", "now", "minako"),
			"review": chat("review", "review", "minako"),
		},
		messages: map[string][]db.Message{
			"review": {row("assistant", "ship the spec")},
		},
	}
	tool := SearchSpace{Sessions: store, SessionID: "from"}
	res, err := tool.Execute(context.Background(), []byte(`{"session_id":"review","pattern":"ship the spec","literal_text":true}`))
	if err != nil || !res.OK {
		t.Fatalf("result = %+v err=%v", res, err)
	}
	if !strings.Contains(res.Output, `"offset":1`) || !strings.Contains(res.Output, `"title":"review"`) {
		t.Fatalf("output = %s", res.Output)
	}
}
