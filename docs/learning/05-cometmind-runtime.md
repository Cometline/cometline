# 05 — cometmind Runtime

> **Prerequisite:** [04-comet-sdk.md](./04-comet-sdk.md)  
> **Next:** [06-cometmind-features.md](./06-cometmind-features.md)

## Purpose

`cometmind` runs the agent on your computer. Other parts of the app rely on this local runtime to keep an accurate record of what happened.

The runtime handles several tasks:

- guiding the model through a reply one step at a time
- saving sessions, jobs, and personas
- storing and applying runtime settings
- keeping each project folder (workspace) separate
- running tools
- managing the agent's memory
- connecting to external tool servers through the Model Context Protocol (MCP)
- serving the desktop app through an HTTP API that listens only on this computer (localhost)

## Entry points

You can reach the same runtime from the desktop app, a terminal, or a Discord chat. The table shows where each request enters the system.

| Surface | Command / file | Role |
|---------|----------------|------|
| HTTP API | `cometmind serve` → generated strict server in `internal/apigen`, exclusions in `internal/server/routes.go` | Main path for Cometline |
| CLI chat | `cometmind chat "message"` | Test from the terminal |
| CLI init | `cometmind init` | Create config, the database, and register a workspace |
| Discord | `cometmind gateway run --platform discord` | Messaging gateway. `serve` starts one per persona that enabled it. |
| Settings/process | `cometmind settings reload`, `cometmind process ...` | Control a long-running process |
| Models | `cometmind model list/set` | Inspect or update enabled and default models |
| Client token | `cometmind token` | Print the token for protected API routes |
| Library | `internal/runtime`, `internal/agent` | Shared by all surfaces |

For example, the command-line interface (CLI) lets you send a message directly from the terminal. The Discord gateway receives messages from Discord and passes them to the runtime.

All entry points use the same `agent.Runner` and `session.Service`, so they all run the same agent code.

## Runtime composition

To see how the services fit together, start with `runtime.New()` in `internal/runtime/runtime.go`. This function creates the services and connects them to one another, so it acts as the **composition root**.

```text
runtime.New()
  → config.Load() (JSON settings + env overrides)
  → sqlite.Open() (SQLite + pragmas + migration)
  → session.New(db)
  → jobs.NewService(db)
  → runtimesettings.New(...) and persona.New(...)
  → turnreview.New(...) (one shared review service)
  → scheduler.NewService(db)
  → memory.NewService(...) if enabled
  → mcp.NewManager(...) and background connect

cometmind serve then starts:
  → gatewaysup.Supervisor for persona gateways
  → turn.Service and handoff.Service
  → retention, jobs maintenance, scheduler, autonomy workers where enabled
```

At startup, the runtime reads the JSON settings and opens the local SQLite database. It applies database settings (pragmas) and runs migrations to update existing databases. Depending on the configuration, background workers can delete old data under the retention rules or start jobs without a new user message.

For each turn, the runtime builds a new `agent.Runner` in `internal/runtime/runner.go`. The CLI calls `RunnerFor`, the gateway calls `RunnerForGatewayMode`, and `serve` goes through `turn.Service`. The runtime connects the session service to a provider that talks to the model and a tool registry that lists only the tools available in that workspace.

## Turn lifecycle

`turn.Service` in `internal/turn` runs every turn inside the `serve` process. This covers chat messages, handoffs, queued follow-ups, and the autonomy and inbox workers. `Runtime.StartTurns` creates one service that all of them share.

For a chat turn, the service:

1. Takes the session's lease, so only one turn runs in that session.
2. Builds the runner.
3. Saves the message and sets a title on the first turn.
4. Publishes `run_started` and keeps the job heartbeat going.
5. Runs the agent and records failures in the transcript.
6. Releases the lease, publishes `run_finished`, and then sends `done`.

`Submit` starts a turn or queues the message if the session is busy. `Run` never queues and fails instead. The autonomy and inbox workers use `Run`.

Each session has its own queue in `queue.go`. The running turn can take queued input between steps. If input is still waiting when the turn ends, the service starts a follow-up turn. `Runtime.Close` waits for these background turns to finish.

The CLI and the Discord gateway build their runners directly. The gateway manages its own leases and reports its runs to `serve`, which mirrors them through `ApplyRemote`.

## Agent Runner

When you send a message, `agent.Runner` in `internal/agent/runner.go` starts a **turn**. The turn includes your message and all the work needed to answer it. Each call to the model counts as one **step**, so a turn can take several steps.

### Dependencies (via interfaces)

```go
type TurnStore interface {
    BuildSDKMessages(ctx) ([]cometsdk.Message, error)
    AppendAssistantStep(...)
    AppendToolResultMessage(...)
    // ...
}
```

The runner calls the methods in the `TurnStore` interface rather than working with SQLite directly. Tests can provide a fake store with the same methods and exercise the loop without a database.

### Run loop (simplified)

```text
Run(ctx, turn, emit):
  defer emit(done)

  for step < MaxSteps:
    messages ← store.BuildSDKMessages()
    messages ← NormalizeHistory(messages)
    emit(turn_status)
    memories ← memory.RetrieveForTurn(...)
    messages/context ← compact if needed
    req ← BuildRequest(system+memories+skills, tools, messages)
    req.MaxTokens ← min(this model's output limit, 32,000)

    stream ← llm.StreamMessage(provider, req)
    for event := range stream.Events():
      emit(translate(event))
    result ← stream.Result()
    on a dropped stream, timeout, or 429/5xx: retry up to 3 times
    a real finish reason, including an empty stop, is not retried

    store.AppendAssistantStep(result)
    store.SaveTokenUsage(result.Usage)

    if no tool calls or stop: break
    if max_tokens: continue a few times, then break

    for each tool call:
      output ← registry.Execute(tool, input)
      store.AppendToolResultMessage(...)
      emit(tool_result)
```

Before each model call, the runner sets `MaxTokens` to limit how many small units of text (tokens) the model can generate in that step.

To trace the loop in GitNexus, the repository's code index, run `context Run -f runner.go`. It shows calls to `StreamMessage`, all `event.*` emitters, `BuildRequest`, and `NormalizeHistory`.

### Completion and compatibility details

In addition to sending a `done` event, the runtime saves the assistant's text, tool output, and token usage.

To let a provider continue a reply later, CometMind saves the provider's continuation state without reading its contents. CometMind only reuses this **opaque** state with the provider and model that created it.

The runtime can store images and other assistant media separately from the text.

The chat can finish without waiting for memory extraction. This work runs in the background after the turn, and the runtime limits how many extractions can run at once across all sessions.

When a provider or model rejects a feature, the runtime records the failure. Its compatibility policy uses that record to avoid requesting the same unsupported feature again.

If a stream closes without a finish reason, `streamStep` treats it as a dropped stream and retries up to 3 times. The same rule applies to timeouts and HTTP 429 or 5xx errors. If the model sends a finish reason, the runtime keeps it even when the reply contains no text. It never retries after a user stop or an authentication failure. See `stream_recovery.go` for the delay between retries and the status event.

### Related agent packages

| File | Role |
|------|------|
| `stream_step.go`, `stream_failure.go`, `stream_recovery.go` | Mid-stream retry for a dropped or failed provider stream |
| `request.go` | `BuildRequest` assembles the comet-sdk Request |
| `normalize.go` | Cleans history for the current provider |
| `job_progress_hook.go` | Reports background job progress during runs |
| `contextwindow.go`, `compaction.go`, `budget.go` | Step output limit, context reserve, and compaction |

The runtime reserves part of the context window for the reply. For each step, it sets `MaxTokens` to `min(this model's output limit, 32,000)`, ignoring `cometmind.maxTokens` in the settings file. See [05a-output-limit.md](./05a-output-limit.md) for how the step limit affects the space left for the prompt.

## Session service and data model

### SQLite schema (`internal/db/schema.sql`)

The SQLite schema defines the tables and columns that keep session data, memories, and jobs available after CometMind exits. For example, the runtime stores a list of numbers (an embedding) with each memory. This lets semantic search find related facts even when the wording differs.

| Table | Purpose |
|-------|---------|
| `workspaces` | Registered absolute workspace paths |
| `sessions` | Conversations: model, provider, and token usage JSON |
| `session_runs` | The lease of each running session |
| `messages` | User, assistant, tool_result, and system rows |
| `tool_calls` | Tool-call records plus execution output |
| `memories` | Semantic memory rows with embeddings |
| `memory_events` | Audit log showing what changed in memory |
| `memory_reembed_jobs` | Durable work to migrate or rebuild embeddings |
| `assistant_provider_states` | Opaque continuation state for the provider and model that made it |
| `model_capability_negatives` | Saved exclusions for model features that failed |
| `inbox_messages` | Durable notices for the user, plus reply state |
| `personas`, `persona_*` | Persona profiles, SOUL text, avatars, preferences, and SOUL history |
| `gateway_sessions` | Maps an outside chat thread or channel to a session for one persona |
| `jobs` | Job status, retries, archive and deletion details, and leases that give one worker a job for a limited time |
| `scheduled_jobs` | Schedules for jobs that run once or repeat |
| `job_events` | Audit log for job status changes |

Database path: `~/.cometmind/cometmind.db`

### Migrations

CometMind builds a new database from `schema.sql` but upgrades an existing one step by step using files in `internal/db/migrations/`. `TestMigrationsFromV1MatchFreshSchema` fails if the upgraded database does not match `schema.sql`.

- Each migration file records the new database version in `PRAGMA user_version`.
- If a file contains `DROP TABLE`, the rebuild runs in a single transaction so all changes succeed or fail together.
- The only Go-side step is `skipIfApplied` in `internal/db/migrate.go`. It skips a file whose change is already present.
- For existing users, add the next numbered SQL file. A `schema.sql` edit alone is not enough.
- Never edit the Go files that sqlc generates from SQL. After a schema or query change, run `go run github.com/sqlc-dev/sqlc/cmd/sqlc@v1.31.1 generate` from `cometmind/`.

### session.Service responsibilities

| Operation | Method area |
|-----------|-------------|
| Register workspace | `EnsureWorkspace` |
| Create, list, or delete sessions | CRUD methods |
| Append user message | `AppendUserMessageContent` |
| First-turn title | `TitleFromText` in `title.go` |
| Space rules and search | `Persona`, `IsChat`, and `SearchSpace` in `space.go` |
| Reply to one message | `ReplyTo` in `reply.go` |
| Save assistant step | `AppendAssistantStep` |
| Save tool results | `AppendToolResultMessage` |
| Rebuild SDK history | `buildSDKMessagesFromRows` |
| UI transcript | `LoadTranscript` in `transcript.go` |
| Token usage snapshot | JSON in `sessions.token_usage` |

The service handles the usual operations for creating, reading, updating, and deleting data (CRUD). When you reopen a chat, the UI can load the saved conversation as a transcript. The token usage snapshot records the totals at the time they were saved.

### Persisted formats

When you read session data directly from SQLite, expect the following formats:

| Field | Format |
|-------|--------|
| `messages.reasoning_content` | JSON array of reasoning blocks |
| `messages.content` (tool_result) | JSON `{tool_call_id, content, is_error}` |
| `sessions.token_usage` | JSON `cometsdk.TokenUsage` |
| `sessions.context_summary` | Short summary after context compaction |

## HTTP/SSE server

`server.New(deps)` builds the HTTP server with Gin, a Go web framework. `server.Deps` passes in the services it needs, including `turn.Service`. Most routes come from the generated strict server in `internal/apigen` (`server.gen.go`). For streaming replies, the server keeps one connection open and sends updates to the client as server-sent events (SSE).

These operations stay hand-registered in `internal/server/routes.go`: `postSessionMessage`, `streamSessionEvents`, `streamRuntimeEvents`, `getSessionMedia`, `getMediaContent`, `exportSkill`, and `pullOllamaModel`. The spec documents two error shapes, and both remain: `{error:{code,message}}` and `{"error":"string"}`.

### Critical handler: POST message

`handlePostMessage` lives in `internal/server/messages.go`. It is one of the hand-registered routes.

```text
handlePostMessage:
  1. Parse + validate JSON body
  2. Load session + workspace
  3. turns.Submit(...) — take the lease, build the runner, save the message
  4. If the session is busy, answer 202 with status "queued"
  5. Set SSE headers (text/event-stream)
  6. Turn.Run(onEvent) — agent.RunHostedTurn runs the runner in a goroutine
  7. writeSSE and flush after each event
  8. The turn releases the lease, then sends done
```

The turn belongs to the server, so it keeps running if the client disconnects. Cancel it with `DELETE /api/v1/sessions/{id}/runs/current`. That calls `Cancel` on both the handoff service and `turn.Service`.

### Client token

Some API routes need a **client token** in the `Authorization: Bearer <token>` header. Without a valid token, they return `401`. This stops an agent that has `run_command` from calling those routes directly.

`requiresClient` in `internal/server/auth.go` decides which routes are protected:

- Every write under `/api/v1/personas`, `/settings`, `/gateways`, `/mcp`, and `/ollama`
- Every route under `/api/v1/provider-auth`, including reads
- A few listed routes, such as model lookups, backups, and memory and jobs settings

Other routes, including chats and sessions, need no token. `openapi.yaml` marks each protected route with `clientToken`, and `TestOpenAPIMarksProtectedRoutes` fails if the two lists differ.

`internal/clientauth` reads and checks the token. The desktop app creates a new token on each launch and passes it through `--client-token-fd`. A standalone `serve` keeps one in `~/.cometmind/.private/client-token`, and `cometmind token` prints it. You can also pass your own with `--client-token-stdin`. See [../SETTINGS_AND_PERSISTENCE.md](../SETTINGS_AND_PERSISTENCE.md) for the limits of this protection.

### CORS

Browsers use CORS rules to check whether a page can read a response from another origin. CometMind allows requests from the Vite development server, localhost, `app://`, and `file://`. It also accepts an empty origin for the packaged app.

## Tools

### Tool surfaces (`internal/tools/surface.go`)

A tool **surface** controls which actions an agent can take. It sets permissions by capability, such as reading files or running commands, rather than keeping a separate list of tool names.

| Surface | Used by | Capabilities |
|---------|---------|--------------|
| `ParentSurface` | Main agent | Full: read, edit, run, skills and drafts, spawn, jobs, memory, MCP, settings. `delegate_coding_task` only if ACP is enabled |
| `ResearchSurface` | In-process general subagent | Read, skills, and MCP |
| `CodingSurface` | In-process coding subagent | Read, edit, run, skills, and MCP. No spawn or settings |

The main agent can start research and coding subagents inside the CometMind process. With ACP enabled, it can also delegate coding work to a separate program called a coding harness.

### Registry (`internal/tools/registry.go`)

For each workspace root, `newRegistryWithSurface` builds a registry in `internal/tools`. The tools are grouped into families in `fsops`, `web`, `media`, `jobs`, `mcp`, `memory`, `settings`, `subagent`, `skills`, `inbox`, `spaces`, and `interact`. They share `toolkit` and `fs`, but no family may import the parent `tools` package. `registry_add.go` adds the tools that each surface allows.

| Family | Tools |
|--------|-------|
| File system (FS) / shell commands / web | `read_file`, `edit_file`, `write_file`, `list_dir`, `glob`, `grep`, `run_command`, `web_fetch`, `web_search` |
| Skills | `load_skill`, `read_skill_file`, `write_skill`, draft tools (`write_skill_draft`, …) |
| Subagents / harness | `spawn_general_agent`, `wait_subagents`; `delegate_coding_task` when harness enabled |
| Spaces | `search_space`, `read_space_session`, `handoff_space` (only in turns that `serve` hosts), and `save_persona` in the main chats of every installed persona |
| Interaction | `update_todos`, `ask_user`, and `render_artifact` for inline HTML previews |
| MCP | `list_mcp_servers`, `reconnect_mcp_server`, `search_mcp_tools`, `use_mcp_tool`. Remote `mcp_{serverId}_{toolName}` tools are called through `use_mcp_tool`, not listed as native tools |
| Jobs | `list_jobs`, `propose_job`, `create_job`, `claim_job`, `update_job`, `complete_job`, `release_job`, scheduled-job tools |
| Memory | `recall_task_outcome`, `list_memories`, `search_memories`, `create_memory`, `update_memory`, `delete_memory` |
| Settings | `list_settings`, `get_settings`, `patch_settings` (parent only; reject desktop keys) |

File tools such as `read_file` and `write_file` expand the `@runtime` alias. The shell does not, so it could create a directory literally named `@runtime` in the workspace. To prevent this, `run_command` rejects commands containing `@runtime`.

The tool already saves large command output under `@runtime/tool-output`, so do not redirect output to that alias. When you call an external program, use `$HOME/.cometmind/agent-tmp`, `$HOME/.cometmind/tool-output`, or `$HOME/.cometmind/wiki`.

### Sandbox

Every file tool uses `internal/tools/sandbox/pathcheck.go` to block paths that lead outside the workspace root.

`internal/paths` adds more protection. File tools cannot read the client token folder or the Codex and xAI session files. They also cannot write `cometmind.db`, `cometline-desktop.json`, or the old `personas/` folder.

### Tool interface

```go
type Tool interface {
    Spec() ToolSpec   // name, description, JSON schema
    Execute(ctx, input) (output, error)
}
```

Register new tools in `registry_add.go`, which `NewRegistry` uses to fill the registry.

## Config and provider factory

### Config loading (`internal/config/config.go`)

1. Read `~/.cometmind/cometline-settings.json`. If it is missing, `serve` writes the full default file; other commands write a minimal one.
2. Override matching file settings with any `COMETMIND_*` environment variables set outside the program.

### Runtime settings (`internal/runtimesettings`)

`runtimesettings.Service` owns the settings file while CometMind runs. Clients change it through `PATCH /api/v1/settings`, and agents use `patch_settings`. The service handles one change at a time. It validates the result, writes the file, applies the change, and publishes `settings_changed`.

Clients see `__REDACTED__` in place of saved secrets. Work that needs a real key, such as listing models in `internal/discovery`, runs inside CometMind.

### Provider factory (`internal/provider/factory.go`)

`NewForModel(providerID, modelID)` does this:

- Find the provider entry in settings.
- For key-based methods, find the API key. The order is settings, then the environment, then provider-specific variables.
- Connect the `codex` and `xai` subscription or session providers. `internal/providerauth` handles their sign-in.
- Build an instance of the selected provider that implements `cometsdk.Provider`.

For `opencode-go`, the factory reads the model's record on models.dev to choose the HTTP message format (wire protocol):

- `@ai-sdk/openai` uses OpenAI Responses. That provider is `openairesponses`.
- `@ai-sdk/anthropic` uses Anthropic Messages.
- The default uses Chat Completions. This includes the offline catalog.

`NewFor` uses the entry's primary model. `NewMemoryLLM` uses the extraction model. Both call `NewForModel`.

The shared Responses wire protocol lives in `comet-sdk/internal/responsesproto`. Codex and OpenCode Go both use it.

## Event layer

The runner converts comet-sdk events into the runtime event types defined in `internal/event/event.go`. Each JSON object represents one of these types. Together they form an **event union**. The server sends each event as a separate message (frame) on the open SSE connection.

Some events exist only in the runtime. They have no matching SDK event:

- `turn_status`, `turn_recover`
- `memory_injected`, `memory_updated`, `memory_compaction_completed`
- `subagent_started`, `subagent_progress`, `subagent_finished`
- `run_started`, `run_finished`, `queue_popped`
- `personas_changed`, `settings_changed`

This extra translation step lets the HTTP API described in the OpenAPI specification differ from the SDK's internal event format.

## CLI commands

| Command | Use |
|---------|-----|
| `go run . init --workspace /path` | Create config and the database |
| `go run . serve --port 7700` | Start the API. This is what Electron starts. |
| `go run . chat "hello"` | Quick test in the terminal |
| `go run . session list` | List sessions |
| `go run . gateway run --platform discord` | Start the Discord bot |
| `go run . settings reload` | Ask running processes to reload safe settings without restarting |
| `go run . process status\|stop\|restart` | Inspect or control long-running CometMind processes |
| `go run . model list\|set` | Inspect or change model defaults in settings |
| `go run . token` | Print the client token of a standalone `serve`. `token rotate` replaces it from the next start. |

## Testing

```bash
cd cometmind
go test ./...                    # All tests
go test -run TestPostMessage ./internal/server  # Specific handler test
```

Server tests use `httptest` and a temporary SQLite database.

## Invariants checklist

When you change CometMind, check that these rules still hold:

- [ ] Sessions stay in one workspace and one persona. A list without `persona_id` must not mix spaces.
- [ ] One run per session is enforced
- [ ] Routes that change configuration need the client token, and secrets stay hidden from clients
- [ ] `done` is always sent
- [ ] Tool calls are saved before their results
- [ ] `turn_status` and `done` keep UI progress and the end of the turn consistent
- [ ] The workspace sandbox still blocks path escape
- [ ] Schema changes have migrations
- [ ] OpenAPI is updated if the API changes
- [ ] Job changes update job events, leases, settings, and retention together

## What's next

[06-cometmind-features.md](./06-cometmind-features.md) covers memory, MCP, coding-harness delegation, Discord, skills, and background jobs. Those features are built on this runtime.
