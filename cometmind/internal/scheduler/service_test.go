package scheduler

import (
	"context"
	"errors"
	"path/filepath"
	"testing"
	"time"

	"github.com/Cometline/cometline/cometmind/internal/db"
	"github.com/Cometline/cometline/cometmind/internal/jobs"
	"github.com/Cometline/cometline/cometmind/internal/sqlite"
)

func newSchedulerTestServices(t *testing.T) (*Service, *jobs.Service) {
	t.Helper()
	ctx := context.Background()
	conn, err := sqlite.Open(ctx, ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = conn.Close() })
	return NewService(conn), jobs.NewService(conn, nil, nil)
}

func TestEachFiringPreservesScheduleOwner(t *testing.T) {
	ctx := t.Context()
	svc, queue := newSchedulerTestServices(t)
	for _, name := range []string{"due", "manual"} {
		item, err := svc.Create(ctx, CreateInput{Description: name, PersonaID: "souma", RunAt: 1})
		if err != nil {
			t.Fatal(err)
		}
		if name == "manual" {
			_, err = svc.RunNow(ctx, queue, item.ID)
		} else {
			_, err = svc.MaterializeDue(ctx, queue, 2)
		}
		if err != nil {
			t.Fatal(err)
		}
	}
	items, err := queue.List(ctx, jobs.ListFilter{PersonaID: "souma"})
	if err != nil || len(items) != 2 {
		t.Fatalf("owner's jobs = %+v, err = %v", items, err)
	}
}

func TestCreateListAndUpdateOneShotSchedule(t *testing.T) {
	ctx := context.Background()
	svc, _ := newSchedulerTestServices(t)
	runAt := int64(2_000_000)

	created, err := svc.Create(ctx, CreateInput{
		Description:      "write report",
		DefinitionOfDone: "report committed",
		WorkspacePath:    "/tmp/workspace",
		RunAt:            runAt,
	})
	if err != nil {
		t.Fatal(err)
	}
	if created.ID == "" || created.Description != "write report" || created.NextRunAt != runAt || !created.Enabled {
		t.Fatalf("created=%+v", created)
	}
	if created.RunAt == nil || *created.RunAt != runAt {
		t.Fatalf("run_at=%v", created.RunAt)
	}

	items, err := svc.List(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if len(items) != 1 || items[0].ID != created.ID {
		t.Fatalf("items=%+v", items)
	}

	updated, err := svc.Update(ctx, created.ID, UpdateInput{
		Description:      "write better report",
		DefinitionOfDone: "better report committed",
		WorkspacePath:    "/tmp/workspace",
		RunAt:            runAt + 1000,
		Enabled:          false,
	})
	if err != nil {
		t.Fatal(err)
	}
	if updated.Description != "write better report" || updated.Enabled || updated.NextRunAt != runAt+1000 {
		t.Fatalf("updated=%+v", updated)
	}
}

func TestUpdateScheduleCanSwitchBetweenOneShotAndCron(t *testing.T) {
	ctx := context.Background()
	svc, _ := newSchedulerTestServices(t)

	created, err := svc.Create(ctx, CreateInput{Description: "switch schedule", RunAt: 2_000_000})
	if err != nil {
		t.Fatal(err)
	}
	cron, err := svc.Update(ctx, created.ID, UpdateInput{
		Description: "switch schedule",
		CronExpr:    "30 8 * * 1",
		Enabled:     true,
	})
	if err != nil {
		t.Fatal(err)
	}
	if cron.CronExpr != "30 8 * * 1" || cron.RunAt != nil || !cron.Enabled {
		t.Fatalf("cron update=%+v", cron)
	}

	oneShot, err := svc.Update(ctx, created.ID, UpdateInput{
		Description: "switch schedule",
		RunAt:       3_000_000,
		Enabled:     true,
	})
	if err != nil {
		t.Fatal(err)
	}
	if oneShot.CronExpr != "" || oneShot.RunAt == nil || *oneShot.RunAt != 3_000_000 || oneShot.NextRunAt != 3_000_000 {
		t.Fatalf("one-shot update=%+v", oneShot)
	}
}

func TestScheduledJobsPersistAcrossSQLiteReopen(t *testing.T) {
	ctx := context.Background()
	dbPath := filepath.Join(t.TempDir(), "cometmind.db")
	conn, err := sqlite.Open(ctx, dbPath)
	if err != nil {
		t.Fatal(err)
	}
	created, err := NewService(conn).Create(ctx, CreateInput{
		Description: "persist scheduled job",
		RunAt:       2_000_000,
	})
	if err != nil {
		_ = conn.Close()
		t.Fatal(err)
	}
	if err := conn.Close(); err != nil {
		t.Fatal(err)
	}

	reopened, err := sqlite.Open(ctx, dbPath)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = reopened.Close() })
	items, err := NewService(reopened).List(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if len(items) != 1 || items[0].ID != created.ID || items[0].Description != created.Description {
		t.Fatalf("items after reopen=%+v, created=%+v", items, created)
	}
}

func TestMaterializeDueCreatesJobAndDisablesSchedule(t *testing.T) {
	ctx := context.Background()
	svc, jobSvc := newSchedulerTestServices(t)

	created, err := svc.Create(ctx, CreateInput{
		Description:      "run delayed task",
		DefinitionOfDone: "task complete",
		WorkspacePath:    "/tmp/project",
		CreatedBy:        CreatedByAgent,
		SourceSessionID:  "sess-1",
		SourcePlatform:   PlatformDesktop,
		SourceChannelID:  "chan-1",
		RunAt:            1000,
	})
	if err != nil {
		t.Fatal(err)
	}

	due, err := svc.DueNow(ctx, 999)
	if err != nil {
		t.Fatal(err)
	}
	if len(due) != 0 {
		t.Fatalf("due before run_at=%+v", due)
	}

	count, err := svc.MaterializeDue(ctx, jobSvc, 1000)
	if err != nil {
		t.Fatal(err)
	}
	if count != 1 {
		t.Fatalf("count=%d", count)
	}

	fired, err := svc.Get(ctx, created.ID)
	if err != nil {
		t.Fatal(err)
	}
	if fired.Enabled || fired.LastRunAt == nil || *fired.LastRunAt != 1000 {
		t.Fatalf("fired=%+v", fired)
	}

	jobsList, err := jobSvc.List(ctx, jobs.ListFilter{})
	if err != nil {
		t.Fatal(err)
	}
	if len(jobsList) != 1 {
		t.Fatalf("jobs=%+v", jobsList)
	}
	job := jobsList[0]
	if job.Description != "run delayed task" || job.DefinitionOfDone != "task complete" || job.WorkspacePath != "/tmp/project" {
		t.Fatalf("job=%+v", job)
	}
	if job.CreatedBy != CreatedByAgent || job.SourceSessionID != "sess-1" || job.SourcePlatform != PlatformDesktop || job.SourceChannelID != "chan-1" {
		t.Fatalf("job metadata=%+v", job)
	}

	count, err = svc.MaterializeDue(ctx, jobSvc, 1000)
	if err != nil {
		t.Fatal(err)
	}
	if count != 0 {
		t.Fatalf("second count=%d", count)
	}
}

func TestCreateRejectsBothCronAndRunAt(t *testing.T) {
	ctx := context.Background()
	svc, _ := newSchedulerTestServices(t)
	if _, err := svc.Create(ctx, CreateInput{Description: "d", CronExpr: "* * * * *", RunAt: 1000}); !errors.Is(err, ErrInvalidInput) {
		t.Fatalf("expected ErrInvalidInput, got %v", err)
	}
}

func TestCreateRequiresCronOrRunAt(t *testing.T) {
	ctx := context.Background()
	svc, _ := newSchedulerTestServices(t)
	if _, err := svc.Create(ctx, CreateInput{Description: "d"}); !errors.Is(err, ErrInvalidInput) {
		t.Fatalf("expected ErrInvalidInput, got %v", err)
	}
}

func TestRecurringScheduleAdvancesAfterMaterialize(t *testing.T) {
	ctx := context.Background()
	svc, jobSvc := newSchedulerTestServices(t)

	created, err := svc.Create(ctx, CreateInput{
		Description: "weekly report",
		CronExpr:    "0 0 * * 0",
	})
	if err != nil {
		t.Fatal(err)
	}
	if !created.Enabled {
		t.Fatal("recurring schedule should be enabled")
	}
	if created.CronExpr != "0 0 * * 0" {
		t.Fatalf("cron_expr=%s", created.CronExpr)
	}

	count, err := svc.MaterializeDue(ctx, jobSvc, created.NextRunAt)
	if err != nil {
		t.Fatal(err)
	}
	if count != 1 {
		t.Fatalf("count=%d", count)
	}

	after, err := svc.Get(ctx, created.ID)
	if err != nil {
		t.Fatal(err)
	}
	if !after.Enabled {
		t.Fatal("recurring schedule should remain enabled after firing")
	}
	if after.NextRunAt <= created.NextRunAt {
		t.Fatal("next_run_at should advance after firing")
	}
	if after.LastRunAt == nil {
		t.Fatal("last_run_at should be set after firing")
	}

	jobs, err := jobSvc.List(ctx, jobs.ListFilter{})
	if err != nil {
		t.Fatal(err)
	}
	if len(jobs) != 1 {
		t.Fatalf("expected 1 materialized job, got %d", len(jobs))
	}
	if jobs[0].Description != "weekly report" {
		t.Fatalf("job description=%s", jobs[0].Description)
	}
}

// TestRecurringScheduleDoesNotDuplicateJobWhileOutstanding guards against a
// regression where a recurring schedule that fires again before its
// previous job is claimed/completed would materialize a second, duplicate
// todo job. The schedule's own next_run_at must not advance either, so it
// stays "due" and is retried on subsequent ticks until the outstanding job
// clears.
func TestRecurringScheduleDoesNotDuplicateJobWhileOutstanding(t *testing.T) {
	ctx := context.Background()
	svc, jobSvc := newSchedulerTestServices(t)

	created, err := svc.Create(ctx, CreateInput{
		Description: "hourly digest",
		CronExpr:    "0 * * * *",
	})
	if err != nil {
		t.Fatal(err)
	}

	// First firing materializes exactly one job and links it to the schedule.
	count, err := svc.MaterializeDue(ctx, jobSvc, created.NextRunAt)
	if err != nil {
		t.Fatal(err)
	}
	if count != 1 {
		t.Fatalf("first materialize count=%d want 1", count)
	}
	afterFirst, err := svc.Get(ctx, created.ID)
	if err != nil {
		t.Fatal(err)
	}
	jobsList, err := jobSvc.List(ctx, jobs.ListFilter{})
	if err != nil {
		t.Fatal(err)
	}
	if len(jobsList) != 1 {
		t.Fatalf("jobs after first materialize=%+v", jobsList)
	}
	if jobsList[0].ScheduledJobID != created.ID {
		t.Fatalf("job.ScheduledJobID=%q want %q", jobsList[0].ScheduledJobID, created.ID)
	}
	firstJobID := jobsList[0].ID

	// A later tick (the schedule's own next natural firing) must NOT create
	// a second job while the first one is still todo/ongoing/blocked, and
	// must leave the schedule's fire-state untouched so it stays due.
	count, err = svc.MaterializeDue(ctx, jobSvc, afterFirst.NextRunAt)
	if err != nil {
		t.Fatal(err)
	}
	if count != 0 {
		t.Fatalf("second materialize count=%d want 0 (outstanding job should block re-materialization)", count)
	}
	afterSecondAttempt, err := svc.Get(ctx, created.ID)
	if err != nil {
		t.Fatal(err)
	}
	if afterSecondAttempt.NextRunAt != afterFirst.NextRunAt {
		t.Fatalf("next_run_at advanced despite outstanding job: before=%d after=%d", afterFirst.NextRunAt, afterSecondAttempt.NextRunAt)
	}
	jobsList, err = jobSvc.List(ctx, jobs.ListFilter{})
	if err != nil {
		t.Fatal(err)
	}
	if len(jobsList) != 1 {
		t.Fatalf("expected still exactly 1 job, got %+v", jobsList)
	}

	// Once the outstanding job resolves (completed here), the schedule is
	// free to materialize a new job on the next due tick.
	if _, err := jobSvc.Claim(ctx, firstJobID, "sess-digest"); err != nil {
		t.Fatal(err)
	}
	if _, err := jobSvc.Complete(ctx, firstJobID, "sess-digest", "done"); err != nil {
		t.Fatal(err)
	}
	count, err = svc.MaterializeDue(ctx, jobSvc, afterFirst.NextRunAt)
	if err != nil {
		t.Fatal(err)
	}
	if count != 1 {
		t.Fatalf("materialize after completion count=%d want 1", count)
	}
	jobsList, err = jobSvc.List(ctx, jobs.ListFilter{Status: jobs.StatusTodo})
	if err != nil {
		t.Fatal(err)
	}
	if len(jobsList) != 1 {
		t.Fatalf("expected exactly 1 new todo job after previous completed, got %+v", jobsList)
	}
	if jobsList[0].ID == firstJobID {
		t.Fatal("expected a newly materialized job, not the completed one")
	}
	if jobsList[0].ScheduledJobID != created.ID {
		t.Fatalf("new job.ScheduledJobID=%q want %q", jobsList[0].ScheduledJobID, created.ID)
	}
}

func TestMaterializeDueCatchesMissedOccurrenceAfterOffline(t *testing.T) {
	ctx := context.Background()
	svc, jobSvc := newSchedulerTestServices(t)
	created, err := svc.Create(ctx, CreateInput{
		Description: "weekly harvest",
		CronExpr:    "0 9 * * 6",
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.MaterializeDue(ctx, jobSvc, created.NextRunAt); err != nil {
		t.Fatal(err)
	}
	// The app was closed across the following occurrence, leaving that next
	// run in the past and the previous job unfinished.
	stuckAt := time.Now().Add(-2 * time.Hour).UnixMilli()
	if err := svc.q.SetScheduledJobNextRunForTest(ctx, db.SetScheduledJobNextRunForTestParams{
		NextRunAt: stuckAt,
		ID:        created.ID,
	}); err != nil {
		t.Fatal(err)
	}
	count, err := svc.MaterializeDue(ctx, jobSvc, time.Now().UnixMilli())
	if err != nil {
		t.Fatal(err)
	}
	if count != 1 {
		t.Fatalf("catch-up count=%d want 1", count)
	}
	after, err := svc.Get(ctx, created.ID)
	if err != nil {
		t.Fatal(err)
	}
	if after.NextRunAt <= time.Now().UnixMilli() {
		t.Fatalf("next_run_at=%d want a future slot", after.NextRunAt)
	}
	open, err := jobSvc.List(ctx, jobs.ListFilter{Status: jobs.StatusTodo})
	if err != nil {
		t.Fatal(err)
	}
	if len(open) != 1 {
		t.Fatalf("expected the stale job cleared and one fresh todo, got %+v", open)
	}
}

func TestMaterializeDueKeepsRecentOpenJob(t *testing.T) {
	ctx := context.Background()
	svc, jobSvc := newSchedulerTestServices(t)
	created, err := svc.Create(ctx, CreateInput{
		Description: "hourly digest",
		CronExpr:    "0 * * * *",
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.MaterializeDue(ctx, jobSvc, created.NextRunAt); err != nil {
		t.Fatal(err)
	}
	count, err := svc.MaterializeDue(ctx, jobSvc, created.NextRunAt+5_000)
	if err != nil {
		t.Fatal(err)
	}
	if count != 0 {
		t.Fatalf("recent open job should block a second materialize, count=%d", count)
	}
}

func TestRunNowClearsOutstandingJobAndAdvances(t *testing.T) {
	ctx := context.Background()
	svc, jobSvc := newSchedulerTestServices(t)

	created, err := svc.Create(ctx, CreateInput{
		Description: "hourly digest",
		CronExpr:    "0 * * * *",
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.MaterializeDue(ctx, jobSvc, created.NextRunAt); err != nil {
		t.Fatal(err)
	}
	rerun, err := svc.RunNow(ctx, jobSvc, created.ID)
	if err != nil {
		t.Fatal(err)
	}
	if rerun.NextRunAt <= time.Now().UnixMilli() {
		t.Fatalf("next_run_at is not in the future: %d", rerun.NextRunAt)
	}
	if rerun.LastRunAt == nil {
		t.Fatal("last_run_at should be set")
	}
	open, err := jobSvc.List(ctx, jobs.ListFilter{Status: jobs.StatusTodo})
	if err != nil {
		t.Fatal(err)
	}
	if len(open) != 1 || open[0].ScheduledJobID != created.ID {
		t.Fatalf("expected one fresh todo job, got %+v", open)
	}
}

func TestRunNowRejectsDisabledSchedule(t *testing.T) {
	ctx := context.Background()
	svc, jobSvc := newSchedulerTestServices(t)
	created, err := svc.Create(ctx, CreateInput{Description: "later", RunAt: 3_000_000})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.Update(ctx, created.ID, UpdateInput{
		Description: created.Description,
		RunAt:       *created.RunAt,
		Enabled:     false,
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.RunNow(ctx, jobSvc, created.ID); !errors.Is(err, ErrDisabled) {
		t.Fatalf("expected ErrDisabled, got %v", err)
	}
}

func TestCreateRejectsInvalidEnums(t *testing.T) {
	ctx := context.Background()
	svc, _ := newSchedulerTestServices(t)
	if _, err := svc.Create(ctx, CreateInput{Description: "d", RunAt: 1000, CreatedBy: "bad"}); !errors.Is(err, ErrInvalidInput) {
		t.Fatalf("expected ErrInvalidInput for bad created_by, got %v", err)
	}
	if _, err := svc.Create(ctx, CreateInput{Description: "d", RunAt: 1000, SourcePlatform: "web"}); !errors.Is(err, ErrInvalidInput) {
		t.Fatalf("expected ErrInvalidInput for bad source_platform, got %v", err)
	}
}
