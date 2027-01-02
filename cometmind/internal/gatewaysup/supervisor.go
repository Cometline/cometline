// Package gatewaysup keeps one Discord gateway process running for each
// persona that enabled one. The serve process owns the Supervisor.
package gatewaysup

import (
	"context"
	"fmt"
	"os"
	"reflect"
	"slices"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/Cometline/cometline/cometmind/internal/logging"
	"github.com/Cometline/cometline/cometmind/internal/persona"
	"go.uber.org/zap"
)

// Source reports the enabled gateway settings by persona id.
type Source interface {
	Gateways(ctx context.Context) (map[string]persona.Discord, error)
}

// Process is one running gateway.
type Process interface {
	// Done closes when the process has exited.
	Done() <-chan struct{}
	Signal(sig os.Signal) error
	// Stop ends the process and waits for it to exit.
	Stop()
}

// Launcher starts the gateway process of one persona.
type Launcher interface {
	Start(personaID string) (Process, error)
}

// Status describes one enabled gateway.
type Status struct {
	PersonaID string `json:"persona_id"`
	Running   bool   `json:"running"`
	Error     string `json:"error,omitempty"`
}

type child struct {
	config   persona.Discord
	proc     Process
	err      string
	started  time.Time
	failures int
	// gone closes when the supervisor lets go of this child.
	gone chan struct{}
}

func (c *child) running() bool {
	if c.proc == nil {
		return false
	}
	select {
	case <-c.proc.Done():
		return false
	default:
		return true
	}
}

// backoff bounds automatic restarts of a gateway that keeps exiting.
type backoff struct {
	base, max time.Duration
	attempts  int
	// stable is how long a gateway must run to clear its failures.
	stable time.Duration
}

var defaultBackoff = backoff{base: time.Second, max: time.Minute, attempts: 5, stable: time.Minute}

func (b backoff) delay(failures int) time.Duration {
	d := b.base
	for i := 0; i < failures && d < b.max; i++ {
		d *= 2
	}
	return min(d, b.max)
}

// Supervisor reconciles running gateways with stored settings. Calls are
// serialized.
type Supervisor struct {
	source   Source
	launcher Launcher
	getenv   func(string) string
	backoff  backoff

	mu       sync.Mutex
	children map[string]*child
	closed   bool
}

// New returns a Supervisor that has started nothing.
func New(source Source, launcher Launcher) *Supervisor {
	return &Supervisor{source: source, launcher: launcher, getenv: os.Getenv, backoff: defaultBackoff, children: map[string]*child{}}
}

// Sync runs exactly the enabled gateways. A gateway reads its settings once,
// so changed settings restart it. A gateway that exited starts again here.
func (s *Supervisor) Sync(ctx context.Context) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed {
		return nil
	}
	wanted, err := s.source.Gateways(ctx)
	if err != nil {
		return fmt.Errorf("read gateway settings: %w", err)
	}
	s.stopWhere(func(id string, c *child) bool {
		next, ok := wanted[id]
		return !ok || !reflect.DeepEqual(next, c.config) || !c.running()
	})
	for id, cfg := range wanted {
		if _, ok := s.children[id]; ok {
			continue
		}
		c := &child{config: cfg, gone: make(chan struct{})}
		s.children[id] = c
		if !s.hasToken(cfg) {
			c.err = "bot token is not configured"
			logging.L().Warn("gateway.no_token", zap.String("persona", id))
			continue
		}
		s.launch(id, c)
	}
	return nil
}

func (s *Supervisor) launch(id string, c *child) {
	c.proc, c.err = nil, ""
	proc, err := s.launcher.Start(id)
	if err != nil {
		c.err = err.Error()
		logging.L().Error("gateway.start_failed", zap.String("persona", id), zap.Error(err))
		return
	}
	c.proc, c.started = proc, time.Now()
	go s.watch(id, c, proc)
}

// watch restarts a gateway that exited on its own.
func (s *Supervisor) watch(id string, c *child, proc Process) {
	select {
	case <-c.gone:
		return
	case <-proc.Done():
	}
	s.mu.Lock()
	if s.children[id] != c {
		s.mu.Unlock()
		return
	}
	if time.Since(c.started) >= s.backoff.stable {
		c.failures = 0
	}
	if c.failures >= s.backoff.attempts {
		logging.L().Error("gateway.gave_up", zap.String("persona", id), zap.Int("attempts", c.failures))
		s.mu.Unlock()
		return
	}
	delay := s.backoff.delay(c.failures)
	c.failures++
	c.err = fmt.Sprintf("gateway exited; restarting in %s", delay.Round(time.Second))
	s.mu.Unlock()
	logging.L().Warn("gateway.exited", zap.String("persona", id), zap.Duration("restart_in", delay))

	timer := time.NewTimer(delay)
	defer timer.Stop()
	select {
	case <-c.gone:
		return
	case <-timer.C:
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.children[id] == c {
		s.launch(id, c)
	}
}

func (s *Supervisor) hasToken(cfg persona.Discord) bool {
	if strings.TrimSpace(cfg.BotToken) != "" {
		return true
	}
	env := strings.TrimSpace(cfg.BotTokenEnv)
	if env == "" {
		env = "DISCORD_BOT_TOKEN"
	}
	return strings.Count(env, ".") == 2 || strings.TrimSpace(s.getenv(env)) != ""
}

func (s *Supervisor) stopWhere(drop func(string, *child) bool) {
	var wg sync.WaitGroup
	for id, c := range s.children {
		if !drop(id, c) {
			continue
		}
		delete(s.children, id)
		close(c.gone)
		if c.proc != nil {
			wg.Go(c.proc.Stop)
		}
	}
	wg.Wait()
}

// Restart replaces every gateway, for changes to shared gateway settings.
func (s *Supervisor) Restart(ctx context.Context) error {
	s.mu.Lock()
	s.stopWhere(func(string, *child) bool { return true })
	s.mu.Unlock()
	return s.Sync(ctx)
}

// Reload asks running gateways to reread runtime settings, and starts any
// that are missing.
func (s *Supervisor) Reload(ctx context.Context) error {
	s.mu.Lock()
	for id, c := range s.children {
		if c.running() {
			if err := c.proc.Signal(syscall.SIGHUP); err != nil {
				logging.L().Warn("gateway.reload_failed", zap.String("persona", id), zap.Error(err))
			}
		}
	}
	s.mu.Unlock()
	return s.Sync(ctx)
}

// Status lists enabled gateways by persona id.
func (s *Supervisor) Status() []Status {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make([]Status, 0, len(s.children))
	for id, c := range s.children {
		st := Status{PersonaID: id, Running: c.running(), Error: c.err}
		if !st.Running && st.Error == "" {
			st.Error = "gateway exited; see logs/cometline-gateway.log"
		}
		out = append(out, st)
	}
	slices.SortFunc(out, func(a, b Status) int { return strings.Compare(a.PersonaID, b.PersonaID) })
	return out
}

// Close stops every gateway and ignores later calls.
func (s *Supervisor) Close() {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.closed = true
	s.stopWhere(func(string, *child) bool { return true })
}
