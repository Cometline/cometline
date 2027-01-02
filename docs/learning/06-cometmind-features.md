# 06 — cometmind Features

> **Prerequisite:** [05-cometmind-runtime.md](./05-cometmind-runtime.md)  
> **Next:** [07-cometline-desktop.md](./07-cometline-desktop.md)

These features build on the runtime in [05-cometmind-runtime.md](./05-cometmind-runtime.md). They connect to the agent loop, use settings, or receive messages from other apps through a gateway.

When you send a message, the runtime starts a **turn** and works on your reply. All these features follow the same **streaming contract**: the rules for which events the runtime sends while it works.

---

## Semantic memory

With **semantic memory**, CometMind can find a fact even if you use different words to ask about it.

### What it does

- **Auto-retrieve.** Before each turn, CometMind looks for memories close in meaning to your message and adds them to the system prompt.
- **Auto-extract.** After a conversation ends, new facts are saved.
- **Persona-scoped.** Only the persona that owns a memory can retrieve it. CometMind treats an empty `persona_id` as `minako`. File tools follow a separate rule: they stay inside the workspace, which is the project folder.
- **Compaction.** CometMind can merge or remove old entries that are no longer useful. You can start compaction from Settings → Memory or let it run automatically after extraction.
- **Stale warning.** The prompt labels task outcomes and semantic memories as past records. If a file, command result, or later correction disagrees with a record, the agent follows that evidence instead. The warning does not apply to preferences.

### Code map

| Component | File | Role |
|-----------|------|------|
| Service API | `internal/memory/service.go` | `RetrieveForTurn`, `Search`, and operations to create, read, update, and delete memories (CRUD) |
| Retriever | `internal/memory/retriever.go` | Searches embeddings and selects the top-k matches |
| Extractor | `internal/memory/extractor.go` | Fact extraction after a turn |
| Embeddings | `internal/memory/embedder.go` | Vector generation |
| Compactor | `internal/memory/compactor.go` | Memory compaction |
| DB | `internal/db/schema.sql` | `memories` table |

To compare two pieces of text, the embedder turns each one into a vector, or list of numbers. The retriever compares these **embeddings** and keeps the k closest matches (the **top-k**).

GitNexus is the code index for this repository. Process `proc_198_search` follows `Service.Search` → `retriever.search` → `retriever.retrieve`.

### Flow

```text
Before turn:
  RetrieveForTurn(session, userMessage)
    → embed query
    → cosine search against that persona's memories
    → format top-k into system prompt section
    → emit memory_injected

After turn:
  extractor analyzes user + assistant messages
  → create/update memory rows with embeddings
  → emit memory_updated
  → optional auto-compaction (CompactionOnExtract)
```

During **cosine search**, the retriever ranks memories by how closely their embeddings match the query embedding. If you enable `CompactionOnExtract`, CometMind also runs compaction after it extracts new facts.

### Compaction

| Surface | Detail |
|---------|--------|
| Settings actions | Preview or run compaction from Settings → Memory |
| API | `POST /api/v1/memories/compaction-preview`, `POST /api/v1/memories/compaction-runs` |
| SSE | The desktop app often receives `memory_compaction_completed` through `GET /api/v1/events` and shows a brief notification (a toast). |
| Live settings | `PUT /api/v1/memories/settings`, together with saving the JSON file |

Other programs can preview or start compaction through the HTTP API. To find out when it finishes, they can keep one connection open and receive updates through Server-Sent Events (SSE).

The desktop renderer reads the memory settings for the UI from `cometmind.memory`, which CometMind serves from `cometline-settings.json`. You can find its helpers, `defaultMemorySettings` and `resolveMemorySettings`, in `cometmind.ts`.

### Current memory lifecycle

When CometMind retrieves a memory, it labels it for the prompt. For example, it may present a record as a preference, a piece of semantic knowledge, or a task outcome.

Each memory also has an effective weight, so some records count more than others.

After the visible turn ends, CometMind extracts facts asynchronously. It can update or compact records in the background without making the chat wait. The runtime limits how much of this work can run at once.

The chat reducer applies events to the chat view so you can see which memories the current turn used. The app shell listens for SSE events across views, so it can report background updates and compaction results even outside the chat.

`WithPersona` binds reads and manual writes to the session's stored persona, not to a persona a tool argument names. Compaction merges only rows that share that owner.

---

## Agent Skills

### What they are

To reuse a set of instructions, save the prompt template in a skill’s `SKILL.md` file. Start the file with a header called **frontmatter**. It uses YAML to store fields such as `name` and `description` in plain text.

### Discovery paths

1. `~/.cometmind/skills/{name}/SKILL.md` for global skills.
2. `{workspace}/.agents/skills/{name}/SKILL.md` for skills specific to a workspace.
3. `{workspace}/.claude/skills/{name}/SKILL.md` for Claude-style skills.
4. Optional OpenCode or Claude Code skill folders that you choose in settings.

Use the global folder if you want a skill to be available in every workspace.

### Invocation

You can start a skill from a desktop chat or a Discord message.

- In the desktop chat, type `/{skill-name}` in the message box (the composer).
- Built-in slash commands live in `cometline/src/lib/features/skills/slash-commands.ts`:
  - `/change` forks the current session so you can continue in a new session in another workspace.
  - `/clear` removes the saved chat history (the transcript) but keeps the session title.
  - `/compact` shortens the current session context. It does not compact semantic memory.
  - `/cstack-mode` runs this message in cstack. It does not change the saved session mode.
  - `/create-skill` drafts a skill for review.
  - `/model` switches the model for the current session.
  - `/job` claims a ready job.
- On Discord, the same slash syntax works when the bot is mentioned.

### Code map

| Component | File |
|-----------|------|
| Registry | `internal/skills/skills.go`. Methods: `Find`, `SkillMarkdown` |
| Tools | `load_skill`, `read_skill_file`, `write_skill`, and draft skill tools in the tools registry |
| API | Routes for listing, deletion, export, sync, and draft review |
| Drafts | `internal/skills/drafts.go`, `/api/v1/skill-drafts/*` |
| Background review | `internal/turnreview/service.go` |
| Frontend filter | `slash-commands.ts`, with relevance scoring |

As you type, the filter ranks skills by how closely their names match your input.

Agent tools and `cometmind skills show` load skill content. HTTP routes manage listing, export, deletion, sync, and drafts.

Cometline can save generated skills as drafts in `~/.cometmind/skill-drafts/`. Review a draft on the drafts tab at `/skills`. When it’s ready, promote it to move it into `~/.cometmind/skills/{name}/SKILL.md`.

### Skill review and the personal wiki

After each successful turn, the runner calls `OnTurnFinished`. That notifies the one `turnreview.Service` that all runners in the process share. The service counts activity in user chats and starts a hidden review when a model is available:

- After 10 steps that called tools, a skill review looks for a lesson you could use again. It may write a skill with `self-improvement` as its origin.
- After 10 turns, a wiki review may save a useful conclusion from the latest turn to the personal wiki.

Only one review runs at a time. If more become due, the service keeps the newest one waiting. The others become eligible again on their session’s next turn. `Runtime.Close` stops any review in progress.

The review runs as a `skill_review` child through `internal/hiddenchild`. That package creates a temporary hidden session, runs the agent, collects its tool calls, and then deletes the session. The review never appears as a normal chat turn. The skill curator uses the same package when it merges skills.

For longer notes, use the personal wiki at `~/.cometmind/wiki/`. It’s separate from the short facts in semantic memory. File tools accept `@runtime/wiki`, but the shell cannot expand `@runtime`, and `run_command` rejects commands that contain it. The built-in `llm-wiki` skill turns sources into wiki pages. For a read-only lookup, `query-wiki` checks `index.md` and a few relevant pages.

On the Skills page, you can filter by tag and see which skills the review just wrote. For self-improvement skills, `internal/skillcurator` starts tracking inactivity automatically. After 30 days without use, it can archive a skill and then delete it 10 days later. The page shows when the skill expires. Loading it again restarts the archive timer, and pinning it prevents expiry.

The Skills page has tabs for drafts, skills, and archived skills. Press the desktop shortcut again to cycle through them. You can still read archived skills until CometMind deletes them.

If a skill has `disable-model-invocation: true`, it stays out of the normal skill list. Cstack mode shows these user-invoked skills separately. The agent must not suggest one on its own and may load it only when the user or a playbook step names it.

---

## Cstack workflow mode

Switching from Auto to **Cstack** adds a workflow prompt but leaves the full tool list available. Cstack does not put the agent in a sandbox.

The old `plan` value is retired. `ParseAgentMode` still accepts `plan` and stores `cstack`. A fork always starts in `auto`. A child session inherits the parent mode.

### Two ways to enter

| Entry | What it changes | Where |
|-------|-----------------|-------|
| Session mode | Every later turn, until you switch back | `sessions.agent_mode`. The composer chip calls `PATCH /api/v1/sessions/{id}` with `agent_mode`. |
| One turn | That message only. The saved session mode stays | `/cstack-mode` in the composer, or the same slash text on Discord |

`/cstack-mode` does not change the session default. The desktop composer expands it in `slash-commands.ts` and sends `agent_mode: cstack` for that turn. The gateway does the same in `cmd/gateway.go` when `cstack.ParseSlash` matches.

### What the agent is asked to do

The prompt comes from `cstack.Prompt` in `internal/cstack/prompt.go`. The root skill is `internal/skills/builtin/cstack/SKILL.md`.

```text
session mode is cstack, or this turn used /cstack-mode
        |
        v
load the cstack skill first
        |
        v
match one file name under ~/.cometmind/cstack/playbooks/
        |
        +-- no match --> do the task; do not invent a playbook
        |
        +-- match --> copy those steps into update_todos
                         |
                         v
              read a principle only if the playbook names it
                         |
                         v
              ask_user only when the user must pick
```

The agent uses `update_todos` to write a checklist for the turn. When you need to make a choice, `ask_user` pauses for your answer. The UI adds the Other option, so the agent must leave it out of the list it sends.

CometMind keeps the checklist in `internal/interact.TodoStore` and pending questions in `internal/interact.Gate`. Both use memory rather than SQLite. You have up to 30 minutes to answer a question.

Both the desktop and mini windows show the question card and todo list outside the thread. When a tool has its own panel there, its row stays folded in the transcript.

### Where the files come from

Startup creates `~/.cometmind/cstack/` and the folders `playbooks`, `principles`, `skills`, and `agents`.

```text
app start
   |
   +-- cstack.Root()
   |      finish or undo a swap a crash interrupted
   |      no pack recorded, or the bundled snapshot is newer
   |        --> install the bundled snapshot
   |
   +-- cstack.EnsurePack(ctx) in the background, one try, one deadline
          |
          +-- offline, fetch fails, or shutdown --> keep the installed files, record the error;
          |                                         Close cancels and waits for this fetch
          |
          +-- same or older version --> nothing to install
          |
          +-- newer version --> download every file, build cstack.staging, swap it in
```

The bundled snapshot is `internal/cstack/snapshot/`, a copy of `github.com/Cometline/cometline-cstack` embedded in the binary. `snapshot/source.json` names the commit. `scripts/refresh-cstack-snapshot.sh` refreshes it. Only a `.md` file under those four folders is installed. A path with `..` is skipped.

A file is replaced only when it is missing, still matches the hash the app wrote, or matches a body the pack or the app ever shipped. A file the user changed is kept, listed in `kept_edits`, and gets the new body next to it as `<name>.new`. A deleted pack file comes back on the next install.

Settings → Connector → Official Skill Plugin shows the installed version, whether it is the bundled copy (with its date) or came from cometline-cstack, a failed update check, and the kept files by path. Update calls `POST /api/v1/cstack/pack`. A check without installing calls `GET /api/v1/cstack/pack?check=1`.

### Skill discovery

`DefaultRoots` also scans `~/.cometmind/cstack/skills`. Those skills are part of the pack. A playbook can name one. The normal Available Skills list does not include user-invoked skills. Cstack mode lists them separately.

---

## MCP client

### What it does

CometMind connects to external servers through the Model Context Protocol (MCP). Their tools become part of the main agent’s tool surface, the set of actions it can take.

When the main agent starts a research or coding subagent inside CometMind, that subagent can use MCP tools too. An external coding program (a harness) runs in a separate child process and does not get those tools.

### Configuration

Open Settings, then Connector. The data is still stored in `cometmind.mcp` inside `cometline-settings.json`. You can import a Cursor-style `mcp.json`.

After the Mac wakes, `POST /api/v1/mcp/recovery-runs` asks CometMind to reconnect enabled servers left in a transient error. A lid close does not kill the process, so a server can still look connected until the next ping. Auth, config, and missing-binary errors are left for the user. Recovery does not stack if one is already running.

The Connector page also loads a remote catalog of verified connectors from `cometline-connector`. The page shows the last saved catalog at once. It then refreshes that catalog in the background. If the fetch fails, the saved catalog stays on screen. Connecting a catalog card writes a normal MCP server. The server id is `connector-{catalogId}`. A card marked unavailable stays visible, but you cannot connect it.

### Transports

Choose a transport based on how CometMind connects to the server:

| Transport | Use case |
|-----------|----------|
| `stdio` | Use this for a local server that CometMind starts as a subprocess. |
| `http` | Use Streamable HTTP for remote connections. This is the recommended option for OAuth. |

If an older settings file specifies `sse`, CometMind changes it to `http` when it loads the file.

### Tool naming

Connected tools still have names like `mcp_{serverId}_{toolName}`. Characters that are not allowed become `_`.

Instead of adding every remote tool to the native list, CometMind gives the agent two local tools. The prompt reminds the agent to call `search_mcp_tools` to load matching schemas before calling the chosen tool with `use_mcp_tool`. Search returns up to 5 matches by default, with a maximum limit of 8. An exact tool name ranks above a keyword match.

### OAuth (remote servers)

When a remote server uses **OAuth**, you approve access in your browser. CometMind handles the rest of the authorization process according to the OAuth specifications:

```text
Protected Resource Metadata (RFC 9728)
  → Authorization Server Metadata (RFC 8414)
  → Dynamic Client Registration (RFC 7591)
  → Authorization Code + PKCE
  → loopback callback http://localhost:1456/mcp/oauth/callback
```

With **PKCE**, the app must prove that it started the login before it can exchange the code for a token. The browser sends the result back through a **loopback** address, so the callback stays on your computer.

| Storage | Path |
|---------|------|
| Access and refresh token | `~/.cometmind/mcp-oauth/{serverId}.json` |
| Client identity and token endpoint | `~/.cometmind/mcp-oauth/{serverId}.client.json` |

When you connect, CometMind first tries a headless token refresh. Your browser opens only if that attempt fails.

Scope selection prefers an explicit override. If that override is empty, it uses the scopes from protected-resource metadata. `offline_access` is added only when the authorization server advertises it and the request does not already include it. Some OIDC servers omit the refresh token unless that scope is requested.

For a remote server with a URL, you can start OAuth directly from the Connector row without opening the editor. Select Connect if you’re signed out or Re-auth if you’re signed in. Both call `POST .../oauth-flows`. Local `stdio` servers have no OAuth button.

Some servers do not support dynamic client registration. Google MCP hosts are one example. For those hosts, the release build can stamp a shared Google OAuth client id and secret. A local build can set `COMETLINE_GOOGLE_OAUTH_CLIENT_ID` and `COMETLINE_GOOGLE_OAUTH_CLIENT_SECRET` instead. A server can also store its own client id, secret, and scopes. Dynamic registration is still used when the server supports it and no manual client id is set.

### Code map

| Component | File |
|-----------|------|
| Manager | `internal/mcp/manager.go` |
| Client connect | `internal/mcp/client.go`. Method: `connectServer` |
| OAuth refresh | `internal/mcp/oauth.go`. Method: `LoadOAuthToken` |
| OAuth flow | `internal/mcp/oauth_flow.go`, `oauth_login.go` |
| API | `/api/v1/mcp/servers`, `/tools`, connection-tests, oauth-flows |

GitNexus follows `StartOAuth` through the metadata discovery helpers in `oauth_flow.go`.

### Management API

| Endpoint | Purpose |
|----------|---------|
| `GET /api/v1/mcp/servers` | Connection status |
| `GET /api/v1/mcp/tools` | Tool preview |
| `POST .../connection-tests` | Test the connection |
| `POST .../reconnection-runs` | Reconnect the server |
| `POST .../oauth-flows` | Start OAuth |

---

## Coding task delegation (harness)

### What it does

When the agent calls `delegate_coding_task`, CometMind starts an external coding program (a harness) from the command line. You can find the implementation in `cometmind/internal/acp`.

CometMind uses a fixed, non-interactive CLI profile so the program can run without stopping to ask questions.

You choose the harness. CometMind sets the command, arguments, and permission flags for you and does not let you edit them.

Supported harnesses are `opencode`, `claude`, and `codex`.

In contrast, coding subagents that run inside CometMind use native `CodingSurface` tools to edit files and run commands without starting a harness.

### User experience

```text
You: Refactor the auth module
Agent: I'll delegate this to OpenCode...
  [subagent_progress events stream in]
OpenCode: Done — refactored auth.go...
  [subagent_finished]
Agent: Here's a summary of what changed...
```

### Configuration

Open Settings, then App, then **Coding task delegation**. The data is stored under `cometmind.acp` in `cometline-settings.json`:

```json
{
  "enabled": false,
  "defaultHarness": "opencode"
}
```

- `enabled` defaults to **false**. Native coding tools are preferred until the user turns the harness on.
- When CometMind migrates an older settings file, it ignores any `command` and `args` values you supplied. It uses the fixed commands in `acp/runner.go` instead:
  - OpenCode: `opencode run --format json --auto`
  - Claude Code: `claude -p --output-format stream-json --verbose --dangerously-skip-permissions`
  - Codex: `codex exec --json --dangerously-bypass-approvals-and-sandbox`

### Code map

| Component | File |
|-----------|------|
| Harness runner | `internal/acp/runner.go`. `DefaultHarnessConfig`, `commandArgs` |
| Tool | `internal/tools/subagent/delegatecoding.go`. Registered only when ACP is enabled and the binary is available |
| SSE events | `subagent_started`, `subagent_progress`, `subagent_finished` in `event/event.go` |
| Frontend | `SubagentMessageRow.svelte`, `SubagentPanel.svelte`, and chat transcript helpers |
| Subagent runner | `runtime.SubagentRunnerFor` |

---

## Discord gateway

### What it does

The same agent runtime can run as a Discord bot. Each thread has its own session.

### Features

- Use `require_mention` to control whether users must mention the bot.
- Limit access to the users and channels on your allowlist.
- Continue each thread in its own saved session.
- Run slash commands such as `/compact` or start a skill.
- Use the same memory and tool sandbox as the desktop app. The sandbox limits where tools can act.

### Code map

```text
cometmind/internal/gateway/
├── router.go          Router.HandleInbound → Runner.RunTurn
├── agent_runner.go    TurnRunner interface
├── run_tracker.go     Session leases for gateway runs
└── discord/
    ├── adapter.go     Discord event adapter
    ├── messages.go    Message handling
    ├── commands.go    Slash commands
    └── job_proposal.go
```

Each persona can have its own bot, set up under Settings → Personas → Agent. `internal/gatewaysup` runs inside `cometmind serve`. It starts one `gateway run --persona <id>` process for each enabled bot, restarts a bot when its settings change, and stops them all when `serve` stops. If a bot exits unexpectedly, the supervisor tries again up to five times and waits longer each time. `GET /api/v1/gateways` reports the status of each bot.

A persona’s gateway enforces that persona’s own allowlist for messages, slash commands, and buttons. Its sessions and job notifications stay in that persona’s space.

You can also run a standalone bot. Before you run `cometmind gateway run --platform discord`, set `DISCORD_BOT_TOKEN` in your shell. This environment variable lets you pass the token to the bot from outside the program. Its config is in the `cometmind.gateway.discord` section of the settings JSON.

---

## Jobs, scheduler, and autonomy

Some tasks take longer than one chat turn. CometMind keeps them in a durable queue so the jobs are still there when the process starts again.

### Job lifecycle

A job can be `todo`, `ongoing`, `done`, or `blocked`. When a worker claims a job, it gets a lease that gives it control for a limited time. During that time, it sends regular heartbeats to show that it’s still working. The worker can complete, release, block, archive, or delete the job. CometMind records every status change in a `job_events` row.

You only see a job in the space of the persona that owns it. CometMind treats an empty `persona_id` as `minako`.

### Scheduled jobs

When you schedule work, you set a rule for when to create a job. Use `run_at` to run it once or write a cron rule in `cron_expr` to repeat it.

When the scheduled time arrives, `scheduler.MaterializeDue` creates a regular job row. From there, a worker claims a lease and finishes the job just as it would for any other task.

If the app was closed when a job was due, the scheduler catches up on startup before waiting for the next check. `missedWhileOffline` counts a run as missed if `next_run_at` is more than one polling interval in the past. A delay of just a few seconds still counts as the same run and does not clear an open job.

To run a schedule immediately, call `POST /api/v1/scheduled-jobs/{id}/runs`. It first clears any open job from the previous run so an overdue schedule won’t stay due forever. It then advances a recurring schedule to the next cron time or marks a one-time schedule as fired.

### Autonomous worker

When you enable the autonomous worker, `internal/autonomy` checks for ready jobs at regular intervals. It can start an agent session without waiting for another message from you. The worker runs that turn through `turn.Service`.

Each session uses the configured model and provider to contact the model service. The configured step limit caps the number of steps the agent can take in that session.

| Component | File |
|-----------|------|
| Jobs service | `internal/jobs/` |
| Scheduler | `internal/scheduler/` |
| Autonomous worker | `internal/autonomy/` |
| API | `/api/v1/jobs`, `/api/v1/scheduled-jobs` |
| Desktop UI | `cometline/src/lib/features/jobs/`, `/jobs` route |
| Retention | `internal/retention/retention.go`. `Runner.Run` deletes old data. `serve` and the Discord gateway start periodic maintenance. |
| Progress hook | `internal/agent/job_progress_hook.go`. It sends progress during agent runs. |

Both `serve` and the Discord gateway start regular cleanup runs. On each run, the retention rules determine which old records to delete.

You can configure this work in `cometmind.jobs`, `cometmind.autonomy`, `cometmind.scheduler`, and `cometmind.storage`. For example, the jobs reconcile interval controls how often the worker checks the queue.

`Runtime.Reload` applies a new interval, changes to autonomy, and most related settings while CometMind keeps running. You don’t need to restart the sidecar, the CometMind process that the desktop app starts.

---

## Context compaction

When a chat gets long, **context compaction** shortens the older part of the transcript. Unlike memory compaction, it works on the conversation rather than on saved facts.

The prompt and reply share the model’s **context window**. The model measures both in tokens, the small pieces of text it processes.

CometMind first calculates the step output limit as `min(current model output limit, 32,000)`. It reserves that many tokens or 20,000 tokens for the reply, whichever is larger. If the prompt won’t fit in the remaining space, CometMind compacts it.

| Component | File |
|-----------|------|
| Agent compaction | `internal/agent/compaction.go` |
| Session helpers | `internal/session/compaction.go` |

During a turn, CometMind starts compaction when the context crosses the configured budget thresholds. You can see this in `turn_status` when the phase changes to `compacting_context`.

To shorten the current session yourself, type `/compact` in the desktop composer or on Discord. Manual compaction uses the recent token window and leaves semantic memory alone.

---

## Assistant media and screen capture

After saving an image, the runtime can send an `assistant_image` event over SSE. While the session exists, the chat loads the image bytes from `GET /api/v1/sessions/{id}/media/{mediaId}`.

The gallery at `/gallery` uses a separate catalog with one database row per media file. It calls `GET /api/v1/media` to list rows marked as ready and `GET /api/v1/media/{id}/content` to load the file contents.

If you delete a session, clear a transcript, or delete an empty workspace, the gallery keeps its files. The same applies when retention rules remove old data. These operations set `session_id` and `workspace_id` to null but leave the files in `~/.cometmind/media/{storage_session_id}/`.

If the original session is gone, the gallery shows a warning. Only `DELETE /api/v1/media/{id}` removes the file and leaves a tombstone in the catalog to mark the row as deleted.

To capture your screen, CometMind contacts Electron’s capture bridge over a loopback connection. Electron checks the operating system’s screen-recording permission, lists the available capture targets, and limits image size and cropping.

Taking a screenshot does not give the agent general access to the renderer or to Node, the JavaScript runtime that can read files and start processes.

---

## Inline artifacts

The main agent can call `render_artifact` to show an interactive visual in the chat. It sends a `title` of up to 120 characters and `html` of up to 256 KiB. The HTML must be self-contained, with only inline CSS and JavaScript.

The tool in `internal/tools/interact/render_artifact.go` only checks the input and returns `Preview ready`. The HTML stays in the saved tool call, so the app can draw the preview live or when you reopen the chat. Subagents and inbox runs do not get this tool. See Inline artifacts in [08-cometline-frontend.md](./08-cometline-frontend.md) for how the app shows it safely.

---

## Agent-editable settings tools

The parent agent can use `list_settings`, `get_settings`, and `patch_settings` to work with `cometline-settings.json`. It can read and change settings, but the tools hide API keys from their output.

`patch_settings` goes through the same `runtimesettings` service as the Settings UI, so the two never write at the same time. `settingsapply.Classify` decides whether to reload settings or stop and restart the gateway. The tools reject `appearance`, `shortcuts`, and `app` because these keys belong to the client, and `personas` because personas have their own tools.

---

## Prompt index

To see how CometMind builds a prompt, follow `PromptIndex` and `JobPromptIndex` from `internal/runtime/runner.go`.

On each turn, the prompt index chooses what to include in the system prompt from the persona’s SOUL, workspace context, retrieved memories, and loaded skills.

The SOUL describes the assistant’s character. The persona that owns the session determines which SOUL CometMind loads. The built-in texts are embedded from `internal/persona/souls/`.

`COMETMIND_SYSTEM_PROMPT_PATH` replaces every persona’s SOUL for that process. A runtime without the desktop app can also set `cometmind.systemPromptPath` for personas that have no saved SOUL. Desktop installs ignore that setting.

---

## Persona spaces

When you open a persona’s **space**, you see that persona’s chats, jobs, gallery entries, and memories. The workspace still determines which project folder the file tools can use.

The desktop default is `orb`. CometMind still stores an empty persona as `minako`. A list that omits `persona_id` can include every space when `all=true`. Pass `persona_id` when the UI must stay in one space.

`internal/persona` owns the roster and stores each persona’s profile, SOUL, avatar, and preferences in SQLite. The app reads them from `/api/v1/personas` and reloads on the `personas_changed` event. `persona.Service` is the only code that writes persona data. On its first start, CometMind copies personas that older versions kept in `cometline-desktop.json` and `~/.cometmind/personas/`.

Settings → Personas keeps `orb` on the resident list. The first time `serve` starts on a new profile, CometMind installs Minako and Souma with the shipped SOUL, an empty job, and `f:minako:cobalt` or `f:souma:cobalt` as the avatar token. Existing profiles keep their roster. You can delete either one, and Add installs it again. Orb uses `f:circle:cobalt`. A saved image or custom token takes precedence over the default.

CometMind records the persona on both jobs and scheduled jobs. If the job’s persona is empty, CometMind reads it as `minako`.

### Faces

To display a geometric face, the app reads a short token rather than a PNG path. Use `f:shape:color` for the resting expression. To choose an expression, use `f:shape:expression` or `f:shape:expression:color`. Orb starts with `f:circle:cobalt`, but your saved choice overrides the built-in token. The app accepts a short alias if it resolves to a real face and rejects unknown faces.

`face-action.ts` chooses an expression for the current turn. While the assistant is thinking or composing, the live phase on its row takes priority over any later pending tool row. For `ask_user`, the face shows `waiting`. MCP tools use `mcp` (a wrench in the palette color), and local tools use `tools`. If a tool is still pending after `TOOL_SWIRL_AFTER_MS` (4000), the face shows `swirl`.

`faceActionForSpace` chooses the sidebar expression. For a running chat, it uses the current turn if the transcript is open or the live phase from `noteSpacePhase` if you’re viewing another space. A failed space shows `error`. An unread space in the background shows `notify`. Other inactive spaces sleep, while the open space rests on `idle`.

When you switch spaces or sessions, the app may unmount the face or just hide it with `content-visibility`. If it unmounts, `createFaceMotion` saves the spring state by seed so the animation can resume on the next mount. If the thread is only hidden, the animation loop keeps running without waiting for the next blink.

All faces that follow the cursor share one window `pointermove` listener and one animation frame through `trackFaceGaze`. As each SVG turns with CSS `rotateX` and `rotateY`, the eyes move within the face.

Type `#Name` in the composer to mention a persona. The name appears as a chip without switching spaces.

### Asking another space

Use `search_space` and `read_space_session` to read chats in the calling space without running them. To ask another persona on the same runtime for help, use `handoff_space` or `POST /api/v1/sessions/{id}/handoffs`. Both go through `handoff.Service.Ask` in `internal/handoff`. Only `cometmind serve` creates that service, so the CLI and Discord do not offer `handoff_space`.

The target persona must be installed. A shipped SOUL is not enough. The call returns as soon as the persona receives the question, so the card contains `session_id` and `status: pending` but no reply. The transcript stays in the original chat. Use `file_ids` to share owned files the target may read.

By default, a handoff continues the chat that the caller last used with that persona. Set `target_session_id` to choose a chat or `new_session` to open another. A new chat takes its title from the question. All handoffs that grow out of one request share a limit of six hops, including questions back to the caller.

When the target finishes, `turn.Service.Notify` queues the result for the caller’s session. The result has `session_id`, `status`, and either `reply` or `error`. The caller’s running turn takes the result, or a follow-up turn starts if the session is idle. Stopping the caller’s run also cancels the handoffs it is waiting for. Show the user the persona name and chat title instead of the ids.

The Messaged card appears on the reply bubble rather than between the two messages. The first card shares a row with Copy. If several cards appear together, the app keeps the same 8px gap between them. A card with no reply to attach to gets its own row.

Every installed persona can call `save_persona` in its main chats to create a persona or edit itself or another persona. Only `orb` can edit `orb`. In Discord the tool is offered only when the gateway has an allowed-users list. The tool cannot delete personas. It saves the name, the SOUL, and the job description used for handoffs through `internal/persona`, and omitted fields keep their values. Changes apply at once. The replaced SOUL goes to history, where the user can restore it in Settings → Personas. Older versions asked the user to approve SOUL proposals. A proposal that was still waiting is now kept in that history. If the job field is empty, leave it empty.

Orb's own job is one prompt sentence, not an internal role label: `Hands work out only when another job matches`. `internal/persona/roster.go` defines that sentence. A saved profile can replace Orb's display name and job. An empty persona id is still `minako`.

---

## Feature interaction diagram

The diagram shows how these features connect to `agent.Runner.Run`.

```mermaid
flowchart TB
    subgraph AgentLoop["agent.Runner.Run"]
        MEM[Memory retrieve]
        SKL[Skills / prompt index]
        LLM[StreamMessage]
        TOOLS[Tool registry]
    end

    MEM --> LLM
    SKL --> LLM
    LLM --> TOOLS
    TOOLS --> BUILTIN[Built-in file/cmd tools]
    TOOLS --> MCP[MCP tools]
    TOOLS --> ACP[delegate_coding_task harness]
    TOOLS --> SKILL_TOOLS[load_skill / write_skill / skill drafts]
    TOOLS --> JOB_TOOLS[job tools]

    subgraph Gateways
        HTTP[HTTP/SSE server]
        DISCORD[Discord gateway]
        JOBS[Jobs/scheduler/autonomy]
    end

    TURN[turn.Service]
    HTTP --> TURN
    JOBS --> TURN
    TURN --> AgentLoop
    DISCORD --> AgentLoop
    AgentLoop -->|OnTurnFinished| REVIEW[turnreview.Service]
```

---

## What's next

[07-cometline-desktop.md](./07-cometline-desktop.md) explains how Electron starts CometMind. It also explains how Electron connects native OS features to the renderer.
