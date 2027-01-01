package tools

import (
	"context"
	"testing"

	"github.com/Cometline/cometline/cometmind/internal/db"
	"github.com/Cometline/cometline/cometmind/internal/session"
)

type orbSoulSessionStore struct {
	sessions map[string]session.Session
}

func (s orbSoulSessionStore) GetSession(_ context.Context, id string) (session.Session, error) {
	return s.sessions[id], nil
}

func (s orbSoulSessionStore) ListSessionsInSpace(_ context.Context, _, _ string) ([]session.Session, error) {
	return nil, nil
}

func (s orbSoulSessionStore) ListMessageRows(_ context.Context, _ string) ([]db.Message, error) {
	return nil, nil
}

func TestRegistryOrbSoulToolsRequireMainChatOrb(t *testing.T) {
	dir := t.TempDir()
	store := orbSoulSessionStore{sessions: map[string]session.Session{
		"main":  {ID: "main", PersonaID: "orb"},
		"child": {ID: "child", PersonaID: "orb", ParentSessionID: "main"},
		"auto":  {ID: "auto", PersonaID: "orb", Origin: "autonomy"},
		"inbox": {ID: "inbox", PersonaID: "orb", Origin: "inbox"},
		"other": {ID: "other", PersonaID: "minako"},
	}}
	mainReg := newRegistryWithSurface(dir, ParentSurface(false), RegistryOptions{
		SpaceSessions: store,
		SessionID:     "main",
	})
	for _, name := range []string{"save_persona", "propose_soul_update"} {
		if !mainReg.Has(name) {
			t.Fatalf("main orb registry missing %q", name)
		}
	}
	childReg := newRegistryWithSurface(dir, ParentSurface(false), RegistryOptions{
		SpaceSessions: store,
		SessionID:     "child",
	})
	for _, name := range []string{"save_persona", "propose_soul_update"} {
		if childReg.Has(name) {
			t.Fatalf("subagent registry must not include %q", name)
		}
	}
	autoReg := newRegistryWithSurface(dir, ParentSurface(false), RegistryOptions{
		SpaceSessions: store,
		SessionID:     "auto",
	})
	for _, name := range []string{"save_persona", "propose_soul_update"} {
		if autoReg.Has(name) {
			t.Fatalf("autonomy registry must not include %q", name)
		}
	}
	inboxReg := newRegistryWithSurface(dir, ParentSurface(false), RegistryOptions{
		SpaceSessions: store,
		SessionID:     "inbox",
	})
	for _, name := range []string{"save_persona", "propose_soul_update"} {
		if inboxReg.Has(name) {
			t.Fatalf("inbox registry must not include %q", name)
		}
	}
	otherReg := newRegistryWithSurface(dir, ParentSurface(false), RegistryOptions{
		SpaceSessions: store,
		SessionID:     "other",
	})
	if !otherReg.Has("propose_soul_update") {
		t.Fatal("installed persona main chat must be able to propose its own SOUL")
	}
	if otherReg.Has("save_persona") {
		t.Fatal("non-orb persona must not edit another persona")
	}
	sub := NewSubagentRegistry(dir, nil, nil, SubagentModeResearch)
	if sub.Has("propose_soul_update") || sub.Has("save_persona") {
		t.Fatal("research subagent must not include orb soul tools")
	}
	inbox := NewInboxProcessRegistry(dir, RegistryOptions{
		SpaceSessions: store,
		SessionID:     "main",
	})
	if inbox.Has("propose_soul_update") || inbox.Has("save_persona") {
		t.Fatal("inbox process registry must not include orb soul tools")
	}
}
