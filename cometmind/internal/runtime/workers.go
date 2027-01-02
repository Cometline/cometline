package runtime

import (
	"context"

	"github.com/Cometline/cometline/cometmind/internal/autonomy"
	"github.com/Cometline/cometline/cometmind/internal/inboxworker"
)

// StartAutonomousJobWorker starts the background worker that claims and
// executes ready jobs without a human opening a chat session first.
func (r *Runtime) StartAutonomousJobWorker(ctx context.Context) {
	if r == nil || r.Jobs == nil || r.Sessions == nil {
		return
	}
	w := &autonomy.Worker{
		Jobs:              r.Jobs,
		Sessions:          r.Sessions,
		Memory:            r.Memory,
		Turns:             r.StartTurns(ctx),
		Config:            r.Config.EffectiveAutonomousJobsSettings(),
		DefaultModelID:    r.autonomyModelID(),
		DefaultProviderID: r.autonomyProviderID(),
	}
	r.autonomyWorker = w
	r.workers.Go(ctx, w.Run)
}

// StartInboxWorker starts the background loop that internalizes user inbox replies.
func (r *Runtime) StartInboxWorker(ctx context.Context) {
	if r == nil || r.Inbox == nil || r.Sessions == nil {
		return
	}
	w := &inboxworker.Worker{
		Inbox:             r.Inbox,
		Sessions:          r.Sessions,
		Jobs:              r.Jobs,
		Turns:             r.StartTurns(ctx),
		Config:            r.Config.EffectiveInboxSettings(),
		DefaultModelID:    r.autonomyModelID(),
		DefaultProviderID: r.autonomyProviderID(),
	}
	r.inboxWorker = w
	r.workers.Go(ctx, w.Run)
}

func (r *Runtime) autonomyProviderID() string {
	if r == nil || r.Config == nil {
		return ""
	}
	providerID, _ := r.Config.ResolveRoleLLM(r.Config.Autonomy.ProviderID, r.Config.Autonomy.ModelID)
	return providerID
}

func (r *Runtime) autonomyModelID() string {
	if r == nil || r.Config == nil {
		return ""
	}
	_, modelID := r.Config.ResolveRoleLLM(r.Config.Autonomy.ProviderID, r.Config.Autonomy.ModelID)
	return modelID
}
