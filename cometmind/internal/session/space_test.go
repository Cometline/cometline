package session

import (
	"context"
	"errors"
	"strings"
	"testing"
)

func TestSessionPersonaAndChat(t *testing.T) {
	t.Parallel()
	if got := (Session{}).Persona(); got != "minako" {
		t.Fatalf("unstamped Persona() = %q", got)
	}
	if got := (Session{PersonaID: "souma"}).Persona(); got != "souma" {
		t.Fatalf("Persona() = %q", got)
	}
	for _, tc := range []struct {
		sess Session
		want bool
	}{
		{Session{Origin: "user"}, true},
		{Session{}, true},
		{Session{Origin: "user", ParentSessionID: "p"}, false},
		{Session{Origin: "autonomy"}, false},
		{Session{Origin: "inbox"}, false},
	} {
		if got := tc.sess.IsChat(); got != tc.want {
			t.Errorf("IsChat(%+v) = %v, want %v", tc.sess, got, tc.want)
		}
	}
}

func TestSearchSpace(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	svc := openTestService(t)
	ws, err := svc.EnsureWorkspace(ctx, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	open := func(origin, persona, title, text string) Session {
		t.Helper()
		sess, err := svc.NewSessionInSpace(ctx, ws.ID, "m", "p", origin, persona)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := svc.UpdateSessionTitle(ctx, sess.ID, title); err != nil {
			t.Fatal(err)
		}
		if _, err := svc.AppendUserMessage(ctx, sess.ID, text); err != nil {
			t.Fatal(err)
		}
		return sess
	}
	from := open("user", "minako", "now", "ship the spec")
	review := open("user", "minako", "review", strings.Repeat("x", 150)+" Ship the spec")
	titled := open("user", "minako", "Ship notes", "unrelated")
	open("user", "souma", "foreign", "ship the spec")
	open("autonomy", "minako", "job", "ship the spec")

	hits, err := SearchSpace(ctx, svc, from.ID, "", "ship")
	if err != nil {
		t.Fatal(err)
	}
	got := map[string]SpaceHit{}
	for _, hit := range hits {
		got[hit.SessionID] = hit
	}
	if len(hits) != 2 || got[review.ID].Title != "review" || got[titled.ID].Excerpt != "Ship notes" {
		t.Fatalf("hits = %+v", hits)
	}
	if want := strings.Repeat("x", 99) + " Ship the spec"; got[review.ID].Excerpt != want {
		t.Fatalf("excerpt = %q", got[review.ID].Excerpt)
	}
	if hits, err := SearchSpace(ctx, svc, "", "souma", "nothing"); err != nil || hits == nil || len(hits) != 0 {
		t.Fatalf("empty search = %#v, %v", hits, err)
	}
	if _, err := SearchSpace(ctx, svc, from.ID, "souma", "ship"); !errors.Is(err, ErrSpaceMismatch) {
		t.Fatalf("mismatch error = %v", err)
	}
	if _, err := SearchSpace(ctx, svc, "missing", "", "ship"); !errors.Is(err, ErrSessionNotFound) {
		t.Fatalf("missing caller error = %v", err)
	}
}

func TestReplyToStopsAtTheNextUserMessage(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	svc := openTestService(t)
	ws, err := svc.EnsureWorkspace(ctx, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	sess, err := svc.NewSession(ctx, ws.ID, "m", "p")
	if err != nil {
		t.Fatal(err)
	}
	ask := func(text string) string {
		msg, err := svc.AppendUserMessage(ctx, sess.ID, text)
		if err != nil {
			t.Fatal(err)
		}
		return msg.ID
	}
	answer := func(text string) {
		if _, _, err := svc.AppendAssistantStep(ctx, sess.ID, text, nil, nil, nil); err != nil {
			t.Fatal(err)
		}
	}
	first := ask("question")
	answer("working")
	answer(" first answer ")
	answer("  ")
	if _, err := svc.AppendSystemMessage(ctx, sess.ID, "marker"); err != nil {
		t.Fatal(err)
	}
	unanswered := ask("later")
	last := ask("last")
	answer("not this one")

	for _, tc := range []struct {
		id   string
		want Reply
	}{
		{first, Reply{Text: "first answer", Followed: true}},
		{unanswered, Reply{Followed: true}},
		{last, Reply{Text: "not this one"}},
		{"missing", Reply{}},
	} {
		got, err := svc.ReplyTo(ctx, sess.ID, tc.id)
		if err != nil || got != tc.want {
			t.Errorf("ReplyTo(%s) = %+v, %v; want %+v", tc.id, got, err, tc.want)
		}
	}
}
