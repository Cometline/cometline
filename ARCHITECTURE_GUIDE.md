# Cometline Architecture Guide

This guide is the system overview and contributor map for the whole repository. It explains what each module owns, how data moves through the system, which contracts are load-bearing, and where to start when changing behavior.

It is the last stop on the reading path: [README](./README.md), then [docs/learning/](./docs/learning/00-README.md), then this guide. Day-to-day rules are [docs/CONVENTIONS.md](./docs/CONVENTIONS.md). The learning series walks through more flows (memory, MCP, coding-harness delegation, jobs, Discord, cstack) step by step in [03-data-flows.md](./docs/learning/03-data-flows.md).

## One-Sentence Purpose

Cometline lets a user run a local desktop AI assistant with persistent workspace-scoped sessions, visible streaming reasoning/tool activity, provider switching, and a native-feeling desktop UI while keeping the trusted agent runtime outside the renderer.

The repo succeeds if and only if the desktop shell can safely drive a local agent runtime, persist every turn, stream model/tool progress in real time, and keep provider-specific LLM details isolated behind a stable SDK boundary.

## Repository Topography

```text
cometline/
+-- comet-sdk/       Go module: provider-agnostic LLM I/O library
+-- cometmind/       Go module: local agent runtime, SQLite persistence, CLI/API
+-- cometline/       SvelteKit + Electron desktop shell
+-- docs/            learning series and topic guides
+-- Makefile         root orchestration for dev/check/build/package
`-- AGENTS.md        judgment the checks cannot make (CLAUDE.md is the same file)
```

The Go module paths are `github.com/Cometline/cometline/comet-sdk` and `github.com/Cometline/cometline/cometmind`, on Go 1.26. CometMind builds against the in-repo SDK through a `replace` directive, and SDK releases are tagged `comet-sdk/vX.Y.Z`. The HTTP server is `cometmind/internal/server`. SQLite is opened in `cometmind/internal/sqlite`.

Dependency direction:

```text
Desktop user
  -> cometline renderer, mini window, jobs board, settings, skill drafts
    -> HTTP/SSE on http://127.0.0.1:7700
      -> cometmind internal/server, runtime, session, tools
        -> jobs/scheduler/autonomy, MCP manager, comet-sdk Provider interface
          -> Anthropic / OpenAI / OpenAI-compatible APIs

Electron main process
  -> spawns cometmind sidecar binary
  -> persists desktop-only preferences
  -> exposes OS/native capabilities over preload IPC
```

The rule that explains most boundaries: `cometline` is the UI shell, `cometmind` is the brain and source of truth, and `comet-sdk` is only the model I/O adapter layer.

## Modules At A Glance

| Module | Runtime | Owns | Must Not Own |
|---|---|---|---|
| `comet-sdk` | Go library | Provider-normalized requests, streaming events, retries, tool-call assembly, typed errors | Agent loops, tools, persistence, sessions |
| `cometmind` | Go binary/library packages | Agent loop, SQLite persistence, runtime settings, personas, workspace/session/job model, local HTTP/SSE API, CLI, built-in tools, MCP, coding-harness CLI delegation, Discord | Desktop windowing, renderer state, direct UI transitions |
| `cometline` | Electron main + SvelteKit renderer | Native shell, sidecar lifecycle, settings UI, chat/jobs/file rendering, animations, update flow | Tool execution, provider request construction, database writes |

## Tech Stack By Concern

| Concern | Implementation | Why It Exists | Swappable? |
|---|---|---|---|
| Provider-normalized LLM I/O | Go `comet-sdk` with Anthropic/OpenAI/Codex/xAI providers | One event/request vocabulary for the agent runtime | Provider implementations are swappable behind `cometsdk.Provider` |
| Streaming collection | `comet-sdk/llm.StreamMessage` | Lets UI render deltas while still assembling the final assistant message | Swappable if it preserves event ordering and final result semantics |
| Agent orchestration | `cometmind/internal/agent.Runner` | Multi-step loop: model call, persist, execute tools, continue | Load-bearing |
| Persistence | SQLite via `modernc.org/sqlite` and sqlc | Local-first durable sessions without native CGO dependency | Storage engine is swappable only behind `session.Service`-equivalent contracts |
| HTTP API | Gin in `cometmind/internal/server` | Localhost REST/SSE contract for desktop renderer | Swappable if the API/SSE contract is preserved |
| Jobs and scheduling | `internal/jobs`, `internal/scheduler`, `internal/autonomy` | Durable work queue, scheduled work materialization, autonomous execution | Load-bearing once users rely on persisted jobs |
| MCP client | `internal/mcp` with `github.com/modelcontextprotocol/go-sdk` | Adds external tools to the main agent and in-process subagents without baking them into CometMind | Swappable behind the tool registry surface |
| CLI | Cobra | Thin command surfaces around shared runtime | Swappable |
| Desktop shell | Electron | Native window, sidecar process, updater, preload IPC | Swappable only if sidecar lifecycle and IPC equivalents remain |
| Renderer | SvelteKit/Svelte 5 + TypeScript | Reactive chat UI, settings UI, route flow | Swappable if REST/SSE contracts and UX state rules are preserved |
| Packaging | electron-builder | macOS DMG/ZIP, extraResources sidecar bundling, updater publishing | Swappable with equivalent sidecar bundling/signing behavior |

## Cross-Module Runtime Contracts

### CometMind Local API

The authoritative local backend surface is under `/api/v1`, registered by `cometmind/internal/server` and described completely by `cometmind/openapi.yaml`. The table is a contributor-oriented sample, not a route inventory: the current contract also covers model catalogues, workspace Git and wiki operations, session forks/media/children, global runtime events, managed skills, memory lifecycle, storage maintenance, and inbox messages.

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/v1/health` | Sidecar liveness used by Electron and renderer polling |
| `GET` / `PATCH` | `/api/v1/settings` | Read redacted runtime settings, or merge a patch that CometMind applies itself |
| `GET` / `POST` | `/api/v1/personas` | Read the roster, or create or edit a persona |
| `PATCH` | `/api/v1/personas/{id}/preferences` | Change one persona's model, glow, or Discord settings |
| `GET` | `/api/v1/gateways` | Status of the supervised Discord gateways |
| `POST` | `/api/v1/providers/model-lookups` | List a provider's models using a typed or stored key |
| `POST` | `/api/v1/workspaces` | Register or ensure an absolute workspace path |
| `GET` | `/api/v1/workspaces/files` | List previewable files in a workspace |
| `GET` / `PUT` | `/api/v1/workspaces/files/content` | Read or write previewable workspace file content |
| `POST` | `/api/v1/sessions` | Create a session in one workspace and one persona space |
| `GET` | `/api/v1/sessions?workspace_path=...` | List sessions. Pass `persona_id` to stay in one space. `all=true` with `persona_id` lists that space across workspaces. |
| `GET` | `/api/v1/spaces/search` | Search titles and messages in one space |
| `POST` | `/api/v1/sessions/{id}/handoffs` | Ask another persona one question without copying the transcript |
| `GET` | `/api/v1/sessions/{id}` | Fetch a session resource |
| `DELETE` | `/api/v1/sessions/{id}` | Delete a session and cascade messages/tool calls; gallery media stays |
| `GET` | `/api/v1/sessions/{id}/media/{mediaId}` | Fetch assistant media while the session still exists |
| `GET` | `/api/v1/media` | List ready gallery items |
| `GET` | `/api/v1/media/{id}/content` | Fetch gallery media after the session is gone |
| `DELETE` | `/api/v1/media/{id}` | Tombstone one gallery item and delete its file |
| `POST` | `/api/v1/sessions/{id}/messages` | Send a user turn and receive SSE events |
| `DELETE` | `/api/v1/sessions/{id}/runs/current` | Cancel an in-flight run |
| `GET` | `/api/v1/skill-drafts` | List skill drafts generated by tools or users |
| `GET` / `PUT` | `/api/v1/skill-drafts/{name}` | Read or update one skill draft |
| `POST` | `/api/v1/skill-drafts/{name}/promote` | Promote a draft into a managed skill |
| `DELETE` | `/api/v1/skill-drafts/{name}` | Reject a draft |
| `GET` | `/api/v1/mcp/servers` | Inspect configured MCP server status |
| `POST` | `/api/v1/mcp/servers/{id}/oauth-flows` | Start native-browser OAuth for a remote MCP server |
| `GET` / `POST` | `/api/v1/jobs` | List or create durable jobs |
| `PUT` / `PATCH` / `DELETE` | `/api/v1/jobs/{id}/lease` | Claim, heartbeat, or release a job lease |
| `PUT` | `/api/v1/jobs/{id}/completion` | Mark a job complete |
| `GET` / `POST` | `/api/v1/scheduled-jobs` | List or create deferred/recurring jobs |

The renderer clients for these endpoints live in `cometline/src/lib/client/`: `cometmind.ts`, `personas.ts`, and `settings.ts`.

### SSE Event Contract

CometMind emits JSON SSE frames whose `type` field is the discriminator. The canonical Go event type is in `cometmind/internal/event/event.go`; the renderer TypeScript union is in `cometline/src/lib/types.ts`.

| Event | Key Fields | Meaning |
|---|---|---|
| `reasoning_start` | `type` | Reasoning block begins |
| `reasoning_delta` | `type`, `text` | Reasoning token chunk |
| `text_delta` | `type`, `delta` | Assistant visible text chunk |
| `tool_call` | `type`, `id`, `tool`, `input` | Model requested a tool |
| `tool_result` | `type`, `id`, `tool`, `output`, `error?` | Tool execution completed |
| `step_finish` | `type`, `usage` | One model step ended |
| `subagent_started` | `child_session_id`, `purpose`, `agent_name` | Coding-harness/general subagent started |
| `subagent_progress` | `child_session_id`, `progress_kind`, `progress_text` | Subagent progress update |
| `subagent_finished` | `child_session_id`, `delegation_status`, `summary` | Subagent finished |
| `memory_injected` | `memories` | Retrieved memories injected before model contact |
| `memory_updated` | `changes` | Post-turn memory extraction changed records |
| `memory_compaction_completed` | `before`, `after`, `trigger` | A manual or automatic memory compaction run finished |
| `context_budget` | budget/usage fields | Context-window telemetry for the active turn |
| `inbox_message_created`, `inbox_message_archived` | inbox message fields | Runtime-wide inbox lifecycle notification |
| `personas_changed` | `persona_id?` | The persona roster, a profile, preferences, or SOUL history changed |
| `settings_changed` | `revision` | Runtime settings changed |
| `assistant_image` | media identity and metadata | Persisted assistant image; chat uses the session-media URL while the session lives |
| `turn_status`, `turn_recover` | `phase`, `message?` | Runtime status before visible output or recovered turn state |
| `error` | `type`, `message`, `code?` | Runtime/model/tool error |
| `done` | `type` | Terminal stream event |

Changing this contract requires changes in `cometmind/internal/event`, `cometmind/internal/server`, `cometline/src/lib/types.ts`, `cometline/src/lib/reducers/chat.ts`, and tests.

### Electron IPC Contract

The only renderer-to-native bridge is `window.electronAPI`, exposed in
`cometline/electron/src/preload.ts`, typed by `electron/src/shared/api.ts`, and handled in
`cometline/electron/src/domains/runtime.ts`.

| IPC Method | Purpose |
|---|---|
| `restartCometMind()` | Restart the sidecar process |
| `getWorkspacePath()` | Return env, stored, or default workspace path |
| `selectWorkspacePath()` | Open a native directory picker |
| `setWorkspacePath(path)` | Persist chosen workspace path |
| `getDesktopSettings()` | Read desktop-only preferences |
| `saveDesktopSettings(patch)` | Persist desktop-only preferences and apply shortcuts and login item |
| `startCodexLogin()` / `startXaiLogin()` | Browser sign-in for subscription providers |
| `setSidebarOpen(payload)` | Animate native macOS traffic light position |
| `getFullScreen()` / `onFullScreenChange(cb)` | Sync fullscreen state |
| `getAppVersion()` | Read app version |
| `getUpdateState()` / `checkForUpdates()` / `installUpdate()` / `onUpdateState(cb)` | Auto-update UI contract |

The renderer treats this object as optional so browser dev mode still works.

## Core Flows

### Flow 1: Desktop Startup

```text
Electron app ready
  -> load ~/.cometmind/cometline-desktop.json
  -> spawn cometmind serve --port 7700 --watch-parent --client-token-fd 3
  -> CometMind seeds default settings on a fresh install, imports legacy personas once, and starts enabled gateways
  -> poll /api/v1/health
  -> create BrowserWindow
  -> load Vite dev server or app://bundle production URL
  -> Svelte layout starts health polling, settings load, workspace/session load, retention sync, job notification polling
```

Key references:

| Step | Source |
|---|---|
| Port and health constants | `cometline/electron/src/domains/runtime.ts` |
| Resolve sidecar binary | `cometline/electron/src/domains/runtime.ts` |
| Seed default settings | `cometmind/internal/runtime/settings.go` |
| Spawn sidecar | `cometline/electron/src/domains/runtime.ts` |
| Health polling | `cometline/electron/src/domains/runtime.ts` |
| App ready sequence | `cometline/electron/src/domains/runtime.ts` |
| Renderer boot sequence | `cometline/src/routes/+layout.svelte` |

### Flow 2: First Message From The Home Screen

```text
User submits hero composer
  -> renderer creates session with workspace_path, model_id, provider_id
  -> sessionTurns defers the first message
  -> route navigates to /session/{id}
  -> ChatView activates the session and sessionTurns starts the message
  -> ChatView plays the first-turn animation
  -> chatStore streams POST /sessions/{id}/messages
  -> reducer turns SSE events into ChatItem rows
  -> session title refresh runs after turn
```

Key references:

| Step | Source |
|---|---|
| Home route create session and queue message | `cometline/src/routes/+page.svelte` |
| Route binds `ChatView` to the session ID | `cometline/src/routes/session/[id]/+page.svelte` |
| ChatView activates the session and presents turns | `cometline/src/lib/features/chat/components/ChatView.svelte` |
| Session-scoped turn submission and queue policy | `cometline/src/lib/stores/chat/session-turns.svelte.ts` |
| Streaming client | `cometline/src/lib/client/cometmind.ts` |
| Chat store streaming loop | `cometline/src/lib/stores/chat.svelte.ts` (`send`) |
| Pure reducer | `cometline/src/lib/reducers/chat.ts` |

### Flow 3: CometMind HTTP Turn Execution

```text
POST /api/v1/sessions/{id}/messages
  -> validate JSON and session
  -> construct runner for session/workspace
  -> acquire single in-flight run slot
  -> persist user message and maybe title
  -> set SSE headers
  -> run agent loop in goroutine
  -> write each event as SSE and flush
```

Key references:

| Step | Source |
|---|---|
| Route registration | `cometmind/internal/apigen/server.gen.go`, with exclusions in `internal/server/routes.go` |
| Message handler, single-run acquisition, persistence, and SSE loop | `cometmind/internal/server/messages.go` (`handlePostMessage`) |

### Flow 4: Agent Step And Tool Loop

```text
agent.Run
  -> load SDK messages from SQLite
  -> build cometsdk.Request with tools and system prompt
  -> set MaxTokens to min(current model output limit, 32000)
  -> llm.StreamMessage(provider, request)
  -> forward SDK stream events as CometMind events
  -> collect final assistant message/result
  -> save token usage
  -> persist assistant text, reasoning, and tool-call shells
  -> if stop or no tools: finish
  -> if max_tokens: continue a few times, then finish
  -> execute each tool in workspace registry
  -> persist tool result message
  -> emit tool_result
  -> repeat until stop or MaxSteps
```

Key references:

| Step | Source |
|---|---|
| Runner and `TurnStore` seam | `cometmind/internal/agent/runner.go` |
| Main loop | `cometmind/internal/agent/runner.go` (`Run`) |
| SDK message reconstruction and persistence | `cometmind/internal/session/service.go` |
| Transcript reconstruction | `cometmind/internal/session/transcript.go` |
| Built-in tool registry and surfaces | `cometmind/internal/tools/registry.go`, `surface.go` |

### Flow 5: Settings Save And Runtime Apply

```text
Settings modal save
  -> renderer normalizes draft
  -> renderer diffs the draft against the settings it started from
  -> client preferences go to Electron IPC, or localStorage in a browser
  -> runtime changes go to PATCH /api/v1/settings
  -> CometMind merges the patch, keeps omitted secrets, and validates
  -> CometMind chooses reload, restart, or gateway restart and writes ~/.cometmind/cometline-settings.json
  -> CometMind performs that action and publishes settings_changed
  -> renderer waits for a restarting CometMind and shows the outcome
```

Key references:

| Step | Source |
|---|---|
| Settings schema and normalization | `cometline/src/lib/features/settings/schema.ts` |
| Pending-save snapshots | `cometline/src/lib/features/settings/pending-settings.ts` |
| Settings draft and save flow | `cometline/src/lib/features/settings/settings-controller.svelte.ts` |
| Renderer persistence | `cometline/src/lib/stores/settings.svelte.ts` |
| Patch building | `cometline/src/lib/features/settings/settings-patch.ts` |
| Merge, classify, and apply | `cometmind/internal/runtimesettings/`, `cometmind/internal/settingsapply/` |
| Desktop preferences and native side effects | `cometline/electron/src/domains/settings.ts`, `settings-apply.ts` |
| CometMind config load/reload | `cometmind/internal/config/`, `cometmind/internal/runtime/runtime.go` |

### Flow 6: Packaging

```text
pnpm run build:mac or make package
  -> build cometmind sidecar into cometmind/dist/cometmind
  -> build SvelteKit static renderer into cometline/build
  -> electron-builder packages renderer, electron files, and sidecar extraResource
  -> packaged app serves renderer over app://bundle
```

Key references:

| Step | Source |
|---|---|
| Root package target | `Makefile:73-74` |
| `build:sidecar` | `cometline/package.json` |
| Electron build scripts | `cometline/package.json` |
| Sidecar extraResource | `cometline/package.json` |
| App protocol handler | `cometline/electron/src/domains/runtime.ts` |

# Module Guide: `comet-sdk`

## Purpose

`comet-sdk` is the provider-agnostic LLM I/O library. It exposes one `Provider` interface and one request/event vocabulary so higher layers do not care whether the model backend is Anthropic, OpenAI, or an OpenAI-compatible gateway.

It deliberately does not own agent loops, tool execution, sessions, persistence, UI, or memory. That separation is stated in `comet-sdk/README.md:12-30` and enforced by the small API surface in `comet-sdk/sdk.go`.

## Package Boundaries

```text
comet-sdk/
+-- sdk.go                         public request/message/block/event/config types
+-- errors.go                      typed auth/rate-limit/server/stream errors
+-- llm/                           convenience collection and streaming assembly
+-- provider/anthropic/            Anthropic Messages API adapter
+-- provider/openai/               OpenAI Chat Completions-compatible adapter
+-- provider/codex/                ChatGPT Codex adapter (Responses protocol over HTTP)
+-- provider/openairesponses/      OpenAI Responses adapter (used by OpenCode Go models)
+-- provider/xai/                  xAI Grok adapter (OAuth subscription auth, OpenAI-compatible wire)
`-- internal/
    +-- providerbase/              HTTP error classification, endpoint/options helpers
    +-- responsesproto/            Responses request conversion and stream parsing shared by Codex/OpenCode Go
    +-- retry/                     exponential retry loop
    `-- sse/                       SSE scanner
```

Dependency shape:

```text
sdk.go public types
  -> llm package uses Provider/Event types
  -> provider packages implement Provider
    -> internal/sse parses wire streams
    -> internal/retry retries pre-stream HTTP calls
    -> internal/providerbase shares endpoint/error/options logic
```

## Public API

The main interface is `cometsdk.Provider` in `comet-sdk/sdk.go`:

```go
type Provider interface {
    ID() string
    Stream(ctx context.Context, req *Request) (<-chan Event, error)
}
```

The core nouns are:

| Type | Source | Role |
|---|---|---|
| `Request` | `comet-sdk/sdk.go` | Provider-neutral prompt, messages, tools, system prompt, max tokens, temperature, provider options |
| `Message` | `comet-sdk/sdk.go` | One conversation turn with content, reasoning, and provider-state blocks |
| `Block` variants | `comet-sdk/sdk.go` | Text, reasoning, tool call, and tool result payloads |
| `Tool` | `comet-sdk/sdk.go` | JSON-schema tool definition sent to providers |
| `Event` variants | `comet-sdk/sdk.go` | Stream event vocabulary used by collectors and CometMind |
| `TokenUsage` | `comet-sdk/sdk.go` | Per-step token accounting |
| `ProviderConfig` and options | `comet-sdk/sdk.go` | Base URL, HTTP client, timeout, retry count, auth mode, logger |

Finish reasons are normalized by `NormalizeFinishReason` in `comet-sdk/sdk.go`, so agent code only branches on `stop`, `tool_use`, `max_tokens`, or `error`.

## `llm` Convenience Layer

The `llm` package is a thin helper layer over `Provider.Stream`.

| Function | Role |
|---|---|
| `Collect` | Drains provider events and builds a final response |
| `GenerateText` | Text-only helper that rejects tool calls |
| `GenerateMessage` | Collects text plus tool calls |
| `QuickText` | One-prompt shortcut |
| `StreamMessage` | Streams events to the caller while assembling a final `GenerateMessageResult` |

`StreamMessage` is the API CometMind uses. It starts provider streaming immediately, forwards all substantive events, suppresses `ErrorEvent`/`DoneEvent` from the public event channel, and returns final errors/results through `Result()` in `comet-sdk/llm/stream.go`.

Important invariant: callers must drain `Events()` before calling `Result()`. CometMind follows this pattern in `cometmind/internal/agent/runner.go`.

## Provider Implementations

Anthropic and OpenAI providers share the same shape:

```text
constructor
  -> apply default ProviderConfig and options
  -> convert SDK Request to provider wire request
  -> POST streaming endpoint with retry for pre-stream failures
  -> parse SSE body into SDK Events
  -> close event channel on Done/Error/EOF
```

Anthropic owns native Messages API conversion, Anthropic auth, content block assembly, cache-token usage, and Anthropic stop reason mapping. Its request/stream conversion lives in `comet-sdk/provider/anthropic/convert.go` and streaming loop in `comet-sdk/provider/anthropic/stream.go`.

OpenAI owns Chat Completions-compatible conversion, OpenAI auth, `stream_options.include_usage`, tool-call index assembly, and support for reasoning aliases such as `reasoning_content`. Its conversion lives in `comet-sdk/provider/openai/convert.go` and streaming loop in `comet-sdk/provider/openai/stream.go`.

## Streaming Data Flow

```text
caller
  -> llm.StreamMessage(ctx, provider, req)
    -> provider.Stream(ctx, req)
      -> HTTP POST provider endpoint
      -> SSE scanner reads event/data frames
      -> provider convert.go maps wire payloads to cometsdk.Event values
      -> MessageStream.run forwards events and accumulates final message
  -> caller drains Events()
  -> caller calls Result()
```

`MessageStream.run` accumulates visible text, reasoning text, tool call blocks, provider state, finish reason, and usage. `buildAssistantMessage` in `comet-sdk/llm/message.go` is the shared assembly path used by both streaming and collected responses.

## Extension Seams

To add a provider:

1. Create `provider/<name>/client.go`, `convert.go`, and `stream.go`.
2. Implement `cometsdk.Provider`.
3. Use `internal/sse` for SSE parsing if applicable.
4. Use `internal/retry` and `internal/providerbase` for consistent retry/error behavior.
5. Emit only canonical SDK event types.
6. Add fixtures and unit tests.

To add a new stream event type:

1. Add an event struct in `sdk.go`.
2. Map provider wire events to it in provider `convert.go` files.
3. Teach `llm` collectors and `StreamMessage` how to assemble/forward it.
4. Update CometMind event translation if the desktop should see it.

## Invariants

| Invariant | Why It Matters |
|---|---|
| Providers return either a pre-stream error or a channel that closes | Prevents consumers from leaking goroutines |
| Provider finish reasons must be normalized | Agent loop must not know provider-specific stop words |
| `Request.Options` cannot override SDK-managed fields | Prevents callers from breaking required payload shape |
| `StreamMessage.Events()` must be drained before `Result()` | Prevents deadlock |
| OpenAI-compatible providers must preserve usage timing | Usage may arrive after finish reason and before `[DONE]` |
| Anthropic tool call IDs are sanitized before wire use | Anthropic rejects unsupported ID characters |

# Module Guide: `cometmind`

## Purpose

`cometmind` is the local agent runtime. It owns reasoning orchestration, session persistence, workspace scoping, tool execution, and the localhost API consumed by the desktop app.

The README frames it as a general AI agent runtime. The implemented runtime is the built-in multi-step LLM/tool loop in `internal/agent`, with coding tasks delegated through fixed non-interactive CLI profiles in `internal/acp` for OpenCode, Claude Code, and Codex.

## Package Boundaries

```text
cometmind/
+-- main.go            process entry; calls cmd.Execute
+-- cmd/               Cobra commands: init, chat, serve, session, gateway, model, settings, skills
+-- openapi.yaml       HTTP contract source of truth
`-- internal/
    +-- acp/           fixed CLI profiles for coding-harness delegation
    +-- agent/         multi-step LLM and tool loop
    +-- apigen/        generated Gin strict server and wire types; only internal/server imports this
    +-- autonomy/      worker that starts due jobs on its own
    +-- backup/        archive of settings and the database
    +-- config/        JSON settings, env overrides, API key resolution
    +-- contract/      OpenAPI and SSE contract tests
    +-- db/            schema.sql, numbered SQL migrations, generated sqlc
    +-- discovery/     provider model lookup and Ollama management
    +-- event/         SSE event union and JSON wire format
    +-- filelist/      workspace file listing for the API
    +-- gateway/       Discord gateway and inbound routing
    +-- gatewaysup/    supervises per-persona gateway processes for serve
    +-- generation/    provider image and video API calls
    +-- handoff/       persona handoffs on top of the turn lifecycle
    +-- hiddenchild/   lifecycle of throwaway background agent sessions
    +-- id/            ULID generation
    +-- inbox/         durable user notices
    +-- inboxworker/   background internalization of inbox replies
    +-- jobs/          durable job queue, leases, and events
    +-- logging/       process logger
    +-- mcp/           MCP client manager and OAuth
    +-- media/         gallery file store under ~/.cometmind/media
    +-- memory/        semantic memory: retrieve, extract, compact
    +-- modelcatalog/  models.dev catalog, cache, and protocol metadata
    +-- modelcompat/   remembers model features a provider rejected
    +-- paths/         data dir, database path, and workspace resolution
    +-- persona/       roster, SOUL, avatars, preferences, and SOUL history
    +-- process/       child-process trees and environment
    +-- processctl/    long-running serve and gateway process modes
    +-- provider/      config to comet-sdk provider factory
    +-- retention/     storage cleanup and delete-by-age
    +-- runstate/      session run ownership in SQLite
    +-- runtime/       composition root for config, DB, sessions, and providers
    +-- runtimesettings/ serves, patches, and applies runtime settings
    +-- clientauth/    client token for protected API routes
    +-- scheduler/     one-shot and recurring job schedules
    +-- server/        HTTP/SSE API; the only importer of apigen
    +-- session/       domain service over sqlc queries
    +-- settingsapply/ classifies, merges, and redacts settings documents
    +-- skills/        Agent Skill discovery and drafts
    +-- sqlite/        opens SQLite and applies pragmas
    +-- subagent/      in-process subagent control
    +-- tools/         tool registry (composition root); families must not import it
    +-- turn/          turn lifecycle and per-session input queue
    +-- turnreview/    post-turn skill and wiki review, one at a time per process
    +-- usage/         token-usage and cost aggregation
    +-- wakeup/        coalesced signals for background workers
    +-- wiki/          workspace wiki files and links
    `-- workspace/     workspace file and git operations
```

## Runtime Composition

`internal/runtime` is the shared composition root. `runtime.New` loads config, opens SQLite, applies schema/migrations, and constructs shared services. `RunnerFor` wires a session-specific SDK provider, session service, and workspace-scoped tool registry into an `agent.Runner`.

`internal/persona` owns every persona rule and stores records behind a `Store` interface. `internal/runtimesettings` owns the runtime settings document and serializes writes and applies from clients and agent tools. Only `serve` starts the gateway supervisor.

This keeps CLI and HTTP server thin. Each surface asks runtime for services rather than duplicating setup logic.

## Agent Runner

`agent.Runner` is the load-bearing brain. It depends on a narrow `TurnStore` interface instead of concrete SQLite code in `cometmind/internal/agent/runner.go`, which makes the loop testable.

The loop in `Run` performs these steps:

1. Rebuild conversation history from SQLite as `[]cometsdk.Message`.
2. Build a provider-neutral SDK request with current tools.
3. Call `llm.StreamMessage`.
4. Translate SDK events into CometMind-native events.
5. Persist token usage and assistant content/reasoning/tool-call shells.
6. Stop on `stop` or no tool calls. On `max_tokens`, continue a few times, then stop. The step `MaxTokens` value is `min(current model output limit, 32000)`.
7. Execute each requested tool through the workspace registry.
8. Persist tool results and append tool result messages.
9. Continue until stop or `MaxSteps`.

The runner always emits a terminal `done` event through `defer`.

After a completed turn the runner calls `OnTurnFinished`. `internal/runtime` wires that to one shared `turnreview.Service`, which counts turns, runs at most one skill or wiki review at a time, and stops with `Runtime.Close`.

## Session And Data Model

The SQLite schema is in `cometmind/internal/db/schema.sql`.

| Table | Purpose |
|---|---|
| `workspaces` | Absolute workspace roots, unique by path |
| `sessions` | Conversations scoped by workspace and `persona_id`, with model/provider IDs and token usage JSON |
| `personas`, `persona_*` | Persona profiles and SOUL text, avatars, preferences, SOUL history |
| `messages` | User, assistant, tool result, and optional system rows |
| `tool_calls` | Tool-call shells plus execution output/duration/exit code |
| `session_media` | Gallery catalog; `session_id` / `workspace_id` SET NULL on owner delete; files live under `~/.cometmind/media/{storage_session_id}/` until manual deletion or detached-media retention expires |

`session.Service` is the domain layer over generated sqlc queries. It owns workspace registration, session lifecycle, message appends, assistant step persistence, tool result persistence, token usage writes, SDK-history reconstruction, and UI transcript reconstruction across `service.go` and `transcript.go`.

Important persisted formats:

| Field | Format | Source |
|---|---|---|
| `messages.reasoning_content` | JSON array of reasoning block payloads | `cometmind/internal/session/service.go` |
| `messages.content` for `tool_result` | JSON object `{tool_call_id, content, is_error}` | `cometmind/internal/session/service.go` |
| `sessions.token_usage` | JSON-encoded `cometsdk.TokenUsage` snapshot | `cometmind/internal/session/service.go` |

A fresh database is built from `schema.sql`. Upgrades are the embedded files in `cometmind/internal/db/migrations/`. `TestMigrationsFromV1MatchFreshSchema` fails if `schema.sql` and the migrations drift. A file that contains `DROP TABLE` runs as a transactional rebuild. The only Go-side step is `skipIfApplied` in `internal/db/migrate.go`. Generated sqlc files under `internal/db` must not be hand-edited.

## HTTP/SSE Server

The server is a Gin app built by `server.New` in `cometmind/internal/server/server.go`. It takes explicit dependencies in `server.Deps`, including the `turn.Service` that the runtime owns. Routes come from the generated Gin strict server in `cometmind/internal/apigen` (`server.gen.go`). Hand-registered exclusions in `internal/server/routes.go` are `postSessionMessage`, `streamSessionEvents`, `streamRuntimeEvents`, `getSessionMedia`, `getMediaContent`, `exportSkill`, and `pullOllamaModel`. The spec documents two error shapes, and both remain: `{error:{code,message}}` (`ErrorResponse`) and `{"error":"string"}` (`SimpleErrorResponse`). depguard does not exempt `cmd/session.go` or `internal/session/wire.go`.

`handlePostMessage` is the critical endpoint in `cometmind/internal/server/messages.go`. It validates input, loads the session and workspace, and submits the message to `turn.Service`. When a turn is admitted it sets SSE headers, writes every event with `writeSSE`, and flushes.

`internal/turn` runs every in-process turn of `serve`: HTTP messages, handoffs, queued follow-ups, and the autonomy and inbox workers. It enforces one active run per session, builds the runner, persists the input and title, keeps the job heartbeat, publishes `run_started` and `run_finished`, records failures in the transcript, and releases the lease before `done`. Input for a busy session waits in a per-session queue that the finished turn drains. The gateway keeps its own lease handling and mirrors its runs through `ApplyRemote`.

`internal/handoff` owns persona handoffs: validation, target choice, the hop limit, tracking, and result delivery. The runtime creates it only for `serve`, and only turns hosted there offer `handoff_space`. The HTTP handler and the tool call `Ask`; aborting a session calls `Cancel`. Results travel through `turn.Service.Notify` and reach the agent as a steer nudge, both mid-turn and at the start of a follow-up turn.

Local CORS allows Vite dev origins, localhost, packaged `app://`, `file://`, empty origin, and `null`; see `localCORS` in `cometmind/internal/server/server.go`.

## CLI And Server Surfaces

The CLI commands in `cmd/` use the same runtime and session service as the server. `chat` creates or reuses a workspace-scoped session, appends a user message, runs the agent, and prints streamed events.

The HTTP server is the primary app integration surface for Cometline. The important architectural point is that CLI and HTTP do not each implement an agent. They are surfaces over the same `agent.Runner` and `session.Service`.

## Config And Provider Factory

`config.Load` reads `~/.cometmind/cometline-settings.json` (writing a minimal file when it is missing) and then overlays `COMETMIND_*` environment variables. Provider methods and adaptation live under `cometmind/internal/config`.

`internal/provider.NewForModel` resolves a session provider ID and model to a configured provider entry or legacy provider method, resolves API key, applies base URL, and constructs the concrete `cometsdk.Provider` (`cometmind/internal/provider/factory.go`). The factory is model-aware for `opencode-go`: its models can speak Chat Completions, Anthropic Messages, or OpenAI Responses depending on models.dev metadata, so `NewForModel` dispatches by the resolved protocol (`@ai-sdk/openai` → Responses, `@ai-sdk/anthropic` → Messages, default → Chat Completions). `NewFor` and `NewMemoryLLM` delegate with the entry or extraction model.

## Tools

`internal/tools` is the registry and a composition root. Capability surfaces in `surface.go` decide which registered tools each agent type can use; the registry exposes specs to the LLM and dispatches execution by name. Families live in subpackages and must not import the parent `tools` package: `fsops`, `web`, `media`, `jobs`, `mcp`, `memory`, `settings`, `subagent`, `skills`, and `inbox`, plus shared `toolkit` and `fs`. `sandbox` checks path escapes. `diffartifact` is the `edit_file` wire contract.

| Family | Owns |
|---|---|
| `fsops`, `fs`, `sandbox` | read, write, edit, glob, grep, list, run, and path checks |
| `web` | `web_fetch` and `web_search` |
| `media` | generate, present, and capture image or video |
| `jobs` | job queue and scheduled-job tools |
| `mcp` | MCP server management and proxied tools |
| `memory`, `settings`, `skills`, `inbox` | memory, settings, skill, and leave-message tools |
| `subagent` | spawn, wait, and coding-harness delegation |

File tools are workspace-scoped through `internal/tools/sandbox/pathcheck.go`. When adding tools, preserve workspace isolation and think about permission gates; CometMind currently executes tool calls directly.

## Extension Seams

| Change | Where To Start |
|---|---|
| Add an LLM provider | `comet-sdk/provider/<new>` then `cometmind/internal/provider/factory.go`; per-model protocol (npm/api) overrides for a method land in `cometmind/internal/modelcatalog` metadata |
| Add a built-in tool | Matching family under `internal/tools/<family>` (`toolkit.Tool`), then register in `internal/tools/registry.go`. The family must not import `tools` |
| Add an API endpoint | `cometmind/openapi.yaml`, then the strict-server method. Hand-register only the excluded SSE and download operations in `internal/server/routes.go` |
| Change DB schema | `internal/db/schema.sql` plus the next file in `internal/db/migrations/`, pinned sqlc regeneration, session service updates |
| Change stream event contract | `internal/event/event.go`, server/CLI consumers, renderer types/reducer |
| Change agent loop behavior | `internal/agent/runner.go` and its tests |

## Invariants

| Invariant | Consequence If Broken |
|---|---|
| Sessions are workspace-scoped | Sidebar/session list leaks across projects |
| One in-flight run per session | Interleaved tool results and corrupted transcripts |
| Runner emits `done` for every turn | Renderer/CLI can hang waiting for stream completion |
| Tool calls are persisted before execution results | Tool result messages cannot be linked back to model calls |
| Tool paths cannot escape workspace root | Agent can read/write outside trusted workspace |
| Schema changes need migrations and regenerated sqlc | Existing user DBs break or generated types drift |
| `cometmind` commands run from `cometmind/` module | Go commands fail because there is no root `go.work` |

# Module Guide: `cometline`

## Purpose

`cometline` is the desktop shell and renderer. It owns the native window, sidecar lifecycle, provider settings UI, chat routes, streaming UI reduction, animations, and update flow. It does not own model calls, tool execution, or persistence.

The existing app-specific architecture doc is `cometline/docs/COMETLINE_ARCHITECTURE.md`.

## Runtime Boundaries

```text
Electron main process: cometline/electron/src/main.ts
  -> Node/Electron privileges
  -> filesystem, child process, updater, native window, IPC handlers

Preload: cometline/electron/src/preload.ts
  -> contextBridge exposes window.electronAPI
  -> the only bridge from renderer to main

SvelteKit renderer: cometline/src
  -> browser-like runtime
  -> talks to CometMind over fetch/SSE
  -> talks to native features only through optional electronAPI methods
```

Security posture: `BrowserWindow` has `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`, and preload-only native access. See `cometline/electron/src/domains/windows.ts` and `preload.ts`.

## Feature folders

Feature code lives under `cometline/src/lib/features/`. `src/lib/components/` keeps shared primitives only. The renderer calls CometMind only through `#lib/client`. IPC channel names live only in `electron/src/shared/ipc-channels.ts`. Components stay at or under 400 lines, scoped CSS at or under 200, and `.svelte.ts` stores at or under 500.

| Folder | Owns |
|---|---|
| `chat` | Transcript, turns, and streaming presentation |
| `composer` | Input, attachments, mentions, slash commands, and the model picker |
| `gallery` | Media gallery |
| `inbox` | Inbox drawer |
| `jobs` | Jobs board |
| `onboarding` | First-run setup wizard |
| `settings` | Settings panels and drafts |
| `shell` | Window chrome, focus, and the runtime overlay |
| `sidebar` | Session list |
| `skills` | Skill drafts page |
| `usage` | Usage charts |
| `workspace` | Files, git, terminal, and wiki surfaces |

## Electron Main Process

`electron/src/app.ts` is deliberately thin: it starts `initializeRuntime()`. `electron/src/domains/runtime.ts` is the composition root, with focused domains instead of one all-knowing main-process file.

| Concern | Source |
|---|---|
| App lifecycle, sidecar assembly, and native-domain wiring | `electron/src/domains/runtime.ts` |
| Sidecar binary resolution and start/stop | `electron/src/domains/cometmind-lifecycle.ts` |
| Desktop preferences, persistence, workspace recents | `electron/src/domains/settings.ts` / `settings-domain.ts` |
| IPC registration | `electron/src/domains/ipc.ts` / `runtime-ipc.ts` |
| Windows, chrome, mini windows, macOS hide-on-close | `electron/src/domains/windows.ts` / `window-chrome.ts` |
| Codex and xAI sign-in | `electron/src/domains/provider-auth.ts` |
| Packaged bundle protocol and updater | `electron/src/domains/app-protocol.ts` / `auto-updater.ts` |
| Screen-capture bridge and permissions | `electron/src/domains/screen-capture.ts` / `media-permissions.ts` |
| Debounced workspace filesystem watching | `electron/src/domains/workspace-watcher.ts` |
| Native terminal | `electron/src/domains/terminal.ts` |

The sidecar stop path waits for process exit before resolving so port 7700 and the SQLite WAL lock are released before a restart (`cometline/electron/src/domains/cometmind-lifecycle.ts`).

## Renderer Routes

| Route | File | Role |
|---|---|---|
| `/` | `cometline/src/routes/+page.svelte` | Hero empty state and first session creation |
| `/session/[id]` | `cometline/src/routes/session/[id]/+page.svelte` | Active chat route, keyed by session ID |
| Root layout | `cometline/src/routes/+layout.svelte` | Starts health polling, loads settings, initializes workspace, loads session list |

The session route binds `ChatView` to `sessionId`; `ChatView` and its controllers explicitly rebind session-scoped state when SvelteKit reuses the route component.

## Renderer Stores

All stores are Svelte 5 `$state`-based singletons.

| Store | Owns |
|---|---|
| `chat.svelte.ts` | Active transcript, streaming state, abort controller, transcript loading, SSE event application |
| `chat/session-turns.svelte.ts` | Turn submission, per-session queues, deferred first messages, busy and compaction state |
| `session.svelte.ts` | Session list, selected session |
| `settings.svelte.ts` | Provider settings, appearance, shortcuts, model fetch/save orchestration |
| `model.svelte.ts` | Flattened provider/model picker options and selected model |
| `shell.svelte.ts` | Sidebar/settings/composer/workspace/fullscreen state plus workspace-panel integration |
| `runtime.svelte.ts` | Sidecar health polling and connection status |

`chatStore.send` in `cometline/src/lib/stores/chat.svelte.ts` is the central streaming loop. It sets up an `AbortController`, optionally adds the user bubble, consumes `streamMessage`, applies every event through the pure reducer, and sends a final synthetic `done` in `finally`.

## Workspace Panel

The right-side workspace panel is session-scoped and preserves independent content for Wiki, Workspace files, Git, web search, and terminal surfaces. The Git surface has a Changes tab and a Graph tab. Graph reads `/api/v1/workspaces/git/graph` and can fetch, push, and mutate local refs. `shell.svelte.ts` remains the integration point for active-session lookup, focus, history, and Electron visibility signals; its close and file-selection transitions delegate to the pure `workspace-panel-state.ts` module.

`WorkspacePanel.svelte` owns the shared toolbar, shortcuts, and panel-level confirmation flow. Surface-specific behavior stays in focused adapters:

| Module | Responsibility |
|---|---|
| `workspace-panel-state.ts` | Pure Cmd+W, file-open, and destructive-navigation transitions |
| `WorkspaceWebSurface.svelte` | Electron `<webview>` lifecycle, navigation state, and page-context capture |
| `WorkspaceFileSurface.svelte` | Wiki/workspace editor layers and active editor state |
| `GitChangesBrowser.svelte` | Changes and Graph tabs for the same Git surface |
| `GitGraphView.svelte` | Commit graph, commit detail, fetch, and local ref actions |
| `TerminalPanel.svelte` | Per-session terminal lifecycle and focus/start behavior |

File selection is transactional: a dirty active editor registers a leave guard. The shell does not commit a replacing file path until that guard approves, and `WorkspacePanel` presents the confirmation dialog. This prevents a cancelled change from reloading the editor or losing its draft.

## Renderer Data Types

The frontend contract types are in `cometline/src/lib/types.ts`.

| Type | Source | Mirrors |
|---|---|---|
| `Session` | `cometline/src/lib/types.ts` | CometMind session resource |
| `ProviderConfig` | `cometline/src/lib/types.ts` | Provider entry in runtime settings |
| `ProviderSettings` | `cometline/src/lib/types.ts` | Merged Settings UI shape |
| `TranscriptItem` | `cometline/src/lib/types.ts` | `GET /sessions/{id}/messages` items |
| `StreamEvent` | `cometline/src/lib/types.ts` | CometMind SSE frames |
| `ChatItem` | `cometline/src/lib/types.ts` | Renderer-only row model |

## SSE Parsing And Reduction

`streamMessage` in `cometline/src/lib/client/cometmind.ts` posts to CometMind and yields parsed `StreamEvent` objects. The chat reducer in `cometline/src/lib/reducers/chat.ts` then transforms stream events into immutable UI state.

Important reducer rules:

| Rule | Source |
|---|---|
| API-key/auth errors become user-readable settings hints | Error mapping helpers in `reducers/chat.ts` |
| Empty assistant placeholders are removed | Assistant cleanup helpers in `reducers/chat.ts` |
| Reasoning attaches to the assistant bubble | Reasoning event cases in `applyEvent` |
| Tool call/result rows are matched by tool ID | Tool event cases in `applyEvent` |
| `step_finish` settles pending state without clearing current assistant | `step_finish` case in `applyEvent` |
| Reducer inputs are cloned, not mutated | `reduceChatState` / `reduceChatStateDelta` |

## Chat UI Components

| Component | Role |
|---|---|
| `AppShell.svelte` | Root chrome, sidebar, settings modal, keyboard shortcuts, traffic-light sync |
| `Sidebar.svelte` | Session list, search, delete confirmation, responsive overlay behavior |
| `ChatView.svelte` | Per-session chat presentation and first-turn animation |
| `Composer.svelte` | Textarea, model picker, stop button, queued-message preview |
| `ChatThread.svelte` | Renders `ChatItem` rows |
| `SettingsPanel.svelte` | Providers, shortcuts, appearance, update/workspace controls |
| `RuntimeOverlay.svelte` | Blocks UI while sidecar is connecting |
| `UpdateButton.svelte` | Floating update status/install affordance |

`ChatView` binds the session before render and delegates submission, queueing, activation, and stop to `sessionTurns`. It keeps presentation only: first-turn flight and restoring rejected drafts.

## Settings And Model Discovery

CometMind owns provider and runtime settings in `~/.cometmind/cometline-settings.json` and personas in its database. Appearance, shortcuts, and app preferences, including the open space, belong to the client: `~/.cometmind/cometline-desktop.json` in Electron and `localStorage` in a browser. The renderer joins them for display. Both files are written with `0600` permissions. See `docs/SETTINGS_AND_PERSISTENCE.md`.

Secrets are write-only for clients, so model discovery runs in `cometmind/internal/discovery`:

| Method | Behavior |
|---|---|
| `anthropic` | `GET {baseURL}/v1/models` with `x-api-key` |
| `openai` / `openai-compatible` | `GET {baseURL}/v1/models` with bearer auth |
| `opencode-go` | `GET {baseURL}/v1/models` without a key |
| `codex` / `xai` | Uses the subscription session stored on the host |
| `ollama` | Lists installed models; `/api/v1/ollama/*` also checks health and pulls models |

Codex and xAI sign-in still run in Electron.

## Packaging

`cometline/package.json` defines the packaging pipeline. `build:sidecar` compiles `../cometmind` into `../cometmind/dist/cometmind` (`cometline/package.json:12`). `build:electron`, `build:mac`, and `release:mac` build the renderer and run `electron-builder` (`cometline/package.json:15-17`).

Electron-builder includes the sidecar as an extra resource (`cometline/package.json:89-93`) and packages macOS DMG/ZIP outputs with hardened runtime and notarization enabled (`cometline/package.json:66-78`).

## Invariants

| Invariant | Consequence If Broken |
|---|---|
| Renderer never imports Node APIs directly | Electron security boundary collapses |
| Native access goes through preload IPC | Main/renderer responsibilities blur |
| Chat/session data comes from CometMind REST/SSE | Renderer state becomes an alternate source of truth |
| Stored secrets never reach a client | Any client of the API can read credentials |
| Sidecar restart waits for process exit | Port 7700 or SQLite WAL lock can remain held |
| `app://bundle` must serve SPA fallback in production | Reloading `/session/{id}` in packaged app breaks |
| Stream event reducer must publish new item references | Svelte may not render live token updates |
| First message route handoff uses pending-message queue | New-session first send races with transcript load/navigation |
| Provider settings contain secrets and must remain `0600` | API keys become easier to leak |
| Workspace-panel navigation commits only after its leave guard allows it | A cancelled file change can discard an unsaved editor draft |

# Where To Start For Common Changes

| Goal | Start Here | Also Check |
|---|---|---|
| Add a new backend model provider | `comet-sdk/provider`, `cometmind/internal/provider/factory.go`, `cometline` settings/model fetch | SDK tests, CometMind config tests, renderer settings UI |
| Add a new agent tool | `cometmind/internal/tools/<family>`, `registry.go` | Workspace sandbox, permission-gate design, transcript rendering |
| Change chat streaming UI | `cometline/src/lib/reducers/chat.ts`, `features/chat/` | CometMind event contract and reducer tests |
| Change persistence schema | `cometmind/internal/db/schema.sql`, `internal/db/migrations/` | Pinned sqlc regeneration, session service, server transcript tests |
| Add a REST endpoint | `cometmind/openapi.yaml`, `internal/apigen`, `internal/server` | Renderer client if UI needs it |
| Change provider settings UX | `cometline/src/lib/stores/settings.svelte.ts`, settings panels, `cometmind/internal/runtimesettings/` | Patch merging and runtime reload/restart classification |
| Change packaging/release | `cometline/package.json`, `.github/workflows`, `electron/src/domains/runtime.ts` | Sidecar `extraResources`, update flow |
| Improve secrets storage | `cometmind/internal/runtimesettings/`, `cometmind/internal/settingsapply/client.go` | OS keychain design, redaction coverage |

# Verification Commands

Run commands from module directories where required. There is no root `go.work`.

```bash
cd comet-sdk && go test ./...
cd comet-sdk && go build ./...

cd cometmind && go test ./...
cd cometmind && go build ./...

cd cometline && pnpm run check
cd cometline && pnpm run test
cd cometline && pnpm run build

make check
make build
make dev
```

Live provider tests in `comet-sdk` require API keys and the `live` build tag.

# Load-Bearing Walls

The essential complexity of this project is the streaming, persisted, workspace-scoped agent loop behind a local desktop UI: provider-specific SSE becomes SDK events, SDK events become CometMind runtime events, runtime events are persisted and streamed over HTTP/SSE, and the renderer reduces those events into a live chat transcript. Any version of the project must preserve that chain. Everything else, including Electron, SvelteKit, Gin, SQLite, and individual provider implementations, is a swappable implementation choice if the contracts and invariants above stay intact.
