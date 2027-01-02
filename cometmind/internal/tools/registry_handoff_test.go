package tools

import (
	"context"
	"testing"

	"github.com/Cometline/cometline/cometmind/internal/handoff/contract"
	"github.com/Cometline/cometline/cometmind/internal/session"
)

func TestRegistryOffersHandoffOnlyWhenAvailable(t *testing.T) {
	t.Parallel()
	opts := RegistryOptions{
		SpaceSessions: orbSoulSessionStore{sessions: map[string]session.Session{"s": {ID: "s", PersonaID: "orb"}}},
		SessionID:     "s",
	}
	reg := NewRegistry(t.TempDir(), opts)
	if reg.Has("handoff_space") || !reg.Has("search_space") || !reg.Has("read_space_session") {
		t.Fatal("registry without handoff should offer only the history tools")
	}
	opts.Handoff = func(context.Context, string, contract.Request) (contract.Card, error) { return contract.Card{}, nil }
	if !NewRegistry(t.TempDir(), opts).Has("handoff_space") {
		t.Fatal("registry with handoff is missing handoff_space")
	}
}
