package turn

import (
	"context"
	"testing"
	"time"
)

func TestUserFacingMessageError(t *testing.T) {
	t.Parallel()
	if got := userFacingError(context.Canceled.Error()); got != "Response interrupted. Send the message again to continue." {
		t.Fatalf("canceled = %q", got)
	}
	if got := userFacingError("openai: context canceled"); got != "Response interrupted. Send the message again to continue." {
		t.Fatalf("wrapped = %q", got)
	}
	if got := userFacingError("something else"); got != "something else" {
		t.Fatalf("passthrough = %q", got)
	}
	if got := userFacingError("net/http: timeout awaiting response headers"); got != "The model timed out before finishing. Send another message to continue from here." {
		t.Fatalf("timeout = %q", got)
	}
}

func TestMessagePersistenceContextStartsFreshAfterRequestDeadline(t *testing.T) {
	requestCtx, cancelRequest := context.WithCancel(context.Background())
	cancelRequest()

	persistCtx, cancelPersist := persistenceContext(requestCtx)
	defer cancelPersist()

	select {
	case <-persistCtx.Done():
		t.Fatalf("persistence context inherited expired request: %v", persistCtx.Err())
	case <-time.After(10 * time.Millisecond):
	}
}
