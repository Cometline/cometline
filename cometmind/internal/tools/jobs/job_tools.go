package jobs

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"

	"github.com/Cometline/cometline/cometmind/internal/jobs"
	"github.com/Cometline/cometline/cometmind/internal/scheduler"
)

// JobsDeps provides job queue and scheduled-job operations to agent tools.
type JobsDeps struct {
	Service              *jobs.Service
	Scheduler            *scheduler.Service
	SessionID            string
	PersonaID            string
	SessionWorkspacePath string
	SourcePlatform       string
	SourceChannelID      string
}

type listJobsTool struct{ deps JobsDeps }

func (listJobsTool) Spec() ToolSpec {
	return ToolSpec{
		Name:        "list_jobs",
		Description: "List jobs in this space. By default returns ready todo jobs.",
		Parameters: json.RawMessage(`{
			"type":"object",
			"properties":{
				"status":{"type":"string","enum":["todo","ongoing","done","blocked"],"description":"Filter by status"},
				"ready_only":{"type":"boolean","description":"When true, only return todo jobs ready to claim"}
			}
		}`),
	}
}

func (t listJobsTool) Execute(ctx context.Context, input json.RawMessage) (Result, error) {
	if t.deps.Service == nil {
		return Result{OK: false, Output: "jobs service unavailable"}, nil
	}
	var in struct {
		Status    string `json:"status"`
		ReadyOnly *bool  `json:"ready_only"`
	}
	_ = json.Unmarshal(input, &in)
	readyOnly := true
	if in.ReadyOnly != nil {
		readyOnly = *in.ReadyOnly
	}
	filter := jobs.ListFilter{Status: in.Status, ReadyOnly: readyOnly, PersonaID: t.deps.PersonaID}
	items, err := t.deps.Service.List(ctx, filter)
	if err != nil {
		return Result{OK: false, Output: err.Error()}, nil
	}
	if len(items) == 0 {
		return Result{OK: true, Output: "No jobs found."}, nil
	}
	var b strings.Builder
	for _, j := range items {
		fmt.Fprintf(&b, "- %s [status=%s] %s\n", j.ID, j.Status, j.Description)
		if j.DefinitionOfDone != "" {
			fmt.Fprintf(&b, "  DoD: %s\n", j.DefinitionOfDone)
		}
	}
	return Result{OK: true, Output: strings.TrimSpace(b.String())}, nil
}

type createJobTool struct {
	deps JobsDeps
}

func (createJobTool) Spec() ToolSpec {
	return ToolSpec{
		Name: "create_job",
		Description: "Create an immediate todo job in this space for soon or manual claim. " +
			"Do not use for delayed, tomorrow, or recurring work — use create_scheduled_job with cron_expr or run_at/run_at_iso instead. " +
			"Never put schedule/time/cron only in description or definition_of_done.",
		Parameters: json.RawMessage(`{
			"type":"object",
			"properties":{
				"description":{"type":"string"},
				"definition_of_done":{"type":"string"},
				"workspace_path":{"type":"string"}
			},
			"required":["description"]
		}`),
	}
}

func (t createJobTool) Execute(ctx context.Context, input json.RawMessage) (Result, error) {
	if t.deps.Service == nil {
		return Result{OK: false, Output: "jobs service unavailable"}, nil
	}
	var in struct {
		Description      string `json:"description"`
		DefinitionOfDone string `json:"definition_of_done"`
		WorkspacePath    string `json:"workspace_path"`
	}
	if err := json.Unmarshal(input, &in); err != nil {
		return Result{}, err
	}
	platform := strings.TrimSpace(t.deps.SourcePlatform)
	if platform == "" {
		platform = jobs.PlatformDesktop
	}
	workspacePath := strings.TrimSpace(in.WorkspacePath)
	if workspacePath == "" {
		workspacePath = strings.TrimSpace(t.deps.SessionWorkspacePath)
	}
	job, err := t.deps.Service.Create(ctx, jobs.CreateInput{
		Description:      in.Description,
		DefinitionOfDone: in.DefinitionOfDone,
		WorkspacePath:    workspacePath,
		CreatedBy:        jobs.CreatedByAgent,
		SourceSessionID:  t.deps.SessionID,
		PersonaID:        t.deps.PersonaID,
		SourcePlatform:   platform,
		SourceChannelID:  t.deps.SourceChannelID,
	})
	if err != nil {
		return Result{OK: false, Output: err.Error()}, nil
	}
	return Result{OK: true, Output: fmt.Sprintf("Created job %s", job.ID)}, nil
}

type claimJobTool struct{ deps JobsDeps }

func (claimJobTool) Spec() ToolSpec {
	return ToolSpec{
		Name:        "claim_job",
		Description: "Claim a todo job for the current session.",
		Parameters:  json.RawMessage(`{"type":"object","properties":{"job_id":{"type":"string"}},"required":["job_id"]}`),
	}
}

func (t claimJobTool) Execute(ctx context.Context, input json.RawMessage) (Result, error) {
	if t.deps.Service == nil || t.deps.SessionID == "" {
		return Result{OK: false, Output: "jobs service or session unavailable"}, nil
	}
	var in struct {
		JobID string `json:"job_id"`
	}
	if err := json.Unmarshal(input, &in); err != nil {
		return Result{}, err
	}
	jobID := strings.TrimSpace(in.JobID)
	if _, err := t.deps.Service.GetInSpace(ctx, jobID, t.deps.PersonaID); err != nil {
		return Result{OK: false, Output: err.Error()}, nil
	}
	job, err := t.deps.Service.Claim(ctx, jobID, t.deps.SessionID)
	if err != nil {
		return Result{OK: false, Output: err.Error()}, nil
	}
	_ = t.deps.Service.Heartbeat(ctx, job.ID, t.deps.SessionID)
	return Result{OK: true, Output: jobs.ExecutionPrompt(job)}, nil
}

type updateJobTool struct{ deps JobsDeps }

func (updateJobTool) Spec() ToolSpec {
	return ToolSpec{
		Name:        "update_job",
		Description: "Update a job. Todo jobs: description/DoD/workspace. Ongoing jobs: progress only. Call with progress after each meaningful milestone while working a claimed job.",
		Parameters: json.RawMessage(`{
			"type":"object",
			"properties":{
				"job_id":{"type":"string"},
				"description":{"type":"string"},
				"definition_of_done":{"type":"string"},
				"workspace_path":{"type":"string"},
				"progress":{"type":"string"}
			},
			"required":["job_id"]
		}`),
	}
}

func (t updateJobTool) Execute(ctx context.Context, input json.RawMessage) (Result, error) {
	if t.deps.Service == nil {
		return Result{OK: false, Output: "jobs service unavailable"}, nil
	}
	var in struct {
		JobID            string `json:"job_id"`
		Description      string `json:"description"`
		DefinitionOfDone string `json:"definition_of_done"`
		WorkspacePath    string `json:"workspace_path"`
		Progress         string `json:"progress"`
	}
	if err := json.Unmarshal(input, &in); err != nil {
		return Result{}, err
	}
	jobID := strings.TrimSpace(in.JobID)
	current, err := t.deps.Service.GetInSpace(ctx, jobID, t.deps.PersonaID)
	if err != nil {
		return Result{OK: false, Output: err.Error()}, nil
	}
	if in.Progress != "" {
		job, err := t.deps.Service.UpdateProgress(ctx, jobID, in.Progress, t.deps.SessionID)
		if err != nil {
			return Result{OK: false, Output: err.Error()}, nil
		}
		return Result{OK: true, Output: fmt.Sprintf("Updated progress for job %s", job.ID)}, nil
	}
	desc := current.Description
	if strings.TrimSpace(in.Description) != "" {
		desc = in.Description
	}
	dod := current.DefinitionOfDone
	if in.DefinitionOfDone != "" {
		dod = in.DefinitionOfDone
	}
	ws := current.WorkspacePath
	if in.WorkspacePath != "" {
		ws = in.WorkspacePath
	}
	job, err := t.deps.Service.UpdateTodo(ctx, jobID, jobs.UpdateTodoInput{
		Description:      desc,
		DefinitionOfDone: dod,
		WorkspacePath:    ws,
	}, t.deps.SessionID)
	if err != nil {
		return Result{OK: false, Output: err.Error()}, nil
	}
	return Result{OK: true, Output: fmt.Sprintf("Updated job %s", job.ID)}, nil
}

type completeJobTool struct{ deps JobsDeps }

func (completeJobTool) Spec() ToolSpec {
	return ToolSpec{
		Name:        "complete_job",
		Description: "Mark an ongoing job assigned to this session as done.",
		Parameters: json.RawMessage(`{
			"type":"object",
			"properties":{
				"job_id":{"type":"string"},
				"progress":{"type":"string"}
			},
			"required":["job_id"]
		}`),
	}
}

func (t completeJobTool) Execute(ctx context.Context, input json.RawMessage) (Result, error) {
	if t.deps.Service == nil || t.deps.SessionID == "" {
		return Result{OK: false, Output: "jobs service or session unavailable"}, nil
	}
	var in struct {
		JobID    string `json:"job_id"`
		Progress string `json:"progress"`
	}
	if err := json.Unmarshal(input, &in); err != nil {
		return Result{}, err
	}
	jobID := strings.TrimSpace(in.JobID)
	if _, err := t.deps.Service.GetInSpace(ctx, jobID, t.deps.PersonaID); err != nil {
		return Result{OK: false, Output: err.Error()}, nil
	}
	job, err := t.deps.Service.Complete(ctx, jobID, t.deps.SessionID, in.Progress)
	if err != nil {
		return Result{OK: false, Output: err.Error()}, nil
	}
	return Result{OK: true, Output: fmt.Sprintf("Completed job %s", job.ID)}, nil
}

type releaseJobTool struct{ deps JobsDeps }

func (releaseJobTool) Spec() ToolSpec {
	return ToolSpec{
		Name:        "release_job",
		Description: "Release an ongoing job back to todo.",
		Parameters: json.RawMessage(`{
			"type":"object",
			"properties":{
				"job_id":{"type":"string"},
				"reason":{"type":"string"}
			},
			"required":["job_id"]
		}`),
	}
}

func (t releaseJobTool) Execute(ctx context.Context, input json.RawMessage) (Result, error) {
	if t.deps.Service == nil || t.deps.SessionID == "" {
		return Result{OK: false, Output: "jobs service or session unavailable"}, nil
	}
	var in struct {
		JobID  string `json:"job_id"`
		Reason string `json:"reason"`
	}
	if err := json.Unmarshal(input, &in); err != nil {
		return Result{}, err
	}
	jobID := strings.TrimSpace(in.JobID)
	if _, err := t.deps.Service.GetInSpace(ctx, jobID, t.deps.PersonaID); err != nil {
		return Result{OK: false, Output: err.Error()}, nil
	}
	job, err := t.deps.Service.Release(ctx, jobID, t.deps.SessionID, in.Reason)
	if err != nil {
		return Result{OK: false, Output: err.Error()}, nil
	}
	return Result{OK: true, Output: fmt.Sprintf("Released job %s (status=%s)", job.ID, job.Status)}, nil
}

type proposeJobTool struct {
	deps JobsDeps
}

func (proposeJobTool) Spec() ToolSpec {
	return ToolSpec{
		Name:        "propose_job",
		Description: "Propose a todo job in this space for the user to confirm in chat. Does not create the job until the user picks a workspace in the UI.",
		Parameters: json.RawMessage(`{
			"type":"object",
			"properties":{
				"description":{"type":"string","description":"What needs to be done"},
				"definition_of_done":{"type":"string","description":"How to know the job is finished"}
			},
			"required":["description"]
		}`),
	}
}

func (t proposeJobTool) Execute(_ context.Context, input json.RawMessage) (Result, error) {
	var in struct {
		Description      string `json:"description"`
		DefinitionOfDone string `json:"definition_of_done"`
	}
	if err := json.Unmarshal(input, &in); err != nil {
		return Result{}, err
	}
	if strings.TrimSpace(in.Description) == "" {
		return Result{OK: false, Output: "description is required"}, nil
	}
	payload := map[string]string{
		"status":             "awaiting_workspace",
		"description":        strings.TrimSpace(in.Description),
		"definition_of_done": strings.TrimSpace(in.DefinitionOfDone),
		"default_workspace":  strings.TrimSpace(t.deps.SessionWorkspacePath),
		"persona_id":         t.deps.PersonaID,
	}
	out, err := json.Marshal(payload)
	if err != nil {
		return Result{}, err
	}
	return Result{OK: true, Output: string(out)}, nil
}

// JobPromptIndex returns system prompt guidance for job tools.
func JobPromptIndex(sessionWorkspace, platform string) string {
	ws := strings.TrimSpace(sessionWorkspace)
	wsLine := ""
	if ws != "" {
		wsLine = fmt.Sprintf(" Current session workspace: `%s`.", ws)
	}
	const scheduleGuide = "\n\n### Jobs vs scheduled jobs\n" +
		"- Immediate work / put on the queue now → `propose_job` / `create_job`.\n" +
		"- Run later or on a recurring schedule → `create_scheduled_job` with `cron_expr` or `run_at`/`run_at_iso` (never encode time/cron only in definition_of_done of a normal job).\n" +
		"- When the user asks to show, list, or inspect scheduled jobs, call `list_scheduled_jobs` immediately — do not only promise to fetch them, and summarize the tool result in your reply.\n" +
		"- Inspect / change schedules with `list_scheduled_jobs`, `update_scheduled_job`, `delete_scheduled_job` (pause with enabled=false).\n" +
		"- `definition_of_done` is success criteria for the work, not the schedule."
	if platform == jobs.PlatformDiscord {
		return fmt.Sprintf(
			"\n\n## Jobs in this space\nUse `list_jobs` when the user asks about pending work. When the user wants to create a job, call `propose_job` first — Discord will post a workspace selection message with a dropdown and Confirm/Cancel buttons. Tell the user to use that message (or `/create-job`) to pick a workspace. Use `create_job` directly only when the user already named the workspace in the same message.%s To execute a job, `claim_job` first or use `/jobs`. While working a claimed job, call `update_job` with `progress` after each meaningful milestone. Call `complete_job` when done or `release_job` to abandon.%s",
			wsLine,
			scheduleGuide,
		)
	}
	return fmt.Sprintf(
		"\n\n## Jobs in this space\nUse `list_jobs` when the user asks about pending work. When the user wants to create a job, call `propose_job` first so they can confirm the workspace in chat — do not call `create_job` directly unless the user already specified the workspace in the same message. Use `create_job` only after workspace is confirmed or explicitly stated.%s The chat UI pre-fills the current session workspace. To execute a job, `claim_job` first. While working a claimed job, call `update_job` with `progress` after each meaningful milestone so another session can resume. Call `complete_job` when done or `release_job` to abandon.%s",
		wsLine,
		scheduleGuide,
	)
}

type getJobTool struct{ deps JobsDeps }

func (getJobTool) Spec() ToolSpec {
	return ToolSpec{
		Name:        "get_job",
		Description: "Read one job by id (description, status, progress, failures).",
		Parameters: json.RawMessage(`{
			"type":"object",
			"properties":{
				"job_id":{"type":"string"}
			},
			"required":["job_id"]
		}`),
	}
}

func (t getJobTool) Execute(ctx context.Context, input json.RawMessage) (Result, error) {
	if t.deps.Service == nil {
		return Result{OK: false, Output: "jobs service unavailable"}, nil
	}
	var in struct {
		JobID string `json:"job_id"`
	}
	if err := json.Unmarshal(input, &in); err != nil {
		return Result{OK: false, Output: fmt.Sprintf("invalid input: %v", err)}, nil
	}
	jobID := strings.TrimSpace(in.JobID)
	if jobID == "" {
		return Result{OK: false, Output: "job_id is required"}, nil
	}
	job, err := t.deps.Service.GetInSpace(ctx, jobID, t.deps.PersonaID)
	if err != nil {
		return Result{OK: false, Output: err.Error()}, nil
	}
	var b strings.Builder
	fmt.Fprintf(&b, "id: %s\nstatus: %s\ndescription: %s\n", job.ID, job.Status, job.Description)
	if job.DefinitionOfDone != "" {
		fmt.Fprintf(&b, "definition_of_done: %s\n", job.DefinitionOfDone)
	}
	if job.Progress != "" {
		fmt.Fprintf(&b, "progress: %s\n", job.Progress)
	}
	if job.LastFailureReason != "" {
		fmt.Fprintf(&b, "last_failure_reason: %s\n", job.LastFailureReason)
	}
	return Result{OK: true, Output: strings.TrimSpace(b.String())}, nil
}

// AddJobTools adds job and scheduled-job tools when deps are configured.
func AddJobTools(add func(Tool), deps JobsDeps) {
	if add == nil {
		return
	}
	if deps.Service != nil {
		add(getJobTool{deps: deps})
		add(listJobsTool{deps: deps})
		add(proposeJobTool{deps: deps})
		add(createJobTool{deps: deps})
		add(claimJobTool{deps: deps})
		add(updateJobTool{deps: deps})
		add(completeJobTool{deps: deps})
		add(releaseJobTool{deps: deps})
	}
	if deps.Scheduler != nil {
		add(listScheduledJobsTool{deps: deps})
		add(createScheduledJobTool{deps: deps})
		add(updateScheduledJobTool{deps: deps})
		add(deleteScheduledJobTool{deps: deps})
	}
}
