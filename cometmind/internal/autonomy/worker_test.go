package autonomy

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"path/filepath"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	cometsdk "github.com/Cometline/cometline/comet-sdk"
	"github.com/Cometline/cometline/cometmind/internal/agent"
	"github.com/Cometline/cometline/cometmind/internal/config"
	"github.com/Cometline/cometline/cometmind/internal/jobs"
	"github.com/Cometline/cometline/cometmind/internal/runstate"
	"github.com/Cometline/cometline/cometmind/internal/session"
	"github.com/Cometline/cometline/cometmind/internal/sqlite"
	"github.com/Cometline/cometline/cometmind/internal/tools"
	"github.com/Cometline/cometline/cometmind/internal/turn"
	"github.com/Cometline/cometline/cometmind/internal/usage"
)

type testFactory func(sess session.Session, workspacePath string, maxSteps int) (*agent.Runner, error)

func (fx workerFixture) turns(factory testFactory) *turn.Service {
	return turn.New(context.Background(), turn.Deps{
		Sessions: fx.sessions,
		Leases:   fx.leases,
		Jobs:     fx.jobs,
		NewRunner: func(spec turn.RunnerSpec) (agent.TurnExecutor, error) {
			runner, err := factory(spec.Session, spec.WorkspacePath, spec.MaxSteps)
			if err != nil {
				return nil, err
			}
			return runner, nil
		},
	})
}

type staticProvider struct{}

func (p *staticProvider) ID() string { return "static" }

func (p *staticProvider) Stream(ctx context.Context, req *cometsdk.Request) (<-chan cometsdk.Event, error) {
	ch := make(chan cometsdk.Event, 3)
	ch <- cometsdk.TextDeltaEvent{Text: "done"}
	ch <- cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishStop}
	ch <- cometsdk.DoneEvent{}
	close(ch)
	return ch, nil
}

type blockingProvider struct {
	started chan struct{}
	release chan struct{}
	once    sync.Once
	active  int32
	maxSeen int32
}

func newBlockingProvider() *blockingProvider {
	return &blockingProvider{
		started: make(chan struct{}),
		release: make(chan struct{}),
	}
}

func (p *blockingProvider) ID() string { return "blocking" }

func (p *blockingProvider) Stream(ctx context.Context, req *cometsdk.Request) (<-chan cometsdk.Event, error) {
	active := atomic.AddInt32(&p.active, 1)
	defer atomic.AddInt32(&p.active, -1)
	for {
		max := atomic.LoadInt32(&p.maxSeen)
		if active <= max || atomic.CompareAndSwapInt32(&p.maxSeen, max, active) {
			break
		}
	}
	p.once.Do(func() { close(p.started) })
	select {
	case <-ctx.Done():
		return nil, ctx.Err()
	case <-p.release:
	}
	ch := make(chan cometsdk.Event, 2)
	ch <- cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishStop}
	ch <- cometsdk.DoneEvent{}
	close(ch)
	return ch, nil
}

type workerFixture struct {
	jobs     *jobs.Service
	sessions *session.Service
	leases   *runstate.Service
	root     string
	factory  *testFactory
}

func newWorkerFixture(t *testing.T) workerFixture {
	t.Helper()
	ctx := context.Background()
	dir := t.TempDir()
	db, err := sqlite.Open(ctx, filepath.Join(dir, "test.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	return workerFixture{
		jobs:     jobs.NewService(db, nil, nil),
		sessions: session.New(db),
		leases:   runstate.New(db),
		factory:  new(testFactory),
		root:     filepath.Join(dir, "workspace"),
	}
}

func newWorker(t *testing.T, fx workerFixture, provider cometsdk.Provider, cfg config.AutonomousJobsConfig) *Worker {
	t.Helper()
	*fx.factory = func(sess session.Session, workspacePath string, maxSteps int) (*agent.Runner, error) {
		registry := tools.NewRegistry(t.TempDir(), tools.RegistryOptions{Jobs: fx.jobs})
		tools.RegisterJobTools(registry, tools.JobsDeps{Service: fx.jobs, SessionID: sess.ID})
		return &agent.Runner{
			Provider: provider,
			Sessions: fx.sessions,
			Registry: registry,
			Jobs:     fx.jobs,
			MaxSteps: maxSteps,
		}, nil
	}
	return &Worker{
		Jobs:     fx.jobs,
		Sessions: fx.sessions,
		Turns: fx.turns(func(sess session.Session, workspacePath string, maxSteps int) (*agent.Runner, error) {
			return (*fx.factory)(sess, workspacePath, maxSteps)
		}),
		Config:            cfg,
		DefaultModelID:    "test-model",
		DefaultProviderID: "test-provider",
	}
}

func TestWorkerRunsJobInOwningSpace(t *testing.T) {
	fx := newWorkerFixture(t)
	ctx := t.Context()
	job, err := fx.jobs.Create(ctx, jobs.CreateInput{Description: "owned", WorkspacePath: fx.root, PersonaID: "souma"})
	if err != nil {
		t.Fatal(err)
	}
	w := newWorker(t, fx, &staticProvider{}, config.AutonomousJobsConfig{})
	var owner string
	(*fx.factory) = func(sess session.Session, _ string, _ int) (*agent.Runner, error) {
		owner = sess.PersonaID
		return nil, fmt.Errorf("stop before provider")
	}
	w.runJob(ctx, job)
	if owner != "souma" {
		t.Fatalf("runner persona = %q, want souma", owner)
	}
}

func TestWorkerRunDisabledReturnsWithoutPolling(t *testing.T) {
	fx := newWorkerFixture(t)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	job, err := fx.jobs.Create(ctx, jobs.CreateInput{Description: "stay queued", WorkspacePath: fx.root})
	if err != nil {
		t.Fatal(err)
	}
	w := newWorker(t, fx, &staticProvider{}, config.AutonomousJobsConfig{Enabled: false})

	done := make(chan struct{})
	go func() {
		defer close(done)
		w.Run(ctx)
	}()
	// Disabled workers idle until cancel (so Reload can enable them live).
	time.Sleep(50 * time.Millisecond)
	cancel()
	select {
	case <-done:
	case <-time.After(2 * time.Second):
		t.Fatal("disabled worker did not exit after cancel")
	}

	got, err := fx.jobs.Get(context.Background(), job.ID)
	if err != nil {
		t.Fatal(err)
	}
	if got.Status != jobs.StatusTodo || got.AssignedSessionID != "" {
		t.Fatalf("job=%+v, want untouched todo job", got)
	}
}

func TestWorkerRunWakesWhenEnabled(t *testing.T) {
	fx := newWorkerFixture(t)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	if _, err := fx.jobs.Create(ctx, jobs.CreateInput{Description: "wake up", WorkspacePath: fx.root}); err != nil {
		t.Fatal(err)
	}
	provider := newBlockingProvider()
	w := newWorker(t, fx, provider, config.AutonomousJobsConfig{Enabled: false})
	// Unbuffered: a send completes only once the worker is waiting on an
	// enabled poll cycle, never while it idles disabled.
	ticks := make(chan time.Time)
	w.pollTimer = func(time.Duration) (<-chan time.Time, func()) { return ticks, func() {} }

	done := make(chan struct{})
	go func() {
		defer close(done)
		w.Run(ctx)
	}()
	w.UpdateConfig(config.AutonomousJobsConfig{
		Enabled:             true,
		MaxConcurrent:       1,
		PollIntervalSeconds: 1,
		MaxStepsPerRun:      2,
	}, "test-model", "test-provider")

	select {
	case ticks <- time.Now():
	case <-time.After(10 * time.Second):
		t.Fatal("worker did not start an enabled poll cycle")
	}
	select {
	case <-provider.started:
	case <-time.After(10 * time.Second):
		t.Fatal("worker did not run the ready job after its poll tick")
	}
	close(provider.release)
	cancel()
	<-done
}

func TestWorkerRunJobReleasesWhenAgentDoesNotCompleteJob(t *testing.T) {
	fx := newWorkerFixture(t)
	ctx := context.Background()
	job, err := fx.jobs.Create(ctx, jobs.CreateInput{Description: "finish safely", WorkspacePath: fx.root})
	if err != nil {
		t.Fatal(err)
	}
	// MaxSteps must exceed the runner completion-gate budget so a text-only
	// model exhausts the gate and hits the worker finalize path cleanly.
	w := newWorker(t, fx, &staticProvider{}, config.AutonomousJobsConfig{
		Enabled:             true,
		MaxConcurrent:       1,
		PollIntervalSeconds: 1,
		MaxStepsPerRun:      10,
	})
	var runnerMaxSteps int
	var runSessionID string
	newRunner := (*fx.factory)
	(*fx.factory) = func(sess session.Session, workspacePath string, maxSteps int) (*agent.Runner, error) {
		runnerMaxSteps = maxSteps
		runSessionID = sess.ID
		return newRunner(sess, workspacePath, maxSteps)
	}

	w.runJob(ctx, job)
	if runnerMaxSteps != 10 {
		t.Fatalf("runner MaxSteps = %d, want 10", runnerMaxSteps)
	}

	got, err := fx.jobs.Get(ctx, job.ID)
	if err != nil {
		t.Fatal(err)
	}
	if got.Status != jobs.StatusTodo || got.AssignedSessionID != "" || got.FailureCount != 1 || got.NextRetryAt == nil {
		t.Fatalf("job=%+v, want failed todo job with retry metadata", got)
	}
	kept, err := fx.sessions.GetSession(ctx, runSessionID)
	if err != nil {
		t.Fatal(err)
	}
	if kept.Origin != "autonomy" {
		t.Fatalf("worker session origin = %q want autonomy", kept.Origin)
	}
	events, err := fx.jobs.ListEvents(ctx, job.ID)
	if err != nil {
		t.Fatal(err)
	}
	var sawFailure bool
	for _, ev := range events {
		if ev.Action == jobs.EventFailed && ev.Detail == "worker: run ended without terminal job tool (complete_job/release_job)" {
			sawFailure = true
		}
	}
	if !sawFailure {
		t.Fatalf("failure event not found in %+v", events)
	}
}

type completingProvider struct {
	jobID string
	calls int
}

func (p *completingProvider) ID() string { return "completing" }

func (p *completingProvider) Stream(ctx context.Context, req *cometsdk.Request) (<-chan cometsdk.Event, error) {
	p.calls++
	if p.calls > 6 {
		return nil, fmt.Errorf("completing provider called %d times", p.calls)
	}
	ch := make(chan cometsdk.Event, 5)
	if p.calls == 1 {
		input, err := json.Marshal(map[string]string{"job_id": p.jobID, "progress": "done"})
		if err != nil {
			return nil, err
		}
		ch <- cometsdk.ToolCallStartEvent{ID: "call-complete", Name: "complete_job"}
		ch <- cometsdk.ToolCallDoneEvent{ID: "call-complete", Name: "complete_job", Input: input}
		ch <- cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishToolUse}
	} else {
		ch <- cometsdk.TextDeltaEvent{Text: "done"}
		ch <- cometsdk.StepFinishEvent{FinishReason: cometsdk.FinishStop}
	}
	ch <- cometsdk.DoneEvent{}
	close(ch)
	return ch, nil
}

func TestWorkerRunJobDiscardsSessionWhenJobCompletes(t *testing.T) {
	t.Parallel()
	fx := newWorkerFixture(t)
	ctx := context.Background()
	job, err := fx.jobs.Create(ctx, jobs.CreateInput{Description: "finish and drop session", WorkspacePath: fx.root})
	if err != nil {
		t.Fatal(err)
	}
	provider := &completingProvider{jobID: job.ID}
	w := newWorker(t, fx, provider, config.AutonomousJobsConfig{
		Enabled:             true,
		MaxConcurrent:       1,
		PollIntervalSeconds: 1,
		MaxStepsPerRun:      4,
	})
	var runSessionID string
	newRunner := (*fx.factory)
	(*fx.factory) = func(sess session.Session, workspacePath string, maxSteps int) (*agent.Runner, error) {
		runSessionID = sess.ID
		return newRunner(sess, workspacePath, maxSteps)
	}

	w.runJob(ctx, job)

	got, err := fx.jobs.Get(ctx, job.ID)
	if err != nil {
		t.Fatal(err)
	}
	if got.Status != jobs.StatusDone {
		t.Fatalf("job status = %q, want done", got.Status)
	}
	if _, err := fx.sessions.GetSession(ctx, runSessionID); !errors.Is(err, session.ErrSessionNotFound) {
		t.Fatalf("finished autonomy session still exists: %v", err)
	}
}

func TestWorkerPollOnceHonorsMaxConcurrent(t *testing.T) {
	fx := newWorkerFixture(t)
	ctx := context.Background()
	first, err := fx.jobs.Create(ctx, jobs.CreateInput{Description: "first", WorkspacePath: fx.root})
	if err != nil {
		t.Fatal(err)
	}
	second, err := fx.jobs.Create(ctx, jobs.CreateInput{Description: "second", WorkspacePath: fx.root})
	if err != nil {
		t.Fatal(err)
	}
	provider := newBlockingProvider()
	w := newWorker(t, fx, provider, config.AutonomousJobsConfig{
		Enabled:             true,
		MaxConcurrent:       1,
		PollIntervalSeconds: 1,
		MaxStepsPerRun:      2,
	})

	w.pollOnce(ctx)
	select {
	case <-provider.started:
	case <-time.After(2 * time.Second):
		t.Fatal("worker did not start first job")
	}

	gotFirst, err := fx.jobs.Get(ctx, first.ID)
	if err != nil {
		t.Fatal(err)
	}
	gotSecond, err := fx.jobs.Get(ctx, second.ID)
	if err != nil {
		t.Fatal(err)
	}
	if gotFirst.Status != jobs.StatusOngoing || gotFirst.AssignedSessionID == "" {
		t.Fatalf("first job=%+v, want ongoing assigned job", gotFirst)
	}
	if gotSecond.Status != jobs.StatusTodo || gotSecond.AssignedSessionID != "" {
		t.Fatalf("second job=%+v, want unclaimed todo job", gotSecond)
	}
	if max := atomic.LoadInt32(&provider.maxSeen); max != 1 {
		t.Fatalf("max concurrent provider streams=%d, want 1", max)
	}

	close(provider.release)
	deadline := time.After(2 * time.Second)
	for {
		got, err := fx.jobs.Get(ctx, first.ID)
		if err != nil {
			t.Fatal(err)
		}
		if got.Status == jobs.StatusTodo && got.AssignedSessionID == "" {
			break
		}
		select {
		case <-deadline:
			t.Fatalf("first job was not released after provider unblock: %+v", got)
		case <-time.After(10 * time.Millisecond):
		}
	}
}

func TestWorkerSemaphoreReleaseSurvivesConcurrencyReload(t *testing.T) {
	w := &Worker{Config: config.AutonomousJobsConfig{MaxConcurrent: 1}}
	release, ok := w.tryAcquire()
	if !ok {
		t.Fatal("first semaphore acquisition failed")
	}
	w.UpdateConfig(config.AutonomousJobsConfig{MaxConcurrent: 2}, "", "")

	released := make(chan struct{})
	go func() {
		release()
		close(released)
	}()
	select {
	case <-released:
	case <-time.After(time.Second):
		t.Fatal("semaphore release blocked after concurrency reload")
	}

	first, ok := w.tryAcquire()
	if !ok {
		t.Fatal("first acquisition at new concurrency failed")
	}
	defer first()
	second, ok := w.tryAcquire()
	if !ok {
		t.Fatal("second acquisition at new concurrency failed")
	}
	defer second()
	if _, ok := w.tryAcquire(); ok {
		t.Fatal("acquisition exceeded reloaded concurrency")
	}
}

func TestScopeUsageUsesJobWorkspace(t *testing.T) {
	fx := newWorkerFixture(t)
	ctx := context.Background()
	ws, err := fx.sessions.EnsureWorkspace(ctx, fx.root)
	if err != nil {
		t.Fatal(err)
	}
	w := newWorker(t, fx, &staticProvider{}, config.AutonomousJobsConfig{})
	scoped := w.scopeUsage(ctx, jobs.Job{WorkspacePath: fx.root, AssignedSessionID: "sess-job"})
	got := usage.ScopeFrom(scoped)
	if got.WorkspaceID != ws.ID || got.SessionID != "sess-job" {
		t.Fatalf("scope=%+v, want workspace %s session sess-job", got, ws.ID)
	}
}
