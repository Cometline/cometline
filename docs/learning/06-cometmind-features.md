# 06 — cometmind Features

> **Prerequisite:** [05-cometmind-runtime.md](./05-cometmind-runtime.md)  
> **Next:** [07-cometline-desktop.md](./07-cometline-desktop.md)

These features are built on the core runtime in [05-cometmind-runtime.md](./05-cometmind-runtime.md). Each one connects to the agent loop, to settings, or to the gateway. None of them break the streaming contract.

A **streaming contract** is the rule for events sent while a reply is still running. A **gateway** receives messages from another app. A **turn** is one user message plus the work to answer it.

---

## Semantic memory

**Semantic memory** stores facts by meaning, not only by exact words.

### What it does

- **Auto-retrieve.** Before each turn, relevant memories are added to the system prompt. **Relevant** means close in meaning to the current message.
- **Auto-extract.** After a conversation ends, new facts are saved.
- **Persona-scoped.** A memory belongs to one persona. An empty `persona_id` is read as `minako`. Another space does not retrieve it. A **workspace** is still one project folder. File tools stay inside it.
- **Compaction.** Stale entries can be merged or removed. **Stale** means old or no longer useful. You can run this from Settings → Memory. It can also run automatically after extraction.
- **Stale warning.** Task outcomes and semantic memories are marked in the prompt as past records. A file, a command result, or a later correction wins. Preferences are not marked that way.

### Code map

| Component | File | Role |
|-----------|------|------|
| Service API | `internal/memory/service.go` | `RetrieveForTurn`, `Search`, and CRUD |
| Retriever | `internal/memory/retriever.go` | Embedding search, and top-k selection |
| Extractor | `internal/memory/extractor.go` | Fact extraction after a turn |
| Embeddings | `internal/memory/embedder.go` | Vector generation |
| Compactor | `internal/memory/compactor.go` | Memory compaction |
| DB | `internal/db/schema.sql` | `memories` table |

An **embedding** is a list of numbers that stands for text. A **vector** is that same list. **Top-k** means the k closest matches. **CRUD** means create, read, update, and delete.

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

**Cosine search** ranks memories by how close their embeddings are. `CompactionOnExtract` is automatic compaction after extraction.

### Compaction

| Surface | Detail |
|---------|--------|
| Settings actions | Preview or run compaction from Settings → Memory |
| API | `POST /api/v1/memories/compaction-preview`, `POST /api/v1/memories/compaction-runs` |
| SSE | `memory_compaction_completed`. Often read from `GET /api/v1/events`. That path shows memory toasts. It is not only the chat reducer. |
| Live settings | `PUT /api/v1/memories/settings`, together with saving the JSON file |

**SSE** means Server-Sent Events. The server pushes events on one open connection. A **toast** is a short notice on screen. A **reducer** is code that applies events to UI state. An **API** is the HTTP interface other programs call.

Settings live in `cometmind.memory` inside `cometline-settings.json`. Renderer helpers are in `cometmind.ts`. The helpers are `defaultMemorySettings` and `resolveMemorySettings`. The **renderer** is the desktop page that shows the UI.

### Current memory lifecycle

Retrieved memories are classified for presentation. Examples are preference, semantic knowledge, and task outcome. They carry an effective weighting. They are not a list of equal facts.

**Presentation** means how a memory is labeled when it is used. **Effective weighting** means some memories count more than others.

Extraction runs after the visible turn. It is bounded across the runtime. **Bounded** means the runtime limits how much work can run at once. It may update or compact records in the background. The chat does not wait. That background work is **asynchronous**.

The chat reducer shows retrieval for the current turn. Runtime SSE at layout level handles background updates and compaction feedback. **Layout level** means the app shell, not only the chat view.

`WithPersona` binds reads and manual writes to the session's stored persona, not to a persona a tool argument names. Compaction merges only rows that share that owner.

---

## Agent Skills

### What they are

Skills are reusable prompt templates. Each skill is a `SKILL.md` file. The file starts with YAML frontmatter. **YAML** is a text format for small structured fields. **Frontmatter** is the header block at the top. It includes `name` and `description`.

### Discovery paths

1. `~/.cometmind/skills/{name}/SKILL.md`. These are global skills.
2. `{workspace}/.agents/skills/{name}/SKILL.md`. These are workspace skills.
3. `{workspace}/.claude/skills/{name}/SKILL.md`. These follow the Claude style.
4. Optional OpenCode or Claude Code skill roots. These paths are set in settings.

**Global** means available in every workspace.

### Invocation

**Invocation** means how a skill is started.

- In chat, type `/{skill-name}` in the composer. The **composer** is the box where you type.
- Built-in slash commands live in `cometline/src/lib/features/skills/slash-commands.ts`:
  - `/change` forks this session into another workspace. A **fork** is a new session started from this one.
  - `/clear` clears the transcript and starts fresh. The session title stays. A **transcript** is the saved chat text.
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
| Frontend filter | `slash-commands.ts`, with relevance scoring |

**Relevance scoring** ranks matches. A closer name match ranks higher.

Agent tools and `cometmind skills show` load skill content. HTTP routes manage listing, export, deletion, sync, and drafts.

Generated skills can be written as drafts under `~/.cometmind/skill-drafts/`. Review them in Cometline at `/skill-drafts`. Then promote a draft into `~/.cometmind/skills/{name}/SKILL.md`. **Promote** means move the draft into the real skills folder.

### Skill review and the personal wiki

After a user chat reaches 10 model iterations, and a model is available, CometMind can start a hidden skill review. The review kind is `skill_review`. It looks for a reusable lesson. It may write a skill whose origin is `self-improvement`. That review is not a normal chat turn. It does not appear as one.

A separate personal wiki lives at `~/.cometmind/wiki/`. In file tools, that path is `@runtime/wiki`. The shell does not expand `@runtime`. `run_command` rejects a command that contains it. The built-in `llm-wiki` skill ingests sources and compiles pages. `query-wiki` only reads `index.md` and a few pages. It does not write. The wiki stores longer notes. Semantic memory stores short facts. They are not the same store.

The Skills page can filter by tag. It also marks skills that the review just wrote. Self-improvement skills have a lifecycle in `internal/skillcurator`. An unused skill can be archived after 30 days. An archived skill can be deleted 10 days later. A pinned skill does not expire. Loading the skill again restarts the archive clock. The page shows an expiry label. The user does not have to archive the skill first. The clock starts on its own.

The page tabs are drafts, skills, and archived. Archived skills stay readable until the delete clock ends. The desktop shortcut that opens Skills cycles those tabs on a later press.

A skill with `disable-model-invocation: true` is user-invoked. It stays out of the normal skill list. Cstack mode lists those skills in a separate block. The agent may load one only when the user names it, or when a playbook step names it. Do not offer it on your own.

---

## Cstack workflow mode

**Cstack** is a way of working, not a sandbox. Auto and cstack share the full tool list. Cstack adds a workflow prompt. It does not remove tools.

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

`update_todos` writes the turn checklist. `ask_user` waits for a real choice. The UI adds Other. The agent must not add that option itself.

Todos live in memory in `internal/interact.TodoStore`. Questions wait in `internal/interact.Gate`. They are not SQLite rows. A question waits up to 30 minutes.

The desktop docks the question card and the todo list outside the thread. A tool row that already has that dock stays folded in the transcript. The mini window shows the same chrome.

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

CometMind connects to outside Model Context Protocol servers. It gives their tools to the main agent and to in-process research and coding subagents. A **surface** is the set of actions an agent may take. Coding-harness child processes do not get MCP tools.

A **subagent** is a smaller agent started by the main agent. A **harness** is an outside coding program.

### Configuration

Open Settings, then Connector. The data is still stored in `cometmind.mcp` inside `cometline-settings.json`. You can import a Cursor-style `mcp.json`.

After the Mac wakes, `POST /api/v1/mcp/recovery-runs` asks CometMind to reconnect enabled servers left in a transient error. A lid close does not kill the process, so a server can still look connected until the next ping. Auth, config, and missing-binary errors are left for the user. Recovery does not stack if one is already running.

The Connector page also loads a remote catalog of verified connectors from `cometline-connector`. The page shows the last saved catalog at once. It then refreshes that catalog in the background. If the fetch fails, the saved catalog stays on screen. Connecting a catalog card writes a normal MCP server. The server id is `connector-{catalogId}`. A card marked unavailable stays visible, but you cannot connect it.

### Transports

A **transport** is the connection type.

| Transport | Use case |
|-----------|----------|
| `stdio` | Local subprocess servers |
| `http` | Streamable HTTP. Recommended for OAuth. |

A saved `sse` transport from older settings is rewritten to `http` when settings load.

A **subprocess** is a program started by CometMind.

### Tool naming

Connected tools still have names like `mcp_{serverId}_{toolName}`. Characters that are not allowed become `_`.

Those remote tools are **not** added to the native tool list. The agent gets two local tools instead: `search_mcp_tools` and `use_mcp_tool`. Search returns a small set of matching schemas. The default limit is 5, and the maximum is 8. An exact tool-name match ranks above a keyword match. `use_mcp_tool` then calls the chosen tool. A short reminder in the prompt says that MCP schemas stay unloaded until search.

### OAuth (remote servers)

**OAuth** is a login flow. The user approves access in a browser. CometMind runs the full flow. The flow is spec-compliant. It follows the written OAuth specifications.

```text
Protected Resource Metadata (RFC 9728)
  → Authorization Server Metadata (RFC 8414)
  → Dynamic Client Registration (RFC 7591)
  → Authorization Code + PKCE
  → loopback callback http://localhost:1456/mcp/oauth/callback
```

**PKCE** is a check that the same app finishes the login it started. **Loopback** means the callback stays on this computer.

| Storage | Path |
|---------|------|
| Access and refresh token | `~/.cometmind/mcp-oauth/{serverId}.json` |
| Client identity and token endpoint | `~/.cometmind/mcp-oauth/{serverId}.client.json` |

At connect time, CometMind refreshes the token with no browser. This refresh is **headless**. The browser opens again only if refresh fails.

Scope selection prefers an explicit override. If that override is empty, it uses the scopes from protected-resource metadata. `offline_access` is added only when the authorization server advertises it and the request does not already include it. Some OIDC servers omit the refresh token unless that scope is requested.

The Connector row can start the same OAuth flow without opening the editor. The button is shown for a remote server that has a URL. A `stdio` server has no row OAuth button. A signed-in row says Re-auth. An unsigned row says Connect. Both call `POST .../oauth-flows`.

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

The `delegate_coding_task` tool starts an outside coding harness. CometMind owns a fixed CLI profile for it. The profile is not interactive. The code is in `cometmind/internal/acp`.

**CLI** means the terminal command. **Not interactive** means the program does not ask questions while it runs.

The user only picks which harness to use. The command, arguments, and permission flags are not editable by the user.

Supported harnesses are `opencode`, `claude`, and `codex`.

In-process coding subagents are separate. They use native `CodingSurface` tools. They edit and run inside CometMind. They do not start a harness.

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

Open Settings, then CometMind, then **Coding task delegation**. The data is stored under `cometmind.acp` in `cometline-settings.json`:

```json
{
  "enabled": false,
  "defaultHarness": "opencode"
}
```

- `enabled` defaults to **false**. Native coding tools are preferred until the user turns the harness on.
- On migration, old user-supplied `command` and `args` fields are ignored. The harness commands are fixed in `acp/runner.go`:
  - OpenCode: `opencode run --format json --auto`
  - Claude Code: `claude -p --output-format stream-json --verbose --dangerously-skip-permissions`
  - Codex: `codex exec --json --dangerously-bypass-approvals-and-sandbox`

A **migration** here means reading an older settings file into the current shape.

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

- Mention check, controlled by `require_mention`
- An allowlist of users and channels
- A saved session for each thread
- Slash commands and skill invocation, including `/compact`
- The same memory and tool sandbox as the desktop app

An **allowlist** is the list of users or channels that may talk to the bot. A **sandbox** limits where tools may act.

### Code map

```text
cometmind/internal/gateway/
├── router.go          Router.HandleInbound → Runner.RunTurn
├── agent_runner.go    TurnRunner interface
└── discord/
    ├── adapter.go     Discord event adapter
    ├── messages.go    Message handling
    ├── commands.go    Slash commands
    └── job_proposal.go
```

Start with `cometmind gateway run --platform discord`. Set the `DISCORD_BOT_TOKEN` environment variable. An **environment variable** is a value set outside the program.

Config is in the `cometmind.gateway.discord` section of the settings JSON.

---

## Jobs, scheduler, and autonomy

CometMind has a durable work queue. **Durable** means the jobs stay after the process exits. These tasks last longer than one chat turn.

### Job lifecycle

Jobs move through `todo`, `ongoing`, `done`, and `blocked`. A worker claims a lease. A **lease** means that worker owns the job for a limited time. It sends a heartbeat while it owns the job. A **heartbeat** is a regular signal that the work is still running. The worker then completes, releases, blocks, archives, or deletes the job. Every status change writes a `job_events` row.

A job belongs to one persona. Listing another space does not return it. An empty `persona_id` is read as `minako`.

### Scheduled jobs

A scheduled job is a definition, not the running job itself. It has either a one-shot `run_at` or a repeating `cron_expr`. **One-shot** means it runs once. **Cron** is a text rule for a repeating time. `scheduler.MaterializeDue` creates ordinary jobs from due schedules. Execution then uses the same lease and completion path.

**Due** means the scheduled time has arrived. **Materialize** means create the real job row.

If the app was closed, a due schedule is missed. `missedWhileOffline` treats a `next_run_at` older than one poll interval as missed. On the next start, that occurrence is caught up before the scheduler waits for the next tick. A firing that is only a few seconds late is still the same occurrence. It does not clear an open job.

`POST /api/v1/scheduled-jobs/{id}/runs` runs one schedule now. It clears an outstanding job from the previous firing first. Otherwise an overdue schedule stays due forever. A recurring schedule then advances to the next cron time. A one-shot schedule is marked fired.

### Autonomous worker

When this is enabled, `internal/autonomy` polls for ready jobs. It runs them in bounded agent sessions. Each session uses the configured provider, model, and max steps.

**Poll** means check again on a timer. A **provider** is the code that talks to one model service.

| Component | File |
|-----------|------|
| Jobs service | `internal/jobs/` |
| Scheduler | `internal/scheduler/` |
| Autonomous worker | `internal/autonomy/` |
| API | `/api/v1/jobs`, `/api/v1/scheduled-jobs` |
| Desktop UI | `cometline/src/lib/features/jobs/`, `/jobs` route |
| Retention | `internal/retention/retention.go`. `Runner.Run` deletes old data. `serve` and the Discord gateway start periodic maintenance. |
| Progress hook | `internal/agent/job_progress_hook.go`. It sends progress during agent runs. |

**Retention** is the rule for deleting old data. **Periodic** means it runs on a timer.

Settings are `cometmind.jobs`, `cometmind.autonomy`, `cometmind.scheduler`, and `cometmind.storage`. The jobs reconcile interval, autonomy, and most related settings apply through in-place `Runtime.Reload`. A full sidecar restart is not required.

**Reconcile** means the jobs worker checks the queue on its interval. **In place** means the running process reloads settings and does not exit. A **sidecar** is the CometMind process started by the desktop app.

---

## Context compaction

When a chat gets long, CometMind can shorten the old part of the transcript. This is **context compaction**. It is not the same as memory compaction above.

The **context window** is the total space for the prompt plus the reply. A **token** is a small piece of text that the model counts.

The app first reserves space for the reply. The reserve is the larger of the step output limit and 20,000 tokens. The step output limit is `min(current model output limit, 32,000)`. The rest of the context window can hold the prompt. If the prompt is still too big, compaction runs.

| Component | File |
|-----------|------|
| Agent compaction | `internal/agent/compaction.go` |
| Session helpers | `internal/session/compaction.go` |

This runs during the agent turn when context passes the configured budget thresholds. The `turn_status` phase is `compacting_context`. A **threshold** is a limit. Crossing it starts the action.

You can also compact on purpose. In the desktop composer, `/compact` shortens the current session. Discord has the same slash command. Manual compact uses the recent token window. It is not a second copy of memory compaction.

---

## Assistant media and screen capture

The runtime can send an `assistant_image` SSE event after it saves image media. While the session exists, chat loads the bytes from `GET /api/v1/sessions/{id}/media/{mediaId}`.

The gallery is at `/gallery`. It lists ready catalog rows with `GET /api/v1/media`. It loads bytes from `GET /api/v1/media/{id}/content`. A **catalog row** is the database record for one media file.

Deleting a session does not remove gallery files. Clearing a transcript does not remove them. Retention does not remove them. Deleting an empty workspace does not remove them. Those paths set `session_id` and `workspace_id` to null. The files stay in `~/.cometmind/media/{storage_session_id}/`.

The gallery shows a warning when the original session is gone. Only `DELETE /api/v1/media/{id}` tombstones the row and deletes the file. A **tombstone** marks the row as deleted.

For live captures, CometMind talks to a loopback capture bridge owned by Electron. Electron checks the OS screen-recording permission. It lists capture targets. It also limits image size and cropping.

A screenshot does not give the agent open access to the renderer or to Node. **Node** is the JavaScript runtime that can read files and start processes.

---

## Agent-editable settings tools

The parent surface has `list_settings`, `get_settings`, and `patch_settings`. They read and write `cometline-settings.json`. API keys are redacted. **Redacted** means the secret is hidden in the tool output.

They automatically apply a reload, or a gateway recycle, through `settingsapply.Classify`. **Recycle** means stop that process and start it again. They reject desktop-only keys. Those keys are `appearance`, `shortcuts`, and `app`. They belong in `cometline-desktop.json`.

---

## Prompt index

Skills, memories, and system prompts are assembled through a prompt index. GitNexus names the paths `RunChat → PromptIndex` and `JobPromptIndex`.

The index chooses what enters the system prompt on each turn. That includes the SOUL persona, workspace context, retrieved memories, and loaded skills.

A **persona** is the written character of the assistant. SOUL is that text. The open space also picks which SOUL file is loaded. Built-in files are `SOUL_ORB.md`, `SOUL.md`, and `SOUL_MAN.md`.

---

## Persona spaces

A **space** is one persona's chats, jobs, gallery rows, and memories. It is not a project folder. The workspace still limits file tools.

The desktop default is `orb`. CometMind still stores an empty persona as `minako`. A list that omits `persona_id` can include every space when `all=true`. Pass `persona_id` when the UI must stay in one space.

Settings → Appearance → Persona keeps `orb` on the resident list. Add installs Minako or Souma as a custom persona with the shipped SOUL, an empty job, and `f:minako:cobalt` or `f:souma:cobalt` in `avatarToken`. Orb uses `f:circle:cobalt`. A saved image or custom token takes precedence over the default.

Jobs and scheduled jobs use the same stamp. An empty job persona is also read as `minako`.

### Faces

A geometric face is a short token, not a PNG path. The short form `f:shape:color` uses the resting expression. Explicit expressions use `f:shape:expression` or `f:shape:expression:color`. `f:circle:cobalt` is Orb's shipped token. A saved override on a builtin persona wins over that shipped token. A short alias that rewrites to a real face is accepted. A token that does not name a real face is rejected.

`face-action.ts` maps the current turn to one expression. A pending tool that sits after the assistant row must not hide thinking or composing. The assistant row's live phase wins. `ask_user` is `waiting`. A tool still pending after `TOOL_SWIRL_AFTER_MS` (4000) is `swirl`. MCP tools use `mcp` (a palette-tinted wrench); local tools use `tools`.

`faceActionForSpace` is the sidebar mark. A running space uses the turn when that chat is open. A neighbor that is running, with no open transcript, uses the live phase from `noteSpacePhase`. It does not stay asleep. A failed space shows `error`. An unread space you are not watching shows `notify`. Any other space you are not watching sleeps. The open space rests on `idle`.

A space or session switch can unmount the face, or only hide it with `content-visibility`. `createFaceMotion` parks the spring by seed. The next mount continues that spring. A hidden thread keeps the loop running. It does not wait for the next blink.

`trackFaceGaze` is one window `pointermove` listener and one animation frame for every face that follows the cursor. Each SVG turns with CSS `rotateX` and `rotateY`. The eyes translate inside that turn. A face does not add its own pointer listener.

`#Name` in the composer becomes a persona chip. The chip is a mention. It is not a space switch.

### Asking another space

`search_space` and `read_space_session` read chats in the calling space. They do not run those chats. `handoff_space` asks another persona on this runtime. The HTTP path is `POST /api/v1/sessions/{id}/handoffs`.

The call returns when the other persona has the question. The card has `session_id` and `status: pending`. It does not show the reply. The target must be on the installed roster. A leftover prompt path or a shipped soul file is not enough. The transcript is not copied. `file_ids` names owned files the target may read. `target_session_id` continues that chat instead of creating one. A turn may hand off more than once, including asking back. The limit is six hops. A new chat takes its title from the question. A later run on the caller's session brings `session_id`, status, and `reply`. The user-facing reply uses the persona name and the chat title, not the ids.

The Messaged card is drawn on the reply bubble. It is not left between the send bubble and the reply. Several cards on one point share one 8px gap. The first card shares the Copy row. Later cards keep that same gap.

`save_persona` is registered only when the caller is `orb`. It creates or edits another persona. It rejects a target id of `orb`. It does not delete a persona. It writes that persona's `SOUL.md` and the job used by handoff. The job field can be empty. Do not invent one.

Orb's own job is one prompt sentence, not an internal role label: `Keeps the roster, and hands work out only when another job matches`. `config.People` and `ORB_JOB` both store that sentence. A custom row can replace Orb's display name and job. An empty persona id is still `minako`.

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

    HTTP --> AgentLoop
    DISCORD --> AgentLoop
    JOBS --> AgentLoop
```

---

## What's next

[07-cometline-desktop.md](./07-cometline-desktop.md) explains how Electron starts CometMind. It also explains how Electron connects native OS features to the renderer.
