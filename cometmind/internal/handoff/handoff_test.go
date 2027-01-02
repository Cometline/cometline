package handoff

import (
	"context"
	"errors"
	"reflect"
	"slices"
	"sync"
	"testing"

	"github.com/Cometline/cometline/cometmind/internal/media"
	"github.com/Cometline/cometline/cometmind/internal/session"
	"github.com/Cometline/cometline/cometmind/internal/turn"
)

func (f *fixture) upload(owner session.Session) string {
	f.t.Helper()
	png := []byte{0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d}
	ref, err := media.RegisterBytes(owner.ID, "image/png", "upload", png)
	if err != nil {
		f.t.Fatal(err)
	}
	if _, err := f.sessions.AppendUserUpload(f.t.Context(), owner.ID, session.ContentBlock{
		Type: "image", ID: ref.ID, MediaType: ref.MediaType, Alt: ref.Alt,
	}); err != nil {
		f.t.Fatal(err)
	}
	return ref.ID
}

func TestAskRejectsBadRequests(t *testing.T) {
	f := newFixture(t)
	orb := f.chat("orb")
	foreign := f.upload(orb)
	job, err := f.sessions.NewSessionInSpace(t.Context(), f.workspace, "model", "provider", "autonomy", "souma")
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		name string
		from string
		req  Request
		want string
	}{
		{"no persona", "missing", Request{ToPersonaID: " ", Text: "hi"}, "to_persona_id is required"},
		{"no text", "", Request{ToPersonaID: "souma", Text: " "}, "text is required"},
		{"blank file", "", Request{ToPersonaID: "souma", Text: "hi", FileIDs: []string{" "}}, "file id is required"},
		{"same space", "", Request{ToPersonaID: "minako", Text: "hi"}, "handoff requires another space"},
		{"unknown persona", "", Request{ToPersonaID: "nobody", Text: "hi"}, "persona is not installed"},
		{"unknown file", "", Request{ToPersonaID: "souma", Text: "hi", FileIDs: []string{"nope"}}, "file is not owned by the calling session"},
		{"foreign file", "", Request{ToPersonaID: "souma", Text: "hi", FileIDs: []string{foreign}}, "file is not owned by the calling session"},
		{"target in another space", "", Request{ToPersonaID: "souma", Text: "hi", TargetSessionID: orb.ID}, "session does not belong to this space"},
		{"target is not a chat", "", Request{ToPersonaID: "souma", Text: "hi", TargetSessionID: job.ID}, "session does not belong to this space"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			from := tc.from
			if from == "" {
				from = f.minako.ID
			}
			_, err := f.svc.Ask(t.Context(), from, tc.req)
			if !IsInvalid(err) || err.Error() != tc.want {
				t.Fatalf("Ask() error = %v, want invalid %q", err, tc.want)
			}
		})
	}
	for _, tc := range []struct{ from, target string }{{"missing", ""}, {f.minako.ID, "missing"}} {
		_, err := f.svc.Ask(t.Context(), tc.from, Request{ToPersonaID: "souma", Text: "hi", TargetSessionID: tc.target})
		if !errors.Is(err, session.ErrSessionNotFound) || IsInvalid(err) {
			t.Fatalf("Ask(%+v) error = %v, want session not found", tc, err)
		}
	}
	chats, err := f.sessions.ListSessionsInSpace(t.Context(), "", "souma")
	if err != nil || len(chats) != 0 {
		t.Fatalf("rejected requests opened chats: %+v, %v", chats, err)
	}
}

func TestAskOpensAChatAndDeliversTheResultLater(t *testing.T) {
	f := newFixture(t)
	release := make(chan struct{})
	f.play(func(r run) (string, error) {
		if r.persona == "souma" {
			<-release
		}
		return "4", nil
	})
	ctx, cancel := context.WithCancel(t.Context())
	card, err := f.svc.Ask(ctx, f.minako.ID, Request{ToPersonaID: " souma ", Text: " what is 2+2 "})
	if err != nil {
		t.Fatal(err)
	}
	// The asking turn ends normally; delivery outlives it.
	cancel()
	target := f.session(card.SessionID)
	if target.WorkspaceID != f.workspace || target.PersonaID != "souma" || target.ModelID != "model" ||
		target.ProviderID != "provider" || target.Origin != "user" || target.Purpose != "handoff" || target.Title != "what is 2+2" {
		t.Fatalf("target = %+v", target)
	}
	f.wantMarker(f.minako.ID, "cometmind:handoff-chat:v1\npersona: souma\nsession: "+target.ID)

	close(release)
	got := f.nextFollowUp()
	if got.id != f.minako.ID {
		t.Fatalf("follow-up ran in %s", got.id)
	}
	wantNudge(t, got.nudge, target.ID, "completed", "reply: 4")
	f.settle()
	f.wantMarker(f.minako.ID, replyMarker(card, "souma", "completed"))
	if users := f.rows(f.minako.ID, "user"); len(users) != 0 {
		t.Fatalf("caller transcript gained user messages: %q", users)
	}
	if users := f.rows(target.ID, "user"); !reflect.DeepEqual(users, []string{"Minako: what is 2+2"}) {
		t.Fatalf("target messages = %q", users)
	}
}

func TestAskLendsOwnedFiles(t *testing.T) {
	f := newFixture(t)
	file := f.upload(f.minako)
	souma := f.chat("souma")
	f.hold(souma)
	ids := []string{" " + file + " "}
	f.ask(f.minako, Request{ToPersonaID: "souma", TargetSessionID: souma.ID, Text: "look", FileIDs: ids})
	if ids[0] != " "+file+" " {
		t.Fatal("Ask() modified the caller's file list")
	}
	if owner := f.sessions.MediaReadOwner(souma.ID, file); owner != f.minako.ID {
		t.Fatalf("grant owner = %q", owner)
	}
	got := f.take(souma.ID).Event
	if got.Text != "Minako asks: look\n\nAttached file IDs: "+file || got.DisplayText != "Minako: look" {
		t.Fatalf("question = %+v", got)
	}
}

func TestTargetChoice(t *testing.T) {
	f := newFixture(t)
	ask := func(req Request) string {
		t.Helper()
		req.ToPersonaID, req.Text = "souma", "again"
		card := f.ask(f.minako, req)
		f.settle()
		return card.SessionID
	}
	first := ask(Request{})
	if got := ask(Request{}); got != first {
		t.Fatalf("second handoff went to %s, want %s", got, first)
	}
	if _, err := f.sessions.AppendUserMessage(t.Context(), f.minako.ID, "follow up"); err != nil {
		t.Fatal(err)
	}
	if got := ask(Request{TargetSessionID: first}); got != first {
		t.Fatalf("named target went to %s", got)
	}
	fresh := ask(Request{NewSession: true, TargetSessionID: first})
	if fresh == first {
		t.Fatal("new_session reused the chat")
	}
	if got := ask(Request{}); got != fresh {
		t.Fatalf("after new_session went to %s, want %s", got, fresh)
	}

	f.svc = f.newService() // a restart forgets the in-memory choice
	if got := ask(Request{}); got != fresh {
		t.Fatalf("after restart went to %s, want %s", got, fresh)
	}
	if got := ask(Request{TargetSessionID: first}); got != first {
		t.Fatalf("named target went to %s", got)
	}
	if err := f.sessions.ClearSessionTranscript(t.Context(), f.minako.ID); err != nil {
		t.Fatal(err)
	}
	if got := ask(Request{}); got != first {
		t.Fatalf("after clearing went to %s, want %s", got, first)
	}
	if err := f.sessions.DeleteSession(t.Context(), first); err != nil {
		t.Fatal(err)
	}
	if got := ask(Request{}); got == first || got == fresh {
		t.Fatalf("deleted chat was not replaced by a new one: %s", got)
	}
}

func TestAskBackReachesTheOriginalChat(t *testing.T) {
	f := newFixture(t)
	f.chat("minako") // an unrelated chat in the same space
	back := make(chan Card, 1)
	f.play(func(r run) (string, error) {
		switch {
		case r.question == "Souma: why":
			return "because", nil
		case r.persona == "souma" && r.nudge == "":
			card, err := f.svc.Ask(r.ctx, r.id, Request{ToPersonaID: "minako", Text: "why"})
			if err != nil {
				return "", err
			}
			back <- card
			return "asked", nil
		}
		return "ok", nil
	})
	card := f.askSouma("what is 2+2")
	if got := recv(t, back); got.SessionID != f.minako.ID {
		t.Fatalf("ask back went to %s, want %s", got.SessionID, f.minako.ID)
	}
	f.settle()
	if answers := f.rows(f.minako.ID, "assistant"); len(answers) != 2 || !slices.Contains(answers, "because") {
		t.Fatalf("caller answers = %q, want the answer and one follow-up", answers)
	}
	f.wantMarker(card.SessionID, "cometmind:handoff-chat:v1\npersona: minako\nsession: "+f.minako.ID)
}

func TestAskBackPrefersARunningChat(t *testing.T) {
	f := newFixture(t)
	older, newer, souma := f.minako, f.chat("minako"), f.chat("souma")
	d := &dialogue{}
	d.join(older.ID)
	d.join(newer.ID)
	if got := f.svc.inDialogue(t.Context(), "minako", d); got.ID != newer.ID {
		t.Fatalf("idle choice = %s, want the newest", got.ID)
	}
	f.hold(older)
	card, err := f.svc.Ask(d.carry(t.Context()), souma.ID, Request{ToPersonaID: "minako", Text: "hi"})
	if err != nil || card.SessionID != older.ID {
		t.Fatalf("Ask() = %+v, %v; want the running chat", card, err)
	}
}

func TestHopLimitSpansTheDialogue(t *testing.T) {
	f := newFixture(t)
	var mu sync.Mutex
	accepted := 1
	limited := make(chan error, 16)
	f.play(func(r run) (string, error) {
		to := "souma"
		if r.persona == "souma" {
			to = "minako"
		}
		_, err := f.svc.Ask(r.ctx, r.id, Request{ToPersonaID: to, Text: "again"})
		if err != nil {
			limited <- err
			return "stop", nil
		}
		mu.Lock()
		accepted++
		mu.Unlock()
		return "loop", nil
	})
	f.askSouma("start")
	if err := recv(t, limited); !errors.Is(err, ErrLimit) || err.Error() != "handoff limit reached" {
		t.Fatalf("error = %v", err)
	}
	f.settle()
	mu.Lock()
	defer mu.Unlock()
	if accepted != 6 {
		t.Fatalf("accepted %d handoffs, want 6", accepted)
	}
	// A new request outside the dialogue starts over.
	f.play(func(run) (string, error) { return "ok", nil })
	f.askSouma("fresh")
	f.settle()
}

func TestHopLimitCarriesIntoTheFollowUp(t *testing.T) {
	f := newFixture(t)
	errs := make(chan error, 1)
	f.play(func(r run) (string, error) {
		if r.nudge == "" {
			return "4", nil
		}
		var err error
		for range 6 {
			if _, err = f.svc.Ask(r.ctx, r.id, Request{ToPersonaID: "souma", Text: "more"}); err != nil {
				break
			}
		}
		f.svc.Cancel(r.id)
		select {
		case errs <- err:
		default:
		}
		return "ok", nil
	})
	f.askSouma("start")
	if err := recv(t, errs); !errors.Is(err, ErrLimit) {
		t.Fatalf("error = %v, want the hop limit", err)
	}
	f.settle()
}

func TestFailedAdmissionLeavesNothingPending(t *testing.T) {
	f := newFixture(t)
	souma := f.chat("souma")
	if _, err := f.db.Exec(`CREATE TRIGGER no_insert BEFORE INSERT ON messages WHEN NEW.role = 'user' BEGIN SELECT RAISE(ABORT, 'disk full'); END`); err != nil {
		t.Fatal(err)
	}
	_, err := f.svc.Ask(t.Context(), f.minako.ID, Request{ToPersonaID: "souma", TargetSessionID: souma.ID, Text: "hi"})
	if turn.StageOf(err) != turn.StageAppend || IsInvalid(err) {
		t.Fatalf("Ask() error = %v", err)
	}
	if len(f.svc.pending) != 0 || f.turns.Running(souma.ID) {
		t.Fatal("failed admission left state behind")
	}
}
