package scheduler

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/Cometline/cometline/cometmind/internal/db"
	"github.com/Cometline/cometline/cometmind/internal/id"
	"github.com/Cometline/cometline/cometmind/internal/jobs"
	"github.com/robfig/cron/v3"
)

var (
	ErrNotFound     = errors.New("scheduled job not found")
	ErrConflict     = errors.New("scheduled job conflict")
	ErrInvalidInput = errors.New("invalid scheduled job")
	ErrDisabled     = errors.New("scheduled job is disabled")
)

type Service struct {
	q *db.Queries
}

func NewService(conn *sql.DB) *Service {
	return &Service{q: db.New(conn)}
}

func nowMillis() int64 {
	return time.Now().UnixMilli()
}

func nullInt64Ptr(v sql.NullInt64) *int64 {
	if !v.Valid {
		return nil
	}
	n := v.Int64
	return &n
}

func nullStringVal(v sql.NullString) string {
	if !v.Valid {
		return ""
	}
	return v.String
}

func optionalNullString(v string) sql.NullString {
	v = strings.TrimSpace(v)
	if v == "" {
		return sql.NullString{}
	}
	return sql.NullString{String: v, Valid: true}
}

func scheduledJobFromRow(row db.ScheduledJob) ScheduledJob {
	return ScheduledJob{
		ID:               row.ID,
		Description:      row.Description,
		DefinitionOfDone: row.DefinitionOfDone,
		WorkspacePath:    nullStringVal(row.WorkspacePath),
		CreatedBy:        row.CreatedBy,
		SourceSessionID:  nullStringVal(row.SourceSessionID),
		SourcePlatform:   row.SourcePlatform,
		SourceChannelID:  nullStringVal(row.SourceChannelID),
		CronExpr:         nullStringVal(row.CronExpr),
		RunAt:            nullInt64Ptr(row.RunAt),
		NextRunAt:        row.NextRunAt,
		LastRunAt:        nullInt64Ptr(row.LastRunAt),
		Enabled:          row.Enabled != 0,
		PersonaID:        spacePersonaID(row.PersonaID),
		CreatedAt:        row.CreatedAt,
		UpdatedAt:        row.UpdatedAt,
	}
}

func validateSchedule(description, cronExpr string, runAt int64) error {
	if strings.TrimSpace(description) == "" {
		return fmt.Errorf("%w: description is required", ErrInvalidInput)
	}
	cronExpr = strings.TrimSpace(cronExpr)
	if cronExpr != "" && runAt > 0 {
		return fmt.Errorf("%w: provide either cron_expr or run_at, not both", ErrInvalidInput)
	}
	if cronExpr == "" && runAt <= 0 {
		return fmt.Errorf("%w: either cron_expr or run_at is required", ErrInvalidInput)
	}
	if cronExpr != "" {
		if _, err := cron.ParseStandard(cronExpr); err != nil {
			return fmt.Errorf("%w: invalid cron_expr: %w", ErrInvalidInput, err)
		}
	}
	return nil
}

func spacePersonaID(personaID string) string {
	personaID = strings.TrimSpace(personaID)
	if personaID == "" {
		return "minako"
	}
	return personaID
}

func nextCronRun(cronExpr string, from time.Time) (int64, error) {
	sched, err := cron.ParseStandard(cronExpr)
	if err != nil {
		return 0, fmt.Errorf("%w: invalid cron_expr: %w", ErrInvalidInput, err)
	}
	return sched.Next(from).UnixMilli(), nil
}

func validateCreatedBy(v string) error {
	switch v {
	case CreatedByUser, CreatedByAgent:
		return nil
	default:
		return fmt.Errorf("%w: created_by must be 'user' or 'agent'", ErrInvalidInput)
	}
}

func validateSourcePlatform(v string) error {
	switch v {
	case "", PlatformDesktop, PlatformDiscord:
		return nil
	default:
		return fmt.Errorf("%w: source_platform must be '', 'desktop', or 'discord'", ErrInvalidInput)
	}
}

func (s *Service) Create(ctx context.Context, in CreateInput) (ScheduledJob, error) {
	if err := validateSchedule(in.Description, in.CronExpr, in.RunAt); err != nil {
		return ScheduledJob{}, err
	}
	createdBy := strings.TrimSpace(in.CreatedBy)
	if createdBy == "" {
		createdBy = CreatedByUser
	}
	if err := validateCreatedBy(createdBy); err != nil {
		return ScheduledJob{}, err
	}
	sourcePlatform := strings.TrimSpace(in.SourcePlatform)
	if err := validateSourcePlatform(sourcePlatform); err != nil {
		return ScheduledJob{}, err
	}
	cronExpr := strings.TrimSpace(in.CronExpr)
	var runAtVal sql.NullInt64
	var nextRunAt int64
	if cronExpr != "" {
		nr, err := nextCronRun(cronExpr, time.Now())
		if err != nil {
			return ScheduledJob{}, err
		}
		nextRunAt = nr
	} else {
		runAtVal = sql.NullInt64{Int64: in.RunAt, Valid: true}
		nextRunAt = in.RunAt
	}
	ts := nowMillis()
	scheduleID := id.New()
	if err := s.q.InsertScheduledJob(ctx, db.InsertScheduledJobParams{
		ID:               scheduleID,
		Description:      strings.TrimSpace(in.Description),
		DefinitionOfDone: strings.TrimSpace(in.DefinitionOfDone),
		WorkspacePath:    optionalNullString(in.WorkspacePath),
		CreatedBy:        createdBy,
		SourceSessionID:  optionalNullString(in.SourceSessionID),
		SourcePlatform:   sourcePlatform,
		SourceChannelID:  optionalNullString(in.SourceChannelID),
		CronExpr:         optionalNullString(cronExpr),
		RunAt:            runAtVal,
		NextRunAt:        nextRunAt,
		LastRunAt:        sql.NullInt64{},
		Enabled:          1,
		PersonaID:        spacePersonaID(in.PersonaID),
		CreatedAt:        ts,
		UpdatedAt:        ts,
	}); err != nil {
		return ScheduledJob{}, err
	}
	return s.Get(ctx, scheduleID)
}

func (s *Service) Get(ctx context.Context, scheduleID string) (ScheduledJob, error) {
	row, err := s.q.GetScheduledJob(ctx, scheduleID)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return ScheduledJob{}, ErrNotFound
		}
		return ScheduledJob{}, err
	}
	return scheduledJobFromRow(row), nil
}

// GetInSpace checks the immutable owner before exposing or changing a schedule.
func (s *Service) GetInSpace(ctx context.Context, scheduleID, personaID string) (ScheduledJob, error) {
	item, err := s.Get(ctx, scheduleID)
	if err == nil && item.PersonaID != spacePersonaID(personaID) {
		return ScheduledJob{}, ErrNotFound
	}
	return item, err
}

func (s *Service) List(ctx context.Context) ([]ScheduledJob, error) {
	return s.ListInSpace(ctx, "")
}

func (s *Service) ListInSpace(ctx context.Context, personaID string) ([]ScheduledJob, error) {
	rows, err := s.q.ListScheduledJobs(ctx, spacePersonaID(personaID))
	if err != nil {
		return nil, err
	}
	out := make([]ScheduledJob, 0, len(rows))
	for _, row := range rows {
		out = append(out, scheduledJobFromRow(row))
	}
	return out, nil
}

func (s *Service) Update(ctx context.Context, scheduleID string, in UpdateInput) (ScheduledJob, error) {
	if err := validateSchedule(in.Description, in.CronExpr, in.RunAt); err != nil {
		return ScheduledJob{}, err
	}
	enabled := int64(0)
	if in.Enabled {
		enabled = 1
	}
	cronExpr := strings.TrimSpace(in.CronExpr)
	var runAtVal sql.NullInt64
	var nextRunAt int64
	if cronExpr != "" {
		nr, err := nextCronRun(cronExpr, time.Now())
		if err != nil {
			return ScheduledJob{}, err
		}
		nextRunAt = nr
	} else {
		runAtVal = sql.NullInt64{Int64: in.RunAt, Valid: true}
		nextRunAt = in.RunAt
	}
	n, err := s.q.UpdateScheduledJob(ctx, db.UpdateScheduledJobParams{
		Description:      strings.TrimSpace(in.Description),
		DefinitionOfDone: strings.TrimSpace(in.DefinitionOfDone),
		WorkspacePath:    optionalNullString(in.WorkspacePath),
		CronExpr:         optionalNullString(cronExpr),
		RunAt:            runAtVal,
		NextRunAt:        nextRunAt,
		Enabled:          enabled,
		UpdatedAt:        nowMillis(),
		ID:               scheduleID,
	})
	if err != nil {
		return ScheduledJob{}, err
	}
	if n == 0 {
		return ScheduledJob{}, ErrNotFound
	}
	return s.Get(ctx, scheduleID)
}

func (s *Service) Delete(ctx context.Context, scheduleID string) error {
	n, err := s.q.DeleteScheduledJob(ctx, scheduleID)
	if err != nil {
		return err
	}
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

func (s *Service) DueNow(ctx context.Context, atMillis int64) ([]ScheduledJob, error) {
	if atMillis <= 0 {
		atMillis = nowMillis()
	}
	rows, err := s.q.ListDueScheduledJobs(ctx, atMillis)
	if err != nil {
		return nil, err
	}
	out := make([]ScheduledJob, 0, len(rows))
	for _, row := range rows {
		out = append(out, scheduledJobFromRow(row))
	}
	return out, nil
}

func (s *Service) MarkFired(ctx context.Context, scheduleID string, firedAt int64) error {
	if firedAt <= 0 {
		firedAt = nowMillis()
	}
	n, err := s.q.MarkScheduledJobFired(ctx, db.MarkScheduledJobFiredParams{
		LastRunAt: sql.NullInt64{Int64: firedAt, Valid: true},
		UpdatedAt: firedAt,
		ID:        scheduleID,
	})
	if err != nil {
		return err
	}
	if n == 0 {
		return ErrConflict
	}
	return nil
}

func (s *Service) AdvanceRecurring(ctx context.Context, scheduleID string, firedAt, nextRunAt int64) error {
	if firedAt <= 0 {
		firedAt = nowMillis()
	}
	n, err := s.q.AdvanceScheduledJob(ctx, db.AdvanceScheduledJobParams{
		LastRunAt: sql.NullInt64{Int64: firedAt, Valid: true},
		NextRunAt: nextRunAt,
		UpdatedAt: firedAt,
		ID:        scheduleID,
	})
	if err != nil {
		return err
	}
	if n == 0 {
		return ErrConflict
	}
	return nil
}

func (item ScheduledJob) jobInput() jobs.CreateInput {
	return jobs.CreateInput{
		Description:      item.Description,
		DefinitionOfDone: item.DefinitionOfDone,
		WorkspacePath:    item.WorkspacePath,
		CreatedBy:        item.CreatedBy,
		SourceSessionID:  item.SourceSessionID,
		SourcePlatform:   item.SourcePlatform,
		SourceChannelID:  item.SourceChannelID,
		ScheduledJobID:   item.ID,
		PersonaID:        item.PersonaID,
	}
}

// MaterializeDue creates a job for each due schedule, skipping any schedule
// that already has an outstanding (todo/ongoing/blocked) job so a recurring
// schedule never accumulates more than one open job at a time. A skipped
// schedule's state is left untouched (next_run_at is not advanced, one-shot
// is not marked fired), so it stays "due" and is picked up again on the very
// next tick once its outstanding job clears — the schedule effectively waits
// rather than silently dropping the occurrence.
//
// The job is created BEFORE the schedule's fire-state is advanced (the
// reverse of a naive implementation) so that if job creation fails, the
// schedule is left due and simply retried on the next tick instead of
// silently losing that firing (the schedule's next_run_at/enabled would
// otherwise have already moved on with no job ever created for it).
func (s *Service) MaterializeDue(ctx context.Context, jobSvc *jobs.Service, atMillis int64) (int, error) {
	if jobSvc == nil {
		return 0, fmt.Errorf("jobs service is required")
	}
	if atMillis <= 0 {
		atMillis = nowMillis()
	}
	due, err := s.DueNow(ctx, atMillis)
	if err != nil {
		return 0, err
	}
	created := 0
	for _, item := range due {
		hasOpen, err := jobSvc.HasOpenJobForScheduledJob(ctx, item.ID)
		if err != nil {
			return created, err
		}
		if hasOpen && !missedWhileOffline(item, atMillis) {
			// A recent firing is still open. Leave it due so the same
			// occurrence is not queued twice while the app is running.
			continue
		}
		if hasOpen {
			// The previous occurrence was missed while the app was off, and
			// its job never finished. Clear it so this startup catch-up can
			// queue the occurrence the user actually expects.
			if err := jobSvc.ClearOpenJobsForScheduledJob(ctx, item.ID); err != nil {
				return created, err
			}
		}

		if _, err := jobSvc.Create(ctx, item.jobInput()); err != nil {
			return created, err
		}
		created++

		if item.CronExpr != "" {
			nextRun, err := nextCronRun(item.CronExpr, time.UnixMilli(atMillis))
			if err != nil {
				return created, err
			}
			if err := s.AdvanceRecurring(ctx, item.ID, atMillis, nextRun); err != nil && !errors.Is(err, ErrConflict) {
				return created, err
			}
		} else {
			if err := s.MarkFired(ctx, item.ID, atMillis); err != nil && !errors.Is(err, ErrConflict) {
				return created, err
			}
		}
	}
	return created, nil
}

// missedWhileOffline reports that a due schedule's stored next run is older
// than one poll interval. That is the local-app case: the machine was off, so
// the tick that should have fired never ran. A firing that is only a few
// seconds late is still the same occurrence and must not clear an open job.
func missedWhileOffline(item ScheduledJob, atMillis int64) bool {
	const pollGrace = int64(time.Minute / time.Millisecond)
	return item.NextRunAt > 0 && item.NextRunAt+pollGrace < atMillis
}

// RunNow materializes one enabled schedule immediately. An outstanding job
// from a previous firing is cleared first, otherwise the schedule stays due
// and overdue forever. Recurring schedules then advance to their next cron
// time; one-shot schedules are marked fired.
func (s *Service) RunNow(ctx context.Context, jobSvc *jobs.Service, scheduleID string) (ScheduledJob, error) {
	if jobSvc == nil {
		return ScheduledJob{}, fmt.Errorf("jobs service is required")
	}
	item, err := s.Get(ctx, scheduleID)
	if err != nil {
		return ScheduledJob{}, err
	}
	if !item.Enabled {
		return ScheduledJob{}, fmt.Errorf("%w", ErrDisabled)
	}
	if err := jobSvc.ClearOpenJobsForScheduledJob(ctx, item.ID); err != nil {
		return ScheduledJob{}, err
	}
	atMillis := nowMillis()
	if _, err := jobSvc.Create(ctx, item.jobInput()); err != nil {
		return ScheduledJob{}, err
	}
	if item.CronExpr != "" {
		// A stuck overdue next_run_at can be later than one cron step from now.
		// Keep whichever future slot is later so Run now never moves the
		// schedule backward.
		nextRun, err := nextCronRun(item.CronExpr, time.UnixMilli(atMillis))
		if err != nil {
			return ScheduledJob{}, err
		}
		if item.NextRunAt > atMillis && item.NextRunAt > nextRun {
			nextRun = item.NextRunAt
		}
		if err := s.AdvanceRecurring(ctx, item.ID, atMillis, nextRun); err != nil && !errors.Is(err, ErrConflict) {
			return ScheduledJob{}, err
		}
	} else if err := s.MarkFired(ctx, item.ID, atMillis); err != nil && !errors.Is(err, ErrConflict) {
		return ScheduledJob{}, err
	}
	return s.Get(ctx, item.ID)
}
