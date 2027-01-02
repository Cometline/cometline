# 02 — Architecture and Boundaries

> **Prerequisite:** [01-nutshell.md](./01-nutshell.md)  
> **Next:** [03-data-flows.md](./03-data-flows.md)

## One-sentence purpose

Cometline is a local desktop AI assistant that saves each chat session in one workspace and lets you follow reasoning and tool calls as they happen.

You can switch providers, schedule jobs, and connect external tools. With **semantic memory**, Cometline can find related facts even when you use different words. The **renderer** draws the interface in the desktop window, but the trusted **runtime** that runs the agent stays **outside** that process.

## Repository topography

Cometline keeps three modules in one Git repository (a monorepo). The SDK handles input and output (I/O) for language models. CometMind runs the agent and provides a command-line interface (CLI). The Electron shell hosts the desktop UI.

```text
cometline/          (monorepo root)
├── comet-sdk/      Go module: LLM I/O library
├── cometmind/      Go module: agent runtime, CLI, HTTP API
├── cometline/      SvelteKit + Electron desktop shell
├── Makefile        Root commands (install, check, build, dev)
├── AGENTS.md       Judgment the checks cannot make (commands are `make help`)
├── ARCHITECTURE_GUIDE.md
└── docs/learning/  ← you are here
```

Both Go modules, `github.com/Cometline/cometline/comet-sdk` and `github.com/Cometline/cometline/cometmind`, use Go 1.26. There is **no root `go.work`**, so run Go commands from `comet-sdk/` or `cometmind/`, not from the repository root. In CometMind, `cometmind/internal/server` handles HTTP requests and `internal/sqlite` opens the database.

## Module ownership matrix

When a provider streams a tool call in pieces, the SDK puts them back together. It also handles differences in how providers format requests and responses, so CometMind can run the tool without knowing each provider’s format.

CometMind connects to external tool servers through the Model Context Protocol (**MCP**). It can also delegate coding tasks to an external program called a harness. CometMind’s **ACP** support runs each harness with a fixed command profile.

The desktop app manages the windows and starts and stops CometMind as a separate helper process, or **sidecar**. CometMind saves data in SQLite so it survives a restart. It uses Server-Sent Events (**SSE**) to send updates over a single open HTTP connection.

| Module        | Owns                                                                                                            | Must NOT own                                       |
| ------------- | --------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| **comet-sdk** | Provider requests/responses, subscription sign-in, SSE parsing, assembling partial tool calls, retries, typed errors                       | Agent loops, persistence, UI, tool execution       |
| **cometmind** | Agent loop, SQLite, runtime settings, personas, workspaces/sessions/jobs, built-in tools, memory, MCP/ACP/Discord, scheduler, localhost API | Windowing, renderer state, provider-specific formats    |
| **cometline** | Native shell, sidecar lifecycle, settings UI, chat/jobs/file rendering, mini routes, animations, auto-update    | Tool execution, provider requests, database writes, stored secrets |

## Dependency direction

The renderer talks directly to CometMind over HTTP. When it needs an operating system feature, it sends a message to Electron’s main process through inter-process communication (**IPC**).

```text
Desktop user
  → cometline renderer (SvelteKit)
    → HTTP/SSE http://127.0.0.1:7700
      → cometmind (agent, sessions, tools)
        → comet-sdk Provider interface
          → Anthropic / OpenAI / Codex / xAI / compatible APIs

Electron main
  → spawns cometmind sidecar binary with a client token
  → persists cometline-desktop.json (desktop-only preferences)
  → exposes OS capabilities via preload IPC
```

Electron’s main process starts the sidecar and saves desktop preferences. CometMind saves runtime settings and personas. Before the page loads, a preload script makes selected system features available to the renderer through IPC.

**Rule:** `cometline` can use REST/SSE for CometMind calls and Electron IPC for desktop features. It must not run a second copy of the agent logic.

## Tech stack by concern

To see whether you can replace a component, check what its callers expect. For example, CometMind uses Gin to serve HTTP requests. You could switch libraries if the new server still follows the same OpenAPI contract for requests and responses.

| Concern              | Implementation                                             | Swappable?                               |
| -------------------- | ---------------------------------------------------------- | ---------------------------------------- |
| LLM I/O              | `comet-sdk` + provider packages                            | Yes, behind the `Provider` interface     |
| Streaming collection | `comet-sdk/llm.StreamMessage`                              | Yes, if event order stays the same       |
| Turn lifecycle       | `cometmind/internal/turn.Service`                          | No. Every in-process turn of `serve` goes through it. |
| Model and tool loop  | `cometmind/internal/agent.Runner`                          | No. The system depends on this part.     |
| Saving data          | SQLite (`modernc.org/sqlite`); sqlc generates Go code from SQL | Only behind the session service contract |
| HTTP API             | Gin (`cometmind/internal/server`)                                   | Yes, if the OpenAPI contract stays the same |
| Desktop shell        | Electron                                                   | Yes, if the sidecar and the same IPC remain |
| Renderer             | SvelteKit 3 + Svelte 5 + TypeScript                        | Yes, if REST and SSE contracts stay the same |
| Jobs/scheduler       | `internal/jobs`, `internal/scheduler`, `internal/autonomy` | No, once jobs are saved. The system depends on this part. |
| MCP client           | `internal/mcp` + MCP Go SDK                                | Yes, if the registry offers the same tools    |

## Cross-module contracts

Three contracts connect the modules. If you change one, update every layer that uses it.

### 1. HTTP API (`cometmind/openapi.yaml`)

CometMind serves `/api/v1/*` on localhost. These are the core endpoints.

When you reopen a chat, the app loads its saved messages (the transcript). You can also ask CometMind to summarize a long memory history through **compaction**. The app can show a brief notice, or toast, when that work finishes.

| Method         | Path                                  | Purpose                                    |
| -------------- | ------------------------------------- | ------------------------------------------ |
| `GET`          | `/api/v1/health`                      | Check that the sidecar is running          |
| `POST`         | `/api/v1/workspaces`                  | Register a workspace path                  |
| `POST`         | `/api/v1/sessions`                    | Create a session                           |
| `GET`          | `/api/v1/sessions?workspace_path=...` | List sessions. Add `persona_id` to stay in one space. `all=true` with `persona_id` lists that space across workspaces. |
| `GET`          | `/api/v1/spaces/search`               | Search titles and messages in one space    |
| `POST`         | `/api/v1/sessions/{id}/handoffs`      | Ask another persona. Returns when they have the question, not the reply. |
| `GET`          | `/api/v1/sessions/{id}/messages`      | Load the transcript                        |
| `POST`         | `/api/v1/sessions/{id}/messages`      | Send a message and open an SSE stream      |
| `POST`         | `/api/v1/sessions/{id}/queue`         | Queue a message behind the running turn |
| `DELETE`       | `/api/v1/sessions/{id}/runs/current`  | Cancel the active run                      |
| `GET` / `PATCH` | `/api/v1/settings`                   | Read runtime settings with secrets hidden, or change them |
| `GET` / `POST` | `/api/v1/personas`                    | Read the persona roster, or create or edit a persona |
| `GET`          | `/api/v1/gateways`                    | Status of each persona’s Discord gateway |
| `POST`         | `/api/v1/providers/model-lookups`     | List a provider’s models |
| `POST`         | `/api/v1/provider-auth/{provider}/flows` | Start Codex or xAI sign-in |
| `GET` / `PUT`  | `/api/v1/workspaces/files/content`    | Preview or edit small workspace files      |
| `GET`          | `/api/v1/mcp/servers`                 | MCP connection status                      |
| `GET` / `POST` | `/api/v1/jobs`                        | Data for the jobs board                    |
| `GET` / `POST` | `/api/v1/scheduled-jobs`              | Jobs that run later, or on a schedule      |
| `GET` / `POST` | `/api/v1/cstack/pack`                 | Read or update the installed cstack workflow pack |
| `GET`          | `/api/v1/events`                      | Runtime SSE (memory toasts, compaction, and other events) |
| `POST`         | `/api/v1/memories/compaction-runs`    | Start memory compaction on request         |

Some routes need a **client token**, a secret that proves the request comes from a trusted client. These include changes to settings and personas, model lookups, and every provider sign-in route. Chats and sessions need no token. See the Client token section in [05-cometmind-runtime.md](./05-cometmind-runtime.md).

Renderer clients live in `cometline/src/lib/client/`: `cometmind.ts`, `settings.ts`, `personas.ts`, and `provider-auth.ts`.

### 2. SSE event contract

CometMind sends each event as a JSON frame. Read the `type` field to identify the event. For the full list, see `StreamEvent` in OpenAPI and `event/event.go`.

You can follow work that the main agent gives to a **subagent**. A general subagent runs inside CometMind, while a coding harness runs separately. You can also track how much of the model’s context window a request uses. The model measures this space in **tokens**, the small pieces of text it processes.

| Event                                                          | Meaning                                                      |
| -------------------------------------------------------------- | ------------------------------------------------------------ |
| `reasoning_start` / `reasoning_delta`                          | Thinking tokens                                              |
| `text_delta`                                                   | Visible assistant text                                       |
| `tool_call`                                                    | The model asked for a tool                                   |
| `tool_result`                                                  | The tool finished                                            |
| `step_finish`                                                  | One model step ended. The event includes usage.              |
| `subagent_started` / `subagent_progress` / `subagent_finished` | Coding harness or general subagents |
| `memory_injected` / `memory_updated`                           | Memories were loaded, or new memories were saved             |
| `memory_compaction_completed`                                  | Memory compaction finished. This often arrives on `/events`. |
| `context_budget`                                               | A measured report of context-window space                    |
| `inbox_message_created` / `inbox_message_archived`            | Notices for the whole runtime when an inbox message is created or archived |
| `run_started` / `run_finished` | A turn started or ended in a session. These arrive on `/events`. |
| `queue_popped` | A turn took a queued message or handoff result. |
| `personas_changed` / `settings_changed` | Personas or runtime settings changed, so clients reload them |
| `assistant_image`                                              | Saved assistant media. The app loads it from a session-media URL. |
| `turn_status`                                                  | Status before the reply. Examples: loading memories, contacting the model, and others. |
| `turn_recover`                                                 | Recovers a partial stream after a failure in the middle of a turn |
| `error`                                                        | Failure                                                      |
| `done`                                                         | The stream has ended                                         |

For updates about the current chat, read the stream from `POST …/messages`. For notices outside that chat, listen to `GET /api/v1/events`.

- Go source: `cometmind/internal/event/event.go`
- TS types: `cometline/src/lib/types.ts`, which re-exports the generated `StreamEvent` type
- Chat reducer: `cometline/src/lib/reducers/chat.ts` updates the UI state as each event arrives.
- Run and queue events: `cometline/src/lib/sessions/session-runtime-events.ts`
- Runtime toasts: `cometline/src/lib/stores/memory-toasts.svelte.ts`

### 3. Electron IPC (`window.electronAPI`)

The preload script in `cometline/electron/src/preload.ts` gives the renderer access to this API. You can find the types in `electron/src/shared/api.ts` and the handlers in the domains that `electron/src/domains/runtime.ts` sets up.

Sign-in goes over HTTP. When you sign in to a protected MCP server, Codex, or xAI, the renderer asks CometMind to start the **OAuth** flow.

| Method                                         | Purpose                                |
| ---------------------------------------------- | -------------------------------------- |
| `getDesktopSettings` / `saveDesktopSettings`   | Read and save desktop-only preferences |
| `getClientToken`                               | Get the client token for protected API routes |
| `getWorkspacePath` / `setWorkspacePath`        | Get or set the workspace path          |
| `restartCometMind`                             | Full sidecar restart. This is rare.    |
| `checkForUpdates` / `installUpdate`            | Check for an update, or install one    |
| `notifyJob`                                    | Desktop notices when jobs change       |

The renderer treats `electronAPI` as optional. Browser-only dev mode still works without it, but you must supply the client token yourself.

## cometmind internal package map

To see how CometMind starts, begin with `internal/runtime`. It brings the configuration, database, sessions, and providers together.

```text
cometmind/
├── main.go, cmd/           CLI: init, serve, chat, session, gateway
├── openapi.yaml            API contract (the main source)
└── internal/
    ├── server/             HTTP/SSE API. Routes come from generated apigen; exclusions in routes.go
    ├── apigen/             Generated Gin strict server. Only internal/server imports it
    ├── runtime/            Composition root (config, DB, sessions, providers)
    ├── turn/               Turn lifecycle and per-session input queue
    ├── agent/              Multi-step LLM and tool runner
    ├── turnreview/         Skill and wiki review after a turn
    ├── hiddenchild/        Temporary hidden sessions for background agent work
    ├── session/            Domain service over sqlc queries
    ├── db/                 schema.sql, numbered migrations, generated sqlc
    ├── sqlite/             Opens the SQLite file (pragmas, schema bootstrap)
    ├── config/             JSON settings and env overrides
    ├── provider/           Config → comet-sdk factory (builds the provider)
    ├── tools/              Tool registry. Families live in subpackages and must not import this package
    ├── acp/                Fixed CLI profiles for delegate_coding_task
    ├── subagent/           Controls subagents inside this process
    ├── memory/             Semantic memory: retrieve, extract, compact
    ├── mcp/                MCP client manager and OAuth
    ├── skills/             Agent Skills discovery and drafts
    ├── jobs/               Saved jobs, leases (short worker locks), events, settings
    ├── scheduler/          One-shot (run once) and cron (repeated schedule) jobs
    ├── autonomy/           Job worker that can start work on its own
    ├── persona/            Roster, SOUL, avatars, and persona preferences
    ├── handoff/            One persona asks another and gets the reply later
    ├── runtimesettings/    Serves, patches, and applies runtime settings
    ├── clientauth/         Client token for protected API routes
    ├── providerauth/       Codex and xAI sign-in flows
    ├── settingsapply/      Chooses reload, gateway, or full restart; hides secrets
    ├── discovery/          Provider model lists and Ollama downloads
    ├── processctl/         Long-running modes: serve and gateway
    ├── retention/          Storage cleanup and delete-by-age
    ├── gateway/            Discord gateway now, and other gateways later
    ├── gatewaysup/         Starts and stops each persona’s gateway
    └── event/              SSE event types
```

Both the CLI and the HTTP server call `runtime.New()` or `runtime.NewWithOptions()`. This gives them one place to set up those components, often called the composition root.

In `tools/`, each family is a subpackage (`fsops`, `web`, `media`, `jobs`, `mcp`, `memory`, `settings`, `subagent`, `skills`, `inbox`, `spaces`, `interact`, plus `toolkit` and `fs`). A family must not import the parent package. A sandbox limits tool file access to the workspace.

## comet-sdk package map

```text
comet-sdk/
├── sdk.go              Public types: Request, Message, Block, Event, Provider
├── errors.go           Typed errors (auth, rate limit, server, stream)
├── llm/                StreamMessage, Collect, GenerateText
├── provider/
│   ├── anthropic/      Messages API adapter
│   ├── openai/         Chat Completions adapter
│   ├── codex/          ChatGPT Codex adapter and sign-in
│   ├── openairesponses/ OpenAI Responses adapter (OpenCode Go models)
│   └── xai/            xAI Grok subscription adapter and sign-in
└── internal/
    ├── oauth/          Shared helpers for subscription sign-in
    ├── providerbase/   Shared HTTP, errors, and options
    ├── responsesproto/ Responses wire protocol shared by Codex and OpenCode Go
    ├── retry/          Exponential backoff (each retry waits longer)
    └── sse/            SSE scanner
```

## cometline package map

Electron’s main process uses JavaScript modules (ESM). In the renderer, the settings code checks incoming values and puts them into a standard format. The chat reducer stays pure: it computes the next state without changing its inputs.

```text
cometline/
├── electron/
│   └── src/
│       ├── main.ts             ESM entrypoint → app.ts
│       ├── preload.ts          contextBridge → electronAPI
│       ├── shared/api.ts       Typed ElectronAPI contract
│       └── domains/
│           ├── runtime.ts      Main-process composition root
│           ├── runtime-ipc.ts  IPC handler composition
│           ├── settings.ts     Desktop preferences load and save
│           ├── settings-apply.ts  Applies saved desktop preferences
│           └── cometmind-lifecycle.ts  Sidecar start, run, and stop
└── src/
    ├── routes/         SvelteKit pages (/ , /session/[id], /jobs, /skills, /usage, /mini, /settings)
    ├── lib/
    │   ├── client/     HTTP/SSE clients (the only API door)
    │   ├── features/   chat, composer, gallery, inbox, jobs, onboarding, settings, shell, sidebar, skills, usage, workspace
    │   ├── personas/   face token, action table, gaze, and the roster view
    │   ├── artifacts/  Sandbox and sizing for inline HTML previews
    │   ├── provider-auth/  Codex and xAI sign-in state
    │   ├── sessions/   Runtime events for runs and queues
    │   ├── actions/    switch-space.ts (space switch; the mini window uses the same helper)
    │   ├── components/ Shared UI primitives only
    │   ├── stores/     chat (with sessionTurns), session, settings, model, shell, runtime, memory-toasts
    │   └── reducers/   chat.ts pure SSE → state
    └── app.html
```

## Load-bearing invariants

Keep these rules in mind when you change a module. Breaking one can cause a problem in a different part of the app, which makes the cause hard to find.

For example, a session belongs to one workspace. Even if the UI shows chats from several projects, file tools must stay inside the session’s workspace folder.

A restart can also affect database writes. If the old process still holds the lock on SQLite’s write-ahead log (**WAL**), other writers have to wait.

| Invariant                                   | If broken…                                 |
| ------------------------------------------- | ------------------------------------------ |
| Sessions belong to one workspace and one persona | Chat history from one project, or one space, appears in another |
| One active run per session                  | Streams mix together. Saved transcripts can be damaged. |
| Runner always sends `done`                  | The UI stays stuck, waiting for the stream to end |
| Tool calls saved before results             | Tool results cannot be linked to the model calls |
| Tool paths stay inside the workspace          | The agent reads or writes files outside the project |
| Schema changes need migrations + sqlc regen | Databases already on user machines break   |
| Sidecar restart waits for process exit      | Port 7700 stays in use, or the SQLite WAL lock stays held |
| Stored secrets never reach a client         | Any client of the API can read credentials |
| Reducer publishes new object references     | Svelte will not redraw live tokens         |
| Renderer never imports Node APIs            | The security boundary around Node APIs fails |

## Extension seams (where to plug in)

Find the feature you want to add in the left column, then start with the files on the right.

| Change            | Start here                                                                                               |
| ----------------- | -------------------------------------------------------------------------------------------------------- |
| New LLM provider  | `comet-sdk/provider/<name>` → `cometmind/internal/provider/factory.go` → `SettingsProvidersPanel.svelte` |
| New built-in tool | Family under `cometmind/internal/tools/<family>` → `registry.go`. Families must not import `tools`     |
| New API endpoint  | `openapi.yaml` → strict-server method → `make generate`. Hand-register only excluded SSE and downloads. Protect configuration routes in `server/auth.go` |
| New SSE event     | `event/event.go` + `openapi.yaml` → reducer and/or runtime toasts + contract tests                       |
| DB schema change  | `schema.sql` + next file in `internal/db/migrations/` → pinned sqlc (`TestMigrationsFromV1MatchFreshSchema`) |
| Settings field    | `settings/schema.ts` + `pending-settings.ts` + settings panel module + `runtimesettings/defaults.json` + `internal/config`                                       |
| Jobs behavior     | `internal/jobs` / `scheduler` / `autonomy` + OpenAPI + `/jobs` UI                                        |
| MCP behavior      | `internal/mcp` + settings MCP panel + CometMind OAuth endpoint (Electron does not run MCP OAuth)         |
| Coding harness    | `internal/acp` + Settings → Coding task delegation                                                       |

## What's next

[03-data-flows.md](./03-data-flows.md) explains each major flow, step by step, with diagrams. The flows are startup, the first message, the agent loop, settings save, and packaging.
