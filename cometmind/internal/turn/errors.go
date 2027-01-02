package turn

import (
	"context"
	"strings"
	"time"

	"github.com/Cometline/cometline/cometmind/internal/event"
	"github.com/Cometline/cometline/cometmind/internal/logging"
	"go.uber.org/zap"
)

func (t *Turn) recordError(msg string) bool {
	ctx, cancel := persistenceContext(t.ctx)
	defer cancel()
	if _, err := t.svc.sessions.AppendErrorMessage(ctx, t.sessionID, msg); err != nil {
		logging.L().Warn("message.error_persist_failed", zap.String("session", t.sessionID), zap.Error(err))
		return false
	}
	return true
}

func (t *Turn) recordFailure(runErr error, recorded bool, emit func(event.Event)) {
	if t.kind.interactive() && t.svc.jobs != nil {
		ctx, cancel := persistenceContext(t.ctx)
		_ = t.svc.jobs.ReleaseForSession(ctx, t.sessionID, runErr.Error())
		cancel()
	}
	if recorded {
		return
	}
	msg := userFacingError(runErr.Error())
	t.recordError(msg)
	emit(event.Errorf(msg, "llm"))
}

// persistenceContext gives each write its own timeout. One created before the
// run would expire during long turns, exactly when a late failure has to be
// recorded. It also survives cancellation of the turn.
func persistenceContext(ctx context.Context) (context.Context, context.CancelFunc) {
	return context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
}

// userFacingError maps raw runner and provider errors into transcript copy.
func userFacingError(raw string) string {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return "The request failed."
	}
	lower := strings.ToLower(raw)
	if raw == context.Canceled.Error() ||
		strings.Contains(lower, "context canceled") ||
		strings.Contains(lower, "context cancelled") {
		return "Response interrupted. Send the message again to continue."
	}
	if strings.Contains(lower, "deadline exceeded") || strings.Contains(lower, "timeout") {
		return "The model timed out before finishing. Send another message to continue from here."
	}
	return raw
}
