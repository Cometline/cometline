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

func TestRegistryProposeSoulUpdateAvailability(t *testing.T) {
	dir := t.TempDir()
	store := orbSoulSessionStore{sessions: map[string]session.Session{
		"main":  {ID: "main", PersonaID: "orb"},
		"child": {ID: "child", PersonaID: "orb", ParentSessionID: "main"},
		"auto":  {ID: "auto", PersonaID: "orb", Origin: "autonomy"},
	}}
	mainReg := newRegistryWithSurface(dir, ParentSurface(false), RegistryOptions{
		SpaceSessions: store,
		SessionID:     "main",
	})
	if !mainReg.Has("propose_soul_update") {
		t.Fatal("main orb registry missing propose_soul_update")
	}
	childReg := newRegistryWithSurface(dir, ParentSurface(false), RegistryOptions{
		SpaceSessions: store,
		SessionID:     "child",
	})
	if childReg.Has("propose_soul_update") {
		t.Fatal("subagent registry must not include propose_soul_update")
	}
	autoReg := newRegistryWithSurface(dir, ParentSurface(false), RegistryOptions{
		SpaceSessions: store,
		SessionID:     "auto",
	})
	if autoReg.Has("propose_soul_update") {
		t.Fatal("autonomy registry must not include propose_soul_update")
	}
	sub := NewSubagentRegistry(dir, nil, nil, SubagentModeResearch)
	if sub.Has("propose_soul_update") {
		t.Fatal("research subagent must not include propose_soul_update")
	}
	inbox := NewInboxProcessRegistry(dir, RegistryOptions{
		SpaceSessions: store,
		SessionID:     "main",
	})
	if inbox.Has("propose_soul_update") {
		t.Fatal("inbox process registry must not include propose_soul_update")
	}
}
