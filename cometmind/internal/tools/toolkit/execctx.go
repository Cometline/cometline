package toolkit

import (
	"context"

	"github.com/Cometline/cometline/cometmind/internal/event"
	"github.com/Cometline/cometline/cometmind/internal/process"
)

type execCtxKey int

const (
	execKeySession execCtxKey = iota
	execKeyProgress
	execKeySessions
	execKeyToolCall
)

// ProgressFn emits runtime events during long-running tool execution.
type ProgressFn func(event.Event)

// WithToolSession attaches the active CometMind session id to the tool context.
func WithToolSession(ctx context.Context, sessionID string) context.Context {
	ctx = context.WithValue(ctx, execKeySession, sessionID)
	return process.WithSessionID(ctx, sessionID)
}

// ToolSessionFrom returns the active session id when present.
func ToolSessionFrom(ctx context.Context) string {
	v, _ := ctx.Value(execKeySession).(string)
	return v
}

// WithToolCall attaches the current tool-call id so a waiting tool can be answered.
func WithToolCall(ctx context.Context, id string) context.Context {
	return context.WithValue(ctx, execKeyToolCall, id)
}

// ToolCallFrom returns the current tool-call id when present.
func ToolCallFrom(ctx context.Context) string {
	v, _ := ctx.Value(execKeyToolCall).(string)
	return v
}

// WithProgress attaches a callback for streaming tool progress to the parent turn.
func WithProgress(ctx context.Context, fn ProgressFn) context.Context {
	if fn == nil {
		return ctx
	}
	return context.WithValue(ctx, execKeyProgress, fn)
}

// ProgressFrom returns the progress callback when present.
func ProgressFrom(ctx context.Context) ProgressFn {
	fn, _ := ctx.Value(execKeyProgress).(ProgressFn)
	return fn
}
