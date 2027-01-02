package runtime

import (
	"context"

	"github.com/Cometline/cometline/cometmind/internal/agent"
	"github.com/Cometline/cometline/cometmind/internal/jobs"
	"github.com/Cometline/cometline/cometmind/internal/runstate"
	"github.com/Cometline/cometline/cometmind/internal/tools"
	"github.com/Cometline/cometline/cometmind/internal/turn"
)

// StartTurns creates the service that runs every in-process turn of this
// runtime. Call it once, before starting workers or serving requests. Turns
// started in the background end with ctx.
func (r *Runtime) StartTurns(ctx context.Context) *turn.Service {
	if r.turns != nil {
		return r.turns
	}
	r.turns = turn.New(ctx, turn.Deps{
		Sessions:   r.Sessions,
		Leases:     runstate.New(r.DB),
		NewRunner:  r.turnRunner,
		Jobs:       r.Jobs,
		Events:     r.Events,
		Config:     r.Config,
		Supervisor: r.workers,
	})
	r.isRunning = r.turns.Running
	return r.turns
}

func (r *Runtime) turnRunner(spec turn.RunnerSpec) (agent.TurnExecutor, error) {
	var (
		runner *agent.Runner
		err    error
	)
	if spec.Kind == turn.Inbox {
		opts := r.toolRegistryOptions(r.SkillsForWorkspace(spec.WorkspacePath), spec.Session.ID, jobs.PlatformDesktop, "", spec.Mode)
		registry := tools.NewInboxProcessRegistry(spec.WorkspacePath, opts)
		runner, err = r.RunnerForInbox(spec.Session, spec.WorkspacePath, registry, spec.MaxSteps)
	} else {
		runner, err = r.runnerFor(spec.Session, spec.WorkspacePath, RunnerOptions{MaxSteps: spec.MaxSteps, AgentMode: spec.Mode})
		if err == nil {
			runner.ConsumeSteer = r.turns.Take
			runner.HasSteer = r.turns.HasQueued
		}
	}
	if err != nil {
		return nil, err
	}
	return runner, nil
}
