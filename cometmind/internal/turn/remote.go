package turn

import (
	"context"
	"errors"

	"github.com/Cometline/cometline/cometmind/internal/event"
	"github.com/Cometline/cometline/cometmind/internal/runstate"
)

var (
	// ErrNotRunning means the session has no run to watch.
	ErrNotRunning = errors.New("session is not currently running")
	// ErrStaleRun means the run changed or is not the one addressed.
	ErrStaleRun = errors.New("session run is no longer current")
	// ErrNoStream means a remote event arrived before its run started.
	ErrNoStream = errors.New("session event stream is not current")
)

// Watch subscribes to the events of the session's current run.
func (s *Service) Watch(ctx context.Context, sessionID string) (*event.SessionSubscription, error) {
	run, err := s.leases.Current(ctx, sessionID)
	if err != nil {
		return nil, ErrNotRunning
	}
	sub, ok := s.stream.Subscribe(sessionID, run.RunID)
	if !ok {
		return nil, ErrStaleRun
	}
	return sub, nil
}

// RemoteUpdate is one step of a run owned by the gateway process. Exactly one
// of Start, Finish and Event is set.
type RemoteUpdate struct {
	RunID    string
	Start    bool
	Finish   bool
	Sequence uint64
	Event    *event.Event
}

// ApplyRemote mirrors a gateway run into this process. Updates are idempotent,
// so the gateway may retry them.
func (s *Service) ApplyRemote(ctx context.Context, sessionID string, u RemoteUpdate) error {
	run, err := s.leases.Current(ctx, sessionID)
	if err != nil || run.RunID != u.RunID || run.Owner != runstate.OwnerGateway {
		if u.Finish && s.stream.Finished(sessionID, u.RunID) {
			return nil
		}
		return ErrStaleRun
	}
	switch {
	case u.Start:
		if s.stream.Start(sessionID, u.RunID) {
			s.events.Publish(event.RunStarted(sessionID))
		}
	case u.Event != nil:
		if accepted, _ := s.stream.PublishSequenced(sessionID, u.RunID, u.Sequence, *u.Event); !accepted {
			return ErrNoStream
		}
	case u.Finish:
		s.mu.Lock()
		released, err := s.leases.Release(ctx, sessionID, u.RunID)
		s.mu.Unlock()
		if err != nil {
			return err
		}
		if !released {
			return ErrStaleRun
		}
		s.stream.Finish(sessionID, u.RunID)
		s.events.Publish(event.RunFinished(sessionID))
		s.drain(sessionID)
	}
	return nil
}
