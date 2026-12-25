package jobs

import (
	"context"
	"database/sql"
	"encoding/json"
	"strings"
	"testing"

	"github.com/Cometline/cometline/cometmind/internal/db"
	"github.com/Cometline/cometline/cometmind/internal/jobs"
	"github.com/Cometline/cometline/cometmind/internal/scheduler"
	_ "modernc.org/sqlite"
)

func testJobsService(t *testing.T) *jobs.Service {
	t.Helper()
	conn, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	if err := db.EnsureSchema(context.Background(), conn); err != nil {
		t.Fatal(err)
	}
	return jobs.NewService(conn, nil, nil)
}

func TestRegisteredJobToolsEnforceSessionSpace(t *testing.T) {
	ctx := t.Context()
	queue, schedules := testJobsService(t), testSchedulerService(t)
	private, err := queue.Create(ctx, jobs.CreateInput{Description: "private"})
	if err != nil {
		t.Fatal(err)
	}
	schedule, err := schedules.Create(ctx, scheduler.CreateInput{Description: "private", RunAt: 1000})
	if err != nil {
		t.Fatal(err)
	}
	tools := map[string]Tool{}
	AddJobTools(func(tool Tool) { tools[tool.Spec().Name] = tool }, JobsDeps{
		Service: queue, Scheduler: schedules, SessionID: "session", PersonaID: "souma",
	})
	call := func(name, input string, ok bool) string {
		t.Helper()
		res, err := tools[name].Execute(ctx, json.RawMessage(input))
		if err != nil || res.OK != ok {
			t.Fatalf("%s = %+v, err = %v", name, res, err)
		}
		return res.Output
	}
	call("create_job", `{"description":"owned","persona_id":"minako"}`, true)
	call("create_scheduled_job", `{"description":"owned","run_at":1000}`, true)
	for _, name := range []string{"list_jobs", "list_scheduled_jobs"} {
		out := call(name, `{}`, true)
		if !strings.Contains(out, "owned") || strings.Contains(out, "private") {
			t.Fatalf("%s = %s", name, out)
		}
	}
	for _, name := range []string{"get_job", "update_job", "claim_job"} {
		call(name, `{"job_id":"`+private.ID+`","description":"overwritten"}`, false)
	}
	for _, name := range []string{"update_scheduled_job", "delete_scheduled_job"} {
		call(name, `{"scheduled_job_id":"`+schedule.ID+`","enabled":false}`, false)
	}
	items, err := queue.List(ctx, jobs.ListFilter{PersonaID: "souma"})
	if err != nil || len(items) != 1 {
		t.Fatalf("jobs = %+v, err = %v", items, err)
	}
	call("update_job", `{"job_id":"`+items[0].ID+`","description":"updated"}`, true)
	if out := call("get_job", `{"job_id":"`+items[0].ID+`"}`, true); !strings.Contains(out, "updated") {
		t.Fatalf("get_job = %s", out)
	}
}

func TestJobPromptIndexIncludesSessionWorkspace(t *testing.T) {
	idx := JobPromptIndex("/Users/me/project", "")
	if !strings.Contains(idx, "/Users/me/project") {
		t.Fatalf("expected session workspace in prompt index, got %q", idx)
	}
	if !strings.Contains(idx, "propose_job") {
		t.Fatalf("expected propose_job guidance, got %q", idx)
	}
}

func TestJobPromptIndexDiscordMentionsComponents(t *testing.T) {
	idx := JobPromptIndex("/tmp/ws", jobs.PlatformDiscord)
	if !strings.Contains(idx, "dropdown") {
		t.Fatalf("expected discord component guidance, got %q", idx)
	}
	if !strings.Contains(idx, "/create-job") {
		t.Fatalf("expected /create-job guidance, got %q", idx)
	}
}

func TestProposeJobReturnsAwaitingWorkspaceJSON(t *testing.T) {
	tool := proposeJobTool{deps: JobsDeps{SessionWorkspacePath: "/tmp/ws"}}
	input := json.RawMessage(`{"description":"Fix auth","definition_of_done":"Tests pass"}`)
	res, err := tool.Execute(context.Background(), input)
	if err != nil {
		t.Fatal(err)
	}
	if !res.OK {
		t.Fatalf("expected ok result, got %q", res.Output)
	}
	var payload map[string]string
	if err := json.Unmarshal([]byte(res.Output), &payload); err != nil {
		t.Fatal(err)
	}
	if payload["status"] != "awaiting_workspace" {
		t.Fatalf("status = %q", payload["status"])
	}
	if payload["description"] != "Fix auth" {
		t.Fatalf("description = %q", payload["description"])
	}
	if payload["definition_of_done"] != "Tests pass" {
		t.Fatalf("definition_of_done = %q", payload["definition_of_done"])
	}
	if payload["default_workspace"] != "/tmp/ws" {
		t.Fatalf("default_workspace = %q", payload["default_workspace"])
	}
}

func TestProposeJobRequiresDescription(t *testing.T) {
	tool := proposeJobTool{deps: JobsDeps{}}
	res, err := tool.Execute(context.Background(), json.RawMessage(`{"description":"  "}`))
	if err != nil {
		t.Fatal(err)
	}
	if res.OK {
		t.Fatal("expected failure for empty description")
	}
}

func TestCreateJobDefaultsWorkspacePath(t *testing.T) {
	svc := testJobsService(t)
	tool := createJobTool{deps: JobsDeps{
		Service:              svc,
		SessionID:            "sess-1",
		SessionWorkspacePath: "/default/ws",
		SourcePlatform:       jobs.PlatformDesktop,
	}}
	res, err := tool.Execute(context.Background(), json.RawMessage(`{"description":"Task"}`))
	if err != nil {
		t.Fatal(err)
	}
	if !res.OK {
		t.Fatalf("expected ok, got %q", res.Output)
	}
	created, err := svc.List(context.Background(), jobs.ListFilter{Status: jobs.StatusTodo})
	if err != nil {
		t.Fatal(err)
	}
	if len(created) != 1 {
		t.Fatalf("jobs=%d want 1", len(created))
	}
	if created[0].WorkspacePath != "/default/ws" {
		t.Fatalf("workspace_path=%q want /default/ws", created[0].WorkspacePath)
	}
}
