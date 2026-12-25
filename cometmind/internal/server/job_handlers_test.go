package server

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/Cometline/cometline/cometmind/internal/config"
	"github.com/Cometline/cometline/cometmind/internal/jobs"
	"github.com/Cometline/cometline/cometmind/internal/runstate"
	"github.com/Cometline/cometline/cometmind/internal/session"
	"github.com/Cometline/cometline/cometmind/internal/sqlite"
)

func TestSpaceJobListHidesAnotherSpacesJob(t *testing.T) {
	ctx := context.Background()
	sqlDB, err := sqlite.Open(ctx, ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer sqlDB.Close()

	engine, err := New(Deps{
		Config:    config.Defaults(),
		Sessions:  session.New(sqlDB),
		Jobs:      jobs.NewService(sqlDB, nil, nil),
		Runs:      NewRunManager(runstate.New(sqlDB)),
		NewRunner: func(session.Session, string, session.AgentMode) (Runner, error) { return nil, nil },
	})
	if err != nil {
		t.Fatal(err)
	}

	createBody := `{"description":"souma only","persona_id":"souma"}`
	req := httptest.NewRequest(http.MethodPost, "/api/v1/jobs", bytes.NewBufferString(createBody))
	req.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	engine.ServeHTTP(w, req)
	if w.Code != http.StatusCreated {
		t.Fatalf("create status=%d body=%s", w.Code, w.Body.String())
	}
	var created struct {
		ID          string `json:"id"`
		Description string `json:"description"`
		PersonaID   string `json:"persona_id"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &created); err != nil {
		t.Fatal(err)
	}
	if created.PersonaID != "souma" || created.Description != "souma only" {
		t.Fatalf("created = %+v, want souma job", created)
	}

	req = httptest.NewRequest(http.MethodGet, "/api/v1/jobs?persona_id=minako", nil)
	w = httptest.NewRecorder()
	engine.ServeHTTP(w, req)
	if w.Code != http.StatusOK {
		t.Fatalf("list status=%d body=%s", w.Code, w.Body.String())
	}
	var listed struct {
		Jobs []struct {
			ID          string `json:"id"`
			Description string `json:"description"`
		} `json:"jobs"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &listed); err != nil {
		t.Fatal(err)
	}
	for _, item := range listed.Jobs {
		if item.ID == created.ID || item.Description == "souma only" {
			t.Fatalf("minako list included souma job %+v", listed.Jobs)
		}
	}
}

func TestJobHandlersCreateListClaim(t *testing.T) {
	ctx := context.Background()
	sqlDB, err := sqlite.Open(ctx, ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer sqlDB.Close()

	sessions := session.New(sqlDB)
	jobSvc := jobs.NewService(sqlDB, nil, nil)
	engine, err := New(Deps{
		Config:    config.Defaults(),
		Sessions:  sessions,
		Jobs:      jobSvc,
		Runs:      NewRunManager(runstate.New(sqlDB)),
		NewRunner: func(session.Session, string, session.AgentMode) (Runner, error) { return nil, nil },
	})
	if err != nil {
		t.Fatal(err)
	}

	createBody := `{"description":"fix tests","definition_of_done":"green"}`
	req := httptest.NewRequest(http.MethodPost, "/api/v1/jobs", bytes.NewBufferString(createBody))
	req.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	engine.ServeHTTP(w, req)
	if w.Code != http.StatusCreated {
		t.Fatalf("create status=%d body=%s", w.Code, w.Body.String())
	}
	var created struct {
		ID string `json:"id"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &created); err != nil {
		t.Fatal(err)
	}

	req = httptest.NewRequest(http.MethodGet, "/api/v1/jobs?ready_only=true", nil)
	w = httptest.NewRecorder()
	engine.ServeHTTP(w, req)
	if w.Code != http.StatusOK {
		t.Fatalf("list status=%d", w.Code)
	}

	claimBody := `{"session_id":"sess-1"}`
	req = httptest.NewRequest(http.MethodPut, "/api/v1/jobs/"+created.ID+"/lease", bytes.NewBufferString(claimBody))
	req.Header.Set("Content-Type", "application/json")
	w = httptest.NewRecorder()
	engine.ServeHTTP(w, req)
	if w.Code != http.StatusOK {
		t.Fatalf("claim status=%d body=%s", w.Code, w.Body.String())
	}
}

func TestJobHandlersArchiveCompletedJob(t *testing.T) {
	ctx := context.Background()
	sqlDB, err := sqlite.Open(ctx, ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer sqlDB.Close()

	sessions := session.New(sqlDB)
	jobSvc := jobs.NewService(sqlDB, nil, nil)
	engine, err := New(Deps{
		Config:    config.Defaults(),
		Sessions:  sessions,
		Jobs:      jobSvc,
		Runs:      NewRunManager(runstate.New(sqlDB)),
		NewRunner: func(session.Session, string, session.AgentMode) (Runner, error) { return nil, nil },
	})
	if err != nil {
		t.Fatal(err)
	}

	job, err := jobSvc.Create(ctx, jobs.CreateInput{Description: "archive through api"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := jobSvc.Claim(ctx, job.ID, "sess-1"); err != nil {
		t.Fatal(err)
	}
	if _, err := jobSvc.Complete(ctx, job.ID, "sess-1", "done"); err != nil {
		t.Fatal(err)
	}

	req := httptest.NewRequest(http.MethodPut, "/api/v1/jobs/"+job.ID+"/archive", nil)
	w := httptest.NewRecorder()
	engine.ServeHTTP(w, req)
	if w.Code != http.StatusOK {
		t.Fatalf("archive status=%d body=%s", w.Code, w.Body.String())
	}
	var archived struct {
		ArchivedAt *int64 `json:"archived_at"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &archived); err != nil {
		t.Fatal(err)
	}
	if archived.ArchivedAt == nil {
		t.Fatalf("archived_at nil body=%s", w.Body.String())
	}

	req = httptest.NewRequest(http.MethodDelete, "/api/v1/jobs/"+job.ID+"/archive", nil)
	w = httptest.NewRecorder()
	engine.ServeHTTP(w, req)
	if w.Code != http.StatusOK {
		t.Fatalf("unarchive status=%d body=%s", w.Code, w.Body.String())
	}
}

func TestJobHandlersRetryBlockedJob(t *testing.T) {
	ctx := context.Background()
	sqlDB, err := sqlite.Open(ctx, ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer sqlDB.Close()

	sessions := session.New(sqlDB)
	jobSvc := jobs.NewService(sqlDB, func() jobs.Settings {
		settings := jobs.DefaultSettings()
		settings.MaxConsecutiveFailures = 1
		return settings
	}, nil)
	engine, err := New(Deps{
		Config:    config.Defaults(),
		Sessions:  sessions,
		Jobs:      jobSvc,
		Runs:      NewRunManager(runstate.New(sqlDB)),
		NewRunner: func(session.Session, string, session.AgentMode) (Runner, error) { return nil, nil },
	})
	if err != nil {
		t.Fatal(err)
	}

	job, err := jobSvc.Create(ctx, jobs.CreateInput{Description: "retry through api"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := jobSvc.Claim(ctx, job.ID, "sess-1"); err != nil {
		t.Fatal(err)
	}
	if _, err := jobSvc.ReleaseWithClass(ctx, job.ID, "sess-1", "worker failed", jobs.FailureWorkerError); err != nil {
		t.Fatal(err)
	}

	req := httptest.NewRequest(http.MethodPost, "/api/v1/jobs/"+job.ID+"/retry-runs", nil)
	w := httptest.NewRecorder()
	engine.ServeHTTP(w, req)
	if w.Code != http.StatusOK {
		t.Fatalf("retry status=%d body=%s", w.Code, w.Body.String())
	}
	var retried struct {
		Status       string `json:"status"`
		FailureCount int64  `json:"failure_count"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &retried); err != nil {
		t.Fatal(err)
	}
	if retried.Status != jobs.StatusTodo || retried.FailureCount != 0 {
		t.Fatalf("retried=%+v", retried)
	}
}
