# 03 - Data Flows

> **Prerequisite:** [02-architecture.md](./02-architecture.md)  
> **Next:** [04-comet-sdk.md](./04-comet-sdk.md)

Start with desktop startup, or go straight to the flow you want to trace.

Each flow follows one task through the code, using the project’s GitNexus index. The diagrams show the steps in order. Use the function names, types, and file paths to find the code behind each step.

---

## Flow 1: Desktop startup

When you launch Cometline, Electron starts CometMind as a separate helper process, the **sidecar**. It waits for CometMind to pass a health check before opening the window.

```mermaid
sequenceDiagram
    participant E as Electron main
    participant S as CometMind sidecar
    participant R as SvelteKit renderer

    E->>E: Load cometline-desktop.json
    E->>S: spawn cometmind serve --port 7700
    S->>S: Ensure cometline-settings.json, start gateways
    loop until healthy
        E->>S: GET /api/v1/health
    end
    E->>R: Create BrowserWindow, load app
    R->>S: Health polling
    R->>E: getDesktopSettings (IPC)
    R->>S: GET /api/v1/settings and /api/v1/personas
    R->>S: Register/list workspace sessions
    R->>R: Start retention sync + job notification poller
```

The **renderer** draws the interface and asks Electron’s main process for desktop preferences through inter-process communication (**IPC**). It loads provider settings and personas from CometMind. It also checks the sidecar’s health and looks for new job notifications at regular intervals.

| Step                   | Source                                                                        |
| ---------------------- | ----------------------------------------------------------------------------- |
| Port/health constants  | `cometline/electron/src/domains/cometmind-lifecycle.ts`                       |
| Resolve sidecar binary | `cometline/electron/src/domains/runtime.ts`                                   |
| Spawn sidecar          | `cometmind serve --port … --watch-parent --client-token-fd 3` in `domains/cometmind-lifecycle.ts` |
| Health polling (main)  | `cometline/electron/src/domains/cometmind-lifecycle.ts`                       |
| Renderer boot          | `cometline/src/routes/+layout.svelte`                                         |
| Runtime health store   | `cometline/src/lib/stores/runtime.svelte.ts`                                  |

**Invariant:** Before restarting the sidecar, Electron must wait for the old process to exit. This gives the process time to release port 7700 and the lock on SQLite’s write-ahead log (**WAL**).

---

## Flow 2: First message from home screen

When you send a message from the home screen’s message box (the **hero composer**), Cometline creates a session before it sends the message.

```text
User submits hero composer (+page.svelte)
  → createSession(workspace_path, model_id, provider_id)
  → sessionStore queues pending first message
  → navigate to /session/{id}
  → ChatView mounts (keyed by sessionId)
  → consumes pending message from queue
  → startChat() coordinates first-turn animation
  → chatStore.send() → POST /sessions/{id}/messages
  → SSE events → reducer → live bubbles
  → session title refresh after turn
```

| Step                        | Source                                           |
| --------------------------- | ------------------------------------------------ |
| Home route create + queue   | `cometline/src/routes/+page.svelte`              |
| Session route keys ChatView | `cometline/src/routes/session/[id]/+page.svelte` |
| Pending message consumption | `cometline/src/lib/components/ChatView.svelte`   |
| Turn queue                  | `ChatView.svelte` + `createChatTurnQueue`        |
| Streaming loop              | `cometline/src/lib/stores/chat.svelte.ts`        |
| SSE client                  | `cometline/src/lib/client/cometmind.ts`          |
| Reducer                     | `cometline/src/lib/reducers/chat.ts`             |

**Why the pending-message queue exists:** When you open `/session/{id}`, the chat view loads the saved conversation. If the app adds your first message while that transcript is loading, the message can disappear or appear twice. The queue holds it until the chat view can take it.

As the reply arrives, the server sends updates over a single HTTP response using Server-Sent Events (**SSE**). The chat reducer applies each update to the UI state so you can read the reply as it grows.

---

## Flow 3: CometMind HTTP turn execution

When you send a message to `POST /api/v1/sessions/{id}/messages`, you start a **turn**. During that turn, CometMind saves your message, runs the agent, and streams the response back to you.

```mermaid
sequenceDiagram
    participant C as Client
    participant H as handlePostMessage
    participant RM as RunManager
    participant R as agent.Runner
    participant DB as SQLite

    C->>H: POST message JSON
    H->>H: Validate session + workspace
    H->>RM: Acquire run slot (one per session)
    H->>DB: Persist user message (+ maybe title)
    H->>C: SSE headers
    H->>R: Run() in goroutine
    loop each step
        R->>DB: Load history, retrieve memories
        R->>R: StreamMessage(provider)
        R-->>C: SSE events (flush each)
        R->>DB: Persist assistant + tool calls
        opt tool_use
            R->>R: Execute tools
            R->>DB: Persist tool results
            R-->>C: tool_result events
        end
    end
    R-->>C: done event
    H->>RM: Release run slot
```

Each session has one **run slot**, so only one turn can run at a time. The handler starts the runner in a **goroutine**, which lets Go run it in the background. The server sends each event as soon as it is ready. The optional block marked **opt** runs only when the model asks to use tools.

| Step               | Source                                                |
| ------------------ | ----------------------------------------------------- |
| Route registration | `cometmind/internal/apigen/server.gen.go`, exclusions in `routes.go` |
| Message handler    | `cometmind/internal/server/messages.go`: `handlePostMessage`   |
| Single-run lock    | `cometmind/internal/server/run_manager.go`                     |
| Runner factory     | `cometmind/internal/runtime/runtime.go` → `RunnerFor` |

To see how CometMind saves your message, follow GitNexus process `proc_78_appendusermessageand` to `Service.AppendUserMessageContent` in `session/service.go`.

---

## Flow 4: Agent step and tool loop

In `cometmind/internal/agent/runner.go`, `Runner.Run` calls the model, runs any tools it requests, and adds their results to the history for the next step.

```text
Run(ctx, userTurn, eventCh)
  defer emit done

  for step := 0; step < MaxSteps; step++ {
    1. BuildSDKMessages from SQLite rows
    2. NormalizeHistoryForProvider
    3. Retrieve memories → emit turn_status + inject into system prompt
    4. Compact context if needed
    5. BuildRequest(tools, system, messages, skills index)
       step limit = min(this model's output limit, 32,000)
    5. StreamMessage(provider, request)
       → drain Events(), translate each to CometMind event
       → forward turn_status, text_delta, reasoning_*, tool_call, step_finish
    6. Persist assistant text, reasoning blocks, tool-call shells
    7. Save token usage
    8. if finish_reason == stop or there are no tool calls → stop
       if finish_reason == max_tokens → continue a few times, then stop
    9. For each tool call:
         → registry.Execute(name, input)
         → persist tool result message
         → emit tool_result
    10. Append tool results to history → next step
  }

  Post-turn: extract memories (async)
```

If the conversation gets too long, the runner shortens older parts of the chat before sending the next request. After the turn ends, CometMind looks for new memories in the background.

**Outgoing calls from `Runner.Run` (GitNexus):**

To trace one step in `Runner.Run`, follow these calls:

- `llm.StreamMessage` opens the provider stream.
- `event.TextDelta`, `ReasoningStart`, `ReasoningDelta`, `ToolCall`, `ToolResult`, and `StepFinish` carry updates to the client over SSE.
- `BuildRequest` and `NormalizeHistoryForProvider` prepare the request for the provider.
- `TurnStore` methods save the turn.

The runner only needs to know which methods the store provides. It works through this interface rather than calling a specific database directly.

Providers use different names for the reasons a step ends. The SDK maps them to four **finish reasons** (`stop`, `tool_use`, `max_tokens`, `error`), so the runner can handle every provider the same way.

When a step reaches its output limit, the runner receives `max_tokens`. The limit is the smaller of 32,000 tokens and the model’s own output limit. Models count text in small pieces called **tokens**. On current models, both reasoning and the visible reply count toward the same limit. After `max_tokens`, the runner can continue for a few more steps before it stops. See [05a-output-limit.md](./05a-output-limit.md).

---

## Flow 5: SDK streaming pipeline

Each provider sends data in its own format over HTTP. `StreamMessage` turns that data into events the agent can use and collects the full message as it arrives.

```text
Runner.Run
  → llm.StreamMessage(ctx, provider, req)
    → provider.Stream(ctx, req)
      → HTTP POST to provider endpoint
      → internal/sse scanner reads frames
      → provider/convert.go maps wire → cometsdk.Event
    → MessageStream.run forwards events + accumulates final message
  → Runner drains Events(), calls Result() after channel closes
```

| Symbol            | File                                               |
| ----------------- | -------------------------------------------------- |
| `StreamMessage`   | `comet-sdk/llm/stream.go`                          |
| `Provider.Stream` | `comet-sdk/provider/{anthropic,openai,codex,xai}/` |
| SSE scanner       | `comet-sdk/internal/sse/scanner.go`                |
| Pre-stream retry  | `comet-sdk/internal/retry/retry.go`                |
| Mid-stream recovery | `cometmind/internal/agent/stream_step.go`        |

**Critical invariant:** Read every event from `Events()` until the channel closes. Only then call `Result()`. Calling it earlier causes a deadlock: the caller waits for the result while the SDK waits for the caller to read the remaining events.

The SDK retries requests only before the response body starts. After that, `agent.Runner` can retry a dropped stream, a timeout, or an HTTP 429 or 5xx response up to 3 times. If the provider sends a finish reason, the runner treats the stream as complete even if it contains no text. It never retries after a user stop or an authentication failure. See [05-cometmind-runtime.md](./05-cometmind-runtime.md).

---

## Flow 6: Renderer SSE → UI state

As each event arrives, the reducer builds a new list of chat items without changing the old one. Svelte detects the new list and updates the chat bubbles.

```text
chatStore.send()
  → streamMessage() in cometmind.ts (async generator)
  → for each parsed StreamEvent:
       applyEventToSession()
         → reduceChatState() or reduceChatStateDelta()
         → returns new ChatItem[] (immutable)
  → Svelte reactivity picks up new references
  → ChatThread renders rows
```

Key symbols (line numbers change, so search by name):

- `applyEventToSession` in `chat.svelte.ts`
- `reduceChatState` / `reduceChatStateDelta` in `reducers/chat.ts`

**Reducer rules:**

| Rule                                                     | Why                                            |
| -------------------------------------------------------- | ---------------------------------------------- |
| Clone inputs and return new state | Svelte 5 detects the new object references and updates the screen. |
| Match tool rows by tool ID | Each result appears with the call that produced it. |
| Attach reasoning to the assistant bubble | Readers can see the reasoning and reply together. |
| Show a settings hint for authentication errors | Users know where to fix the problem. |
| On `step_finish`, mark pending work as settled | The assistant’s text stays visible across steps. |
| On `turn_recover`, restore the partial stream | Readers keep the text that arrived before the failure. |

For example, when a tool runs between two model steps, the reader can still see what the assistant wrote before the tool call.

The renderer listens separately to the **runtime event stream** (`GET /api/v1/events`). When CometMind saves memories or shortens them through compaction, the app can show a brief notice (a toast) outside the chat. See Flow 7b.

---

## Flow 7: Settings save and runtime apply

```text
SettingsPanel Save
  → settings panel controller syncs draft fields
  → settingsStore.save() compares the draft with its starting point
  → desktop changes: electronAPI.saveDesktopSettings (IPC)
       → write cometline-desktop.json, apply shortcuts and login item
  → runtime changes: PATCH /api/v1/settings
  → runtimesettings merges the patch and writes cometline-settings.json
  → classify via settingsapply:
       reload → Runtime.Reload (most runtime changes)
       gateway → recycle Discord gateways only
       restart → serve restarts itself (logLevel, host/port)
  → settings_changed event to every client
  → renderer waits for CometMind only after a full restart
  → optional PUT /api/v1/memories/settings
```

When you save most settings, CometMind loads the changes without stopping the process. This **in-place reload** covers providers, memory, MCP connections, storage cleanup, and ACP settings for external coding programs such as OpenCode, Claude, and Codex (see Flow 10).

CometMind can also check saved jobs and bring their records back into agreement during a reload. Changes to autonomy settings take effect the same way. These settings control whether jobs can start without a new user message.

Changing a gateway token or environment variable restarts only the gateway process. Changing the log level, or the host or port that CometMind listens on, requires a full restart. See [../SETTINGS_AND_PERSISTENCE.md](../SETTINGS_AND_PERSISTENCE.md).

To see how the app puts settings into a standard format, follow GitNexus processes `proc_53_save` through `proc_55_save` to `normalizeCometMindSettings` in `settings/schema.ts`.

---

## Flow 7b: Runtime SSE → memory toasts

```text
+layout.svelte boots
  → startRuntimeEventStream() → GET /api/v1/events
  → memory_updated / memory_compaction_completed frames
  → memory-toasts.svelte.ts shows non-chat UI feedback
```

Inside the chat, `memory_injected` and `memory_updated` tell you when CometMind uses or saves a memory. These events arrive on the chat stream (`POST …/messages`). When compaction finishes, the app often shows a notice from the runtime stream instead of adding a chat row.

---

## Flow 8: Semantic memory

With **semantic memory**, CometMind can find facts related to your message even if you use different words.

```text
Before turn:
  memory.Service.RetrieveForTurn
    → retriever.retrieve (embedding search)
    → inject top-k memories into system prompt

After turn:
  memory extractor analyzes conversation
  → persist new memory entries with embeddings
```

When CometMind saves a memory, it also stores a list of numbers that represents the text’s meaning, called an **embedding**. Before a turn, it compares embeddings to find related memories and adds up to *k* of the best matches (the **top-k** results) to the system prompt.

GitNexus process `proc_198_search` follows `Service.Search` → `retriever.search` → `retriever.retrieve` in `internal/memory/`.

Each persona has its own memories. If a row has an empty `persona_id`, CometMind treats it as a memory for `minako`. Other spaces cannot retrieve it. Use Settings → Memory to manage the open space’s memories. A space can include sessions from several projects, but each session’s file tools stay inside its **workspace**, the project folder.

---

## Flow 9: MCP tool integration

```text
Settings → Connector (saved to cometmind.mcp in cometline-settings.json)
  → sidecar start or Runtime.Reload → mcp.Manager connects/refreshes enabled servers
  → stdio / streamable HTTP transports via go-sdk (saved `sse` is read as `http`)
  → remote tools stay off the native tool list
  → agent calls search_mcp_tools, then use_mcp_tool
  → that call still uses the tool_call / tool_result path

Catalog connectors:
  Settings → Connector shows the last saved catalog, then refreshes it
  → connect writes a normal MCP server with id connector-{catalogId}

OAuth remote servers:
  POST /api/v1/mcp/servers/{id}/oauth-flows
    → metadata discovery (RFC 9728, 8414)
    → dynamic client registration (RFC 7591), or a configured client id
    → Google hosts can use the stamped client, or COMETLINE_GOOGLE_OAUTH_CLIENT_ID
    → Authorization Code + PKCE
    → tokens at ~/.cometmind/mcp-oauth/{serverId}.json
    → headless refresh at connect time
```

When you sign in to a remote server through **OAuth**, CometMind saves the tokens. The next time it connects, it can refresh the token without opening a browser window.

GitNexus follows `StartOAuth` through `oauth_flow.go` and `oauth_login.go`. Runtime connect uses `connectServer` in `mcp/client.go`.

---

## Flow 10: Coding-harness delegation

```text
Model calls delegate_coding_task tool (only if acp.enabled + harness binary available)
  → DelegateCodingTask.Execute
  → spawn fixed CLI profile for selected harness (opencode / claude / codex)
  → stream harness progress
  → emit subagent_started / subagent_progress / subagent_finished SSE events
  → Cometline renders subagent chat rows/panels
  → result returns to agent loop as tool_result
```

Choose an external coding program (the harness) in Settings → CometMind → **Coding task delegation**. You can change `cometmind.acp.defaultHarness`, but the command-line arguments are fixed. Follow the tool call from `cometmind/internal/tools/subagent/delegatecoding.go` to the runner in `cometmind/internal/acp/runner.go`.

---

## Flow 11: Jobs and scheduled jobs

```text
User/agent/Discord creates job
  → POST /api/v1/jobs
  → jobs.Service persists todo job + job_event
  → user or autonomous worker claims lease
  → worker heartbeats progress and records events
  → complete, release, block, archive, or delete job

Scheduled job:
  → POST /api/v1/scheduled-jobs with run_at or cron_expr
  → scheduler.MaterializeDue creates normal jobs
  → normal job lease/completion path handles execution
```

When a worker claims a job, it gets a **lease** that gives it control of the job for a limited time. While it works, it sends regular **heartbeats** to report that it is still running.

Cometline shows the job board at `/jobs` and checks the server at regular intervals for optional desktop notifications. Discord can propose jobs and send job updates through the gateway.

---

## Flow 12: Discord gateway

```text
Discord message arrives
  → gateway/discord adapter
  → Router.HandleInbound
  → Runner.RunTurn (same agent loop)
  → stream response back to Discord channel/thread
```

The gateway maps each Discord thread to its own CometMind session. `cometmind serve` starts one gateway for each persona that enabled Discord. You can also start a standalone gateway with:

```bash
cometmind gateway run --platform discord
```

GitNexus links `Router.HandleInbound` → `Runner` interface in `gateway/router.go`.

---

## Flow 13: Packaging

```text
make package
  → build cometmind → cometmind/dist/cometmind
  → pnpm build → cometline/build (static SvelteKit)
  → electron-builder packages renderer + sidecar extraResource
  → production app serves via app://bundle protocol
```

Electron normally bundles app files in an asar archive. The build lists the sidecar as an `extraResource` because it needs to run separately. Electron places each `extraResource` next to the archive.

---

## Flow 14: External workspace change → safe preview refresh

```text
Filesystem/Git change under active workspace
  → Electron workspace watcher coalesces paths (300 ms)
  → preload emits `workspace-changed`
  → root layout updates workspace refresh state
  → tree, Git, mentions, and preview surfaces re-fetch as appropriate
  → a clean preview reloads; a dirty editor retains its draft and can show a full-page diff
```

If several files change in quick succession, the watcher groups their paths into one event over a 300 ms interval.

The watcher skips dependency and build directories because they change frequently. A change under `.git` tells the UI to refresh its Git data. The watcher does not sync files.

In the Git panel, use Changes to review diffs and stage, unstage, or discard changes. Graph loads the history from `GET /api/v1/workspaces/git/graph`. When you select Refresh, the app calls `POST /api/v1/workspaces/git/fetch` (`git fetch --all --prune`) and reloads the page. Even if the fetch fails, you still see the local graph. Pushing, checking out a branch, and changing branches or tags are separate actions. Push never forces an update, so Git rejects non-fast-forward pushes.

---

## Flow 15: Cstack mode on one turn

Cstack changes the workflow for a turn without reducing the set of available tools. CometMind saves the session mode as `auto` or `cstack`. If it reads the older value `plan`, it saves it as `cstack`.

```text
Composer chip (Tab)                         /cstack-mode in the composer
        |                                            |
        | persist agent_mode                         | this turn only
        v                                            v
PATCH /api/v1/sessions/{id}              expand slash, send agent_mode=cstack
        |                                            |
        +----------------------->--------------------+
                                   |
                                   v
                    POST /api/v1/sessions/{id}/messages
                                   |
                                   v
                    RunnerForMode adds cstack.Prompt
                                   |
                                   v
                    agent loads the cstack skill
                                   |
                    +--------------+--------------+
                    |                             |
                    v                             v
            update_todos                    ask_user
            (turn checklist)                (blocks until a pick)
                    |                             |
                    +---- dock outside the thread, not a second runtime
```

| Piece | File | Constraint |
|-------|------|------------|
| Mode parse | `cometmind/internal/session/agent_mode.go` | Empty is `auto`. Unknown values fail. `plan` becomes `cstack`. |
| Prompt | `cometmind/internal/cstack/prompt.go` | Names files already on disk. It must not invent a playbook. |
| Slash | `cometmind/internal/cstack/slash.go` | `/cstack-mode` does not change the saved session mode. |
| Pack | `cometmind/internal/cstack/pack.go`, `remote.go` | The bundled snapshot installs offline. Only a newer remote pack is installed, through a staging dir that is swapped in. A failed fetch keeps the installed files and is recorded. A file the user changed is kept. |
| Routes | `cometmind/internal/server/routes.go` | `GET` and `POST /api/v1/cstack/pack` |
| Composer | `cometline/src/lib/features/composer/composer-agent-mode.svelte.ts` | The chip owns the mode after the first bind. A later store snapshot must not snap it back. |
| Slash UI | `cometline/src/lib/features/skills/slash-commands.ts` | `/cstack-mode` sets `agentMode: cstack` for that send only. |

Discord uses the same slash rule in `cometmind/cmd/gateway.go`. If the text starts with `/cstack-mode`, that gateway turn runs in cstack even when the saved mode is `auto`.

Startup calls `cstack.Root`, then `cstack.EnsurePack` in the background with a cancelable context. `Runtime.Close` cancels that fetch and waits for it before it stops workers. The whole fetch also has a one-minute deadline, so shutdown cannot hang on a slow network.

---

## Flow 16: Switch persona space

When you switch **spaces**, you switch to another persona’s chats, jobs, and memories rather than choosing a project folder. CometMind stores the personas. Each client remembers its own open space in `app.personaId`: `cometline-desktop.json` in the desktop app, `localStorage` in a browser. The built-in IDs are `orb`, `minako`, and `souma`. A new profile starts with all three and opens `orb`, but a session created without a persona still stores `minako`.

```text
sidebar radio, or previousSpace / nextSpace
        |
        v
switchSpace(id)                         secondary window uses the same helper
        |
        +-- preview already loaded this id --> reuse that session list
        |
        +-- otherwise --> GET /api/v1/sessions?all=true&persona_id={id}
        |
        v
settingsStore.selectSpace writes app.personaId only
        |
        v
session list and face follow that space
        |
        +-- running in that space --> faceActionFromItems on the current turn
        +-- failed --> error
        +-- unread, and you are not watching --> notify (the .notify-dot)
        +-- not the open space, and idle --> sleep
```

Click a space or use `previousSpace` and `nextSpace` (Command-Option-Left and Command-Option-Right by default). The shortcuts follow the order of `personaRoster.members` and stop at either end. The app no longer supports swiping between spaces.

Back and Forward (`sessionVisitHistory`) use different shortcuts. They follow one shared history stack across all spaces and store the last visit under `cometline:last-active-session-id`. If you return to a chat in another space, the app switches spaces for you.

A running session keeps the persona it was created with. Changing `app.personaId` does not move that run.

`search_space` and `read_space_session` stay in the calling space. `handoff_space` asks another persona. The HTTP path is `POST /api/v1/sessions/{id}/handoffs`. The call returns when the other persona has the question (`session_id`, `status: pending`). It does not wait for the reply. A persona that is not installed is rejected. The Messaged card sits on the reply bubble, not between the two bubbles. Several cards share one gap. The new chat's title is the question, not "New Chat". The reply comes back in a later run on the caller's session. It does not copy the transcript. Owned files can be named in `file_ids`. A later handoff in the same turn can continue `target_session_id`, including asking back. A turn stops after six hops.

---

## What's next

To follow a request in more detail, start with the SDK and then look at the runtime.

The SDK uses **adapters** to convert responses from different large language model (**LLM**) providers into events the runtime can handle.

- [04-comet-sdk.md](./04-comet-sdk.md): LLM adapter layer
- [05-cometmind-runtime.md](./05-cometmind-runtime.md): agent runtime and persistence
