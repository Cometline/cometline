// Package autonomy implements a background worker that claims ready jobs
// from the job queue and runs them to completion without a human opening a
// chat session first ("autonomous job pickup").
package autonomy

import (
	"context"
	"fmt"
	"log"
	"strings"
	"sync"
	"time"

	"github.com/Cometline/cometline/cometmind/internal/agent"
	"github.com/Cometline/cometline/cometmind/internal/config"
	"github.com/Cometline/cometline/cometmind/internal/event"
	"github.com/Cometline/cometline/cometmind/internal/jobs"
	"github.com/Cometline/cometline/cometmind/internal/memory"
	"github.com/Cometline/cometline/cometmind/internal/session"
	"github.com/Cometline/cometline/cometmind/internal/usage"
	"github.com/Cometline/cometline/cometmind/internal/wakeup"
)

// RunGuard registers a session as "currently running an agent turn" so the
// rest of the system (job reconciliation, the HTTP API's own run tracking)
// knows not to treat it as orphaned or let a second turn start concurrently.
//
// *server.RunManager already implements this interface structurally; no
// changes to that type are required.
type RunGuard interface {
	// Start registers sessionID as running, returning a cancelable context
	// derived from parent and a finish func to call when the run ends. It
	// returns an error if sessionID is already registered as running.
	Start(parent context.Context, sessionID string) (context.Context, func(), error)
	// Running reports whether sessionID is currently registered as running.
	Running(sessionID string) bool
}

// RunnerFactory builds an *agent.Runner for a session bound to a workspace
// path and the autonomy worker's configured step budget.
type RunnerFactory func(sess session.Session, workspacePath string, maxSteps int) (*agent.Runner, error)

// Worker polls the job queue and autonomously claims + executes ready jobs.
type Worker struct {
	Jobs       *jobs.Service
	Sessions   *session.Service
	Memory     *memory.Service // optional; nil disables the task_outcome memory write
	NewRunner  RunnerFactory
	Guard      RunGuard
	OnRunState func(sessionID string, running bool)
	OnEvent    func(sessionID string, ev event.Event)

	mu     sync.RWMutex
	Config config.AutonomousJobsConfig

	// DefaultModelID/DefaultProviderID are used for sessions the worker
	// creates itself (mirrors the codebase convention of using the global
	// default model/provider for programmatically-created sessions).
	DefaultModelID    string
	DefaultProviderID string

	sem           chan struct{}
	configChanged chan struct{}

	// pollTimer overrides the poll-interval timer; nil uses time.NewTimer.
	pollTimer func(time.Duration) (<-chan time.Time, func())
}

// Run starts the poll loop and blocks until ctx is canceled.
// Enabled/interval are re-read each cycle so Reload can update autonomy live.
func (w *Worker) Run(ctx context.Context) {
	if w == nil {
		return
	}
	configChanged := w.reloadChannel()
	wakeup.Drain(configChanged)
	for {
		cfg := w.configSnapshot()
		if !cfg.Enabled {
			select {
			case <-ctx.Done():
				return
			case <-configChanged:
				continue
			}
		}
		interval := time.Duration(cfg.PollIntervalSeconds) * time.Second
		if interval <= 0 {
			interval = 30 * time.Second
		}
		fired, stop := w.startPollTimer(interval)
		select {
		case <-ctx.Done():
			stop()
			return
		case <-configChanged:
			stop()
			continue
		case <-fired:
			w.pollOnce(ctx)
		}
	}
}

func (w *Worker) startPollTimer(interval time.Duration) (<-chan time.Time, func()) {
	if w.pollTimer != nil {
		return w.pollTimer(interval)
	}
	timer := time.NewTimer(interval)
	return timer.C, func() {
		if !timer.Stop() {
			select {
			case <-timer.C:
			default:
			}
		}
	}
}

// UpdateConfig replaces autonomy settings used by the next poll cycle.
func (w *Worker) UpdateConfig(cfg config.AutonomousJobsConfig, defaultModelID, defaultProviderID string) {
	if w == nil {
		return
	}
	w.mu.Lock()
	w.Config = cfg
	if strings.TrimSpace(defaultModelID) != "" {
		w.DefaultModelID = defaultModelID
	}
	if strings.TrimSpace(defaultProviderID) != "" {
		w.DefaultProviderID = defaultProviderID
	}
	configChanged := w.ensureReloadChannelLocked()
	w.mu.Unlock()
	wakeup.Signal(configChanged)
}

func (w *Worker) reloadChannel() <-chan struct{} {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.ensureReloadChannelLocked()
}

func (w *Worker) ensureReloadChannelLocked() chan struct{} {
	if w.configChanged == nil {
		w.configChanged = make(chan struct{}, 1)
	}
	return w.configChanged
}

func (w *Worker) configSnapshot() config.AutonomousJobsConfig {
	w.mu.RLock()
	defer w.mu.RUnlock()
	return w.Config
}

// pollOnce lists ready jobs and attempts to claim+run as many as the
// concurrency cap allows without blocking the poll loop itself.
func (w *Worker) pollOnce(ctx context.Context) {
	ready, err := w.Jobs.ListReadyAllSpaces(ctx)
	if err != nil {
		log.Printf("autonomy: list ready jobs: %v", err)
		return
	}
	for _, job := range ready {
		job := job
		release, ok := w.tryAcquire()
		if !ok {
			// At capacity; stop attempting more claims this tick.
			return
		}
		go func() {
			defer release()
			w.runJob(ctx, job)
		}()
	}
}

func (w *Worker) tryAcquire() (func(), bool) {
	w.mu.Lock()
	defer w.mu.Unlock()
	max := w.Config.MaxConcurrent
	if max <= 0 {
		max = 1
	}
	if w.sem == nil || (cap(w.sem) != max && len(w.sem) == 0) {
		w.sem = make(chan struct{}, max)
	}
	sem := w.sem
	if len(sem) >= max {
		return nil, false
	}
	select {
	case sem <- struct{}{}:
		return func() { <-sem }, true
	default:
		return nil, false
	}
}

// runJob claims, executes, and finalizes a single job end to end.
func (w *Worker) runJob(ctx context.Context, job jobs.Job) {
	ws, err := w.Sessions.EnsureWorkspace(ctx, job.WorkspacePath)
	if err != nil {
		log.Printf("autonomy: ensure workspace for job %s: %v", job.ID, err)
		return
	}

	w.mu.RLock()
	modelID, providerID := w.DefaultModelID, w.DefaultProviderID
	w.mu.RUnlock()
	sess, err := w.Sessions.NewSessionInSpace(ctx, ws.ID, modelID, providerID, "autonomy", job.PersonaID)
	if err != nil {
		log.Printf("autonomy: create session for job %s: %v", job.ID, err)
		return
	}

	runCtx, finish, err := w.Guard.Start(ctx, sess.ID)
	if err != nil {
		// Someone else (a human, or a concurrent autonomy tick) is already
		// running this session; back off, the job remains unclaimed.
		log.Printf("autonomy: run guard rejected session %s for job %s: %v", sess.ID, job.ID, err)
		return
	}
	if w.OnRunState != nil {
		w.OnRunState(sess.ID, true)
	}
	defer func() {
		if w.OnRunState != nil {
			w.OnRunState(sess.ID, false)
		}
		finish()
	}()

	claimed, err := w.Jobs.Claim(runCtx, job.ID, sess.ID)
	if err != nil {
		// Lost the race to claim (another worker/session claimed first);
		// this is expected and not an error worth logging loudly.
		return
	}

	prompt := jobs.ExecutionPrompt(claimed)
	if _, err := w.Sessions.AppendUserMessage(runCtx, sess.ID, prompt); err != nil {
		log.Printf("autonomy: seed prompt for job %s: %v", claimed.ID, err)
		_, _ = w.Jobs.ReleaseWithClass(runCtx, claimed.ID, sess.ID, "worker: failed to seed execution prompt", jobs.FailureWorkerError)
		return
	}

	runner, err := w.NewRunner(sess, ws.Path, w.configSnapshot().MaxStepsPerRun)
	if err != nil {
		log.Printf("autonomy: build runner for job %s: %v", claimed.ID, err)
		_, _ = w.Jobs.ReleaseWithClass(runCtx, claimed.ID, sess.ID, "worker: failed to build runner", jobs.FailureWorkerError)
		return
	}

	stopHeartbeat := jobs.StartHeartbeatDuringTurn(runCtx, w.Jobs, sess.ID)
	defer stopHeartbeat()

	runErr := agent.RunHostedTurn(runCtx, runner, session.AgentTurnFromSession(sess), func(ev event.Event) {
		if w.OnEvent != nil {
			w.OnEvent(sess.ID, ev)
		}
	})

	w.finalizeJob(ctx, claimed, sess, runErr)
	w.discardSessionIfFinished(ctx, claimed.ID, sess.ID)
}

// finalizeJob is the safety-net path: the agent is expected to call
// complete_job/release_job itself during the run (per the execution
// prompt's instructions). This only acts if the job is still assigned and
// ongoing when the run ends (e.g. hit MaxSteps, crashed, or was canceled).
func (w *Worker) finalizeJob(ctx context.Context, job jobs.Job, sess session.Session, runErr error) {
	current, ok, err := w.Jobs.JobForSession(ctx, sess.ID)
	if err != nil {
		log.Printf("autonomy: lookup job for session %s after run: %v", sess.ID, err)
		return
	}
	if ok && current.ID == job.ID && current.Status == jobs.StatusOngoing {
		// Deterministic safety net: after the runner's hard completion gate is
		// exhausted (or the turn crashed), still-ongoing means the model never
		// issued a terminal job tool. Progress is preserved for resume.
		reason := "worker: run ended without terminal job tool (complete_job/release_job)"
		if runErr != nil {
			reason = fmt.Sprintf("worker: run ended with error: %v", runErr)
		}
		if _, err := w.Jobs.ReleaseWithClass(ctx, job.ID, sess.ID, reason, jobs.FailureWorkerError); err != nil {
			log.Printf("autonomy: release job %s after run: %v", job.ID, err)
		}
	}

	final, err := w.Jobs.Get(ctx, job.ID)
	if err != nil {
		log.Printf("autonomy: reload final job %s before outcome: %v", job.ID, err)
		return
	}
	w.recordOutcome(ctx, final, runErr)
}

// discardSessionIfFinished drops the execution container once the job will
// not be resumed in it. A retryable failure keeps the session so the failure
// transcript stays attached to the assigned run until the next claim.
func (w *Worker) discardSessionIfFinished(ctx context.Context, jobID, sessionID string) {
	if w == nil || w.Sessions == nil || w.Jobs == nil {
		return
	}
	final, err := w.Jobs.Get(ctx, jobID)
	if err != nil {
		log.Printf("autonomy: reload job %s before discarding session: %v", jobID, err)
		return
	}
	switch final.Status {
	case jobs.StatusDone, jobs.StatusBlocked:
	default:
		return
	}
	if err := w.Sessions.DiscardEphemeralSession(ctx, sessionID); err != nil {
		log.Printf("autonomy: discard session %s for job %s: %v", sessionID, jobID, err)
	}
}

// recordOutcome writes a task_outcome memory record summarizing the
// attempt. Write-path only for Phase 1 (no retrieval/prompt injection yet).
func (w *Worker) recordOutcome(ctx context.Context, job jobs.Job, runErr error) {
	if w.Memory == nil {
		return
	}
	status := job.Status
	var failures []string
	if runErr != nil {
		failures = append(failures, runErr.Error())
	}
	if reason := strings.TrimSpace(job.LastFailureReason); reason != "" {
		failures = append(failures, reason)
	}
	originType, originID := "job", job.ID
	if job.ScheduledJobID != "" {
		originType, originID = "scheduled_job", job.ScheduledJobID
	}
	openItems := []string(nil)
	if job.Status != jobs.StatusDone {
		openItems = append(openItems, strings.TrimSpace(job.Progress))
	}
	if _, err := w.Memory.RecordTaskOutcome(w.scopeUsage(ctx, job), memory.TaskOutcomeInput{
		OriginType: originType, OriginID: originID, Status: status,
		Description: job.Description, Progress: job.Progress, Failures: failures,
		OpenItems: openItems, LastCompletedAt: time.Now(), PersonaID: job.PersonaID,
	}); err != nil {
		log.Printf("autonomy: record task_outcome memory for job %s: %v", job.ID, err)
	}
}

func (w *Worker) scopeUsage(ctx context.Context, job jobs.Job) context.Context {
	if w == nil || w.Sessions == nil {
		return ctx
	}
	path := strings.TrimSpace(job.WorkspacePath)
	if path == "" {
		return ctx
	}
	ws, err := w.Sessions.LookupWorkspaceByPath(ctx, path)
	if err != nil {
		return ctx
	}
	return usage.WithScope(ctx, ws.ID, strings.TrimSpace(job.AssignedSessionID))
}
