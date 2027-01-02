package tools

import (
	"context"
	"testing"

	"github.com/Cometline/cometline/cometmind/internal/db"
	"github.com/Cometline/cometline/cometmind/internal/persona"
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

type installedPersonas map[string]bool

func (p installedPersonas) Installed(_ context.Context, id string) bool { return p[id] }

func (installedPersonas) SaveFromAgent(context.Context, string, persona.AgentChange) (persona.Person, error) {
	return persona.Person{}, nil
}

func TestRegistryOffersSavePersonaInEveryMainChat(t *testing.T) {
	dir := t.TempDir()
	store := orbSoulSessionStore{sessions: map[string]session.Session{
		"main":   {ID: "main", PersonaID: "orb"},
		"other":  {ID: "other", PersonaID: "minako"},
		"legacy": {ID: "legacy", PersonaID: "souma"},
		"child":  {ID: "child", PersonaID: "orb", ParentSessionID: "main"},
		"auto":   {ID: "auto", PersonaID: "minako", Origin: "autonomy"},
		"inbox":  {ID: "inbox", PersonaID: "orb", Origin: "inbox"},
	}}
	people := installedPersonas{"orb": true, "minako": true}
	for id, want := range map[string]bool{"main": true, "other": true, "legacy": false, "child": false, "auto": false, "inbox": false} {
		reg := newRegistryWithSurface(dir, ParentSurface(false), RegistryOptions{SpaceSessions: store, SessionID: id, Personas: people})
		if reg.Has("save_persona") != want {
			t.Errorf("%s: save_persona = %v, want %v", id, !want, want)
		}
		if reg.Has("propose_soul_update") {
			t.Errorf("%s: retired tool offered", id)
		}
	}
	if NewSubagentRegistry(dir, nil, nil, SubagentModeResearch).Has("save_persona") {
		t.Fatal("research subagent must not include save_persona")
	}
	if NewInboxProcessRegistry(dir, RegistryOptions{SpaceSessions: store, SessionID: "main", Personas: people}).Has("save_persona") {
		t.Fatal("inbox process registry must not include save_persona")
	}
}
