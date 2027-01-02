// Package hiddenchild runs throwaway background agent sessions and reports
// the tool calls they made.
package hiddenchild

import (
	"context"
	"encoding/json"
	"fmt"

	"github.com/Cometline/cometline/cometmind/internal/db"
	"github.com/Cometline/cometline/cometmind/internal/logging"
	"github.com/Cometline/cometline/cometmind/internal/session"
	"github.com/Cometline/cometline/cometmind/internal/tools"
	"go.uber.org/zap"
)

// Runner runs the agent loop once for a prepared hidden child.
type Runner func(ctx context.Context, child session.Session, registry *tools.Registry, maxSteps int, systemPrompt string) error

// Host owns the lifecycle of hidden children. It keeps no per-run state.
type Host struct {
	sessions *session.Service
	run      Runner
}

// New returns a Host that stores children in sessions and executes them with run.
func New(sessions *session.Service, run Runner) *Host {
	return &Host{sessions: sessions, run: run}
}

// Spec describes one throwaway background run under Parent.
type Spec struct {
	Parent       session.Session
	Purpose      string
	Kind         string
	ProviderID   string
	ModelID      string
	Prompt       string
	SystemPrompt string
	Registry     *tools.Registry
	MaxSteps     int

	// BeforeRun, when set, runs once the child is prepared. An error abandons the run.
	BeforeRun func(context.Context) error
}

// Result is what a hidden child did before it was deleted.
type Result struct {
	ID    string
	Calls []Call
	// RunErr is the agent loop's error. Calls made before it are kept.
	RunErr error
}

// Call is one tool call a hidden child made.
type Call struct {
	Tool      string
	Arguments string
	// Succeeded reports that the call has a result that is not an error.
	Succeeded bool
}

// Run creates a hidden child session, runs it, collects its tool calls, and
// deletes it, even when ctx was canceled. It returns an error only when the
// child could not be prepared.
func (h *Host) Run(ctx context.Context, c Spec) (Result, error) {
	child, err := h.sessions.NewChildSession(ctx, c.Parent, c.Purpose, c.Kind)
	if err != nil {
		return Result{}, fmt.Errorf("create hidden child: %w", err)
	}
	id := child.ID
	defer func() {
		// Shutdown cancels ctx, and the child must still be removed.
		if err := h.sessions.DeleteSession(context.WithoutCancel(ctx), id); err != nil {
			logging.L().Warn("hidden_child.delete_failed", zap.String("session", c.Parent.ID), zap.String("child", id), zap.Error(err))
		}
	}()

	child, err = h.sessions.UpdateSessionModel(ctx, id, c.ModelID, c.ProviderID)
	if err != nil {
		return Result{}, fmt.Errorf("set hidden child model: %w", err)
	}
	if _, err := h.sessions.AppendUserMessage(ctx, id, c.Prompt); err != nil {
		return Result{}, fmt.Errorf("seed hidden child prompt: %w", err)
	}
	if c.BeforeRun != nil {
		if err := c.BeforeRun(ctx); err != nil {
			return Result{}, err
		}
	}

	result := Result{ID: id}
	result.RunErr = h.run(ctx, child, c.Registry, c.MaxSteps, c.SystemPrompt)
	result.Calls = h.calls(ctx, id)
	return result, nil
}

func (h *Host) calls(ctx context.Context, childID string) []Call {
	calls, err := h.sessions.ListToolCallsForSession(ctx, childID)
	if err != nil || len(calls) == 0 {
		return nil
	}
	rows, err := h.sessions.ListMessageRows(ctx, childID)
	if err != nil {
		rows = nil
	}
	succeeded := succeededCalls(rows)
	out := make([]Call, 0, len(calls))
	for _, call := range calls {
		out = append(out, Call{Tool: call.ToolName, Arguments: call.Arguments, Succeeded: succeeded[call.ID]})
	}
	return out
}

func succeededCalls(rows []db.Message) map[string]bool {
	seen := map[string]bool{}
	failed := map[string]bool{}
	for _, row := range rows {
		var payload struct {
			ToolCallID string `json:"tool_call_id"`
			IsError    bool   `json:"is_error"`
		}
		if err := json.Unmarshal([]byte(row.Content), &payload); err != nil || payload.ToolCallID == "" {
			continue
		}
		seen[payload.ToolCallID] = true
		if payload.IsError {
			failed[payload.ToolCallID] = true
		}
	}
	for id := range failed {
		delete(seen, id)
	}
	return seen
}
