# 01 — The Nutshell

> **Prerequisite:** none  
> **Next:** [02-architecture.md](./02-architecture.md)

## What is Cometline?

Cometline is a **local-first AI companion** for your workspace. You chat with it in a desktop app, and it keeps your chat history, memories, and settings on your computer under `~/.cometmind/`.

Suppose you ask Cometline to explain a file in your project. The app sends your question to **CometMind**, the agent runtime written in Go. It runs on your computer and listens for requests only at `127.0.0.1:7700`, so other computers can’t connect to the API directly.

CometMind uses `comet-sdk` to send your question to a large language model (LLM). If the model asks to read the file, CometMind runs the tool and sends the result back to the model. That’s where the distinction between *local-first* and *offline* matters: if you use a remote provider, your question and the file contents may leave your computer.

The SDK works with Anthropic, OpenAI, Codex, xAI Grok, and compatible APIs. CometMind also manages memories and background jobs, and it can connect to external tools through the Model Context Protocol (MCP).

## The three modules

```
┌─────────────────────────────────────────┐
│  cometline   Desktop UI (Electron +     │
│              SvelteKit)                 │
├─────────────────────────────────────────┤
│  cometmind   Agent runtime (Go)         │
│              loop, tools, memory, jobs, API│
├─────────────────────────────────────────┤
│  comet-sdk   LLM API adapter (Go lib)   │
│              streaming, retries, tools  │
└─────────────────────────────────────────┘
```

**Dependency rule (one direction only):**

```
cometline  →  cometmind  →  comet-sdk
```

Each arrow points to the module that the one on its left depends on. For example, `cometmind` uses `comet-sdk`, but the SDK can work without CometMind.

- `cometline` never runs tools, and it never calls LLM APIs directly.
- `cometmind` never draws the UI, and it never uses Electron.
- `comet-sdk` never knows about sessions, SQLite, or the chat UI.

## What makes it special

| Feature                 | One-line explanation                                                            |
| ----------------------- | ------------------------------------------------------------------------------- |
| **Workspace isolation** | Your workspace is the project folder you open. Sandboxed tools can only access files inside that folder. |
| **Persona spaces** | Each persona has its own chats, jobs, and memories. Its face in the sidebar shows what the agent is doing. |
| **Semantic memory** | Before each turn, the agent looks for related facts, even if you used different words. After the turn, it can save new facts for later. |
| **Agent Skills** | Type `/skill-name` to reuse a set of instructions. |
| **ACP coding harness** | CometMind can send coding tasks to external programs such as OpenCode, Claude Code, and Codex. Each has a fixed command-line profile. |
| **MCP client** | The main agent and its in-process subagents can search connected servers for tools and call them without adding remote tool definitions to the built-in list. |
| **Jobs and scheduling** | You can queue work now or schedule it for later. The queue survives restarts. Automatic workers can pick up jobs, but only one worker at a time can hold a job’s temporary lock, or *lease*. |
| **Skill drafts** | You can review a skill the agent has drafted before you promote it for use. |
| **Skill review and wiki** | After enough turns, a background review can create a skill based on past chats. Longer notes go in a personal wiki at `~/.cometmind/wiki/`, separate from semantic memory. |
| **Cstack workflow mode** | Switch from auto to cstack to follow a playbook with a task list and questions that need your input. You keep the same tools. Use `/cstack-mode` for a single message. |
| **Discord gateway** | You can run the same agent as a Discord bot, with a separate session for each thread. |
| **Multi-provider** | In Settings, you can switch models or providers for one session. |
| **Context and media** | The app saves references to files, web pages, and terminal output. It also handles the safe display of images in replies. The agent can add an interactive HTML preview, called an artifact, to the chat. |
| **Live workspace panel** | When files change outside the app, the panel can refresh previews without losing your drafts. You can also follow Git changes in the commit graph. |

## One message, end to end

When you press Enter, CometMind saves your message in the conversation history, or *transcript*. If the history gets too long for the model, CometMind shortens the older parts before sending the next request. This step is called **compaction**.

You can see the reply as it arrives because the app keeps one connection open for **Server-Sent Events (SSE)**. Each time an event arrives, a function called the **reducer** updates what you see in the chat.

```
You (Composer.svelte)
  │
  ▼ POST /api/v1/sessions/{id}/messages
CometMind server
  ▼
Turn service (internal/turn)
  │ acquire single-run lock (one turn per session)
  │ persist user message to SQLite
  ▼
Agent Runner (up to 500 work steps + final answer)
  │ retrieve relevant memories and emit turn_status
  │ compact context if needed
  │ rebuild transcript + skills index → comet-sdk Request
  │ step output limit = min(current model output limit, 32,000)
  │ StreamMessage → provider API
  │ translate SDK events → CometMind SSE events
  │ if tool_call → execute tool → persist result → loop
  ▼
SSE stream (turn_status, text_delta, tool_call, tool_result, done, …)
  │
  ▼
cometline chat store + reducer
  │
  ▼
layoutThread places each item, and ChatThread renders the rows
```

CometMind measures output in **tokens**, small pieces of text that can be as short as part of a word. Each step has a limit of 32,000 tokens. If the model supports only 8,000 output tokens, the lower limit applies to that step.

To follow this path in the code, start with `Runner.Run` in `cometmind/internal/agent/runner.go`. It calls `StreamMessage` in `comet-sdk/llm/stream.go`. CometMind converts the SDK stream into events such as `TextDelta` and `ToolCall`. You’ll find these types and `ToolResult` in `cometmind/internal/event/event.go`.

## Where things live on disk

| Path                                    | Contents                                                       |
| --------------------------------------- | -------------------------------------------------------------- |
| `~/.cometmind/cometline-settings.json`  | Runtime settings: providers and CometMind config. CometMind owns this file, and the agent may edit it. |
| `~/.cometmind/cometline-desktop.json`   | Desktop UI only: appearance, shortcuts, and `app.personaId` (the open space) |
| `~/.cometmind/cometline-workspace.json` | The selected workspace path |
| `~/.cometmind/cometmind.db`             | Sessions, messages, tool calls, memories, and personas (SQLite) |
| `~/.cometmind/logs/cometline.log`       | Log for the CometMind process that the desktop app starts |
| `~/.cometmind/skills/`                  | Global Agent Skills (`SKILL.md` files) |
| `~/.cometmind/cstack/`                  | Cstack workflow files: playbooks, principles, skills, and agents. |
| `~/.cometmind/skill-drafts/`            | Draft Agent Skills waiting for review or promotion |
| `~/.cometmind/wiki/`                    | Personal wiki pages, separate from memories in SQLite |
| `~/.cometmind/mcp-oauth/`               | OAuth tokens for signing in to remote MCP servers, stored separately from the settings JSON |
| `~/.cometmind/tool-output/`             | Large tool output saved outside the chat message |
| `{workspace}/.agents/skills/`           | Skills stored in one workspace |

## Mental model: three processes at runtime

1. **Electron main** starts CometMind as a helper process, or *sidecar*. It also saves desktop preferences and sets up inter-process communication (IPC) so the app window can request desktop features. See `cometline/electron/src/main.ts` and `domains/runtime.ts`.
2. **CometMind** (`cometmind serve`) runs the agent loop, stores data in SQLite, manages runtime settings and personas, and serves the HTTP API on port 7700.
3. **The SvelteKit renderer** (`cometline/src/`) draws the chat window. It sends requests to CometMind with `fetch` and receives updates over SSE.

The renderer runs in a sandbox with `contextIsolation` set to `true` and `nodeIntegration` set to `false`. Page code can’t call Node.js directly. Instead, a preload script runs before the page loads and exposes selected desktop features through `window.electronAPI`.

## The one invariant to remember

Here’s the rule that stays the same when you switch providers:

> The SDK converts each provider’s stream into a common set of events. CometMind translates them into its own events, saves them, and sends them over HTTP/SSE. The renderer uses those events to build the chat rows.

If a reply appears while it streams but disappears when you reopen the chat, check which events CometMind saved and how the renderer rebuilds the conversation.

## Key files (bookmark these)

The API contract in `cometmind/openapi.yaml` describes the requests and responses that the desktop app and CometMind agree to use.

| Layer                 | File                                                  | Role                                                 |
| --------------------- | ----------------------------------------------------- | ---------------------------------------------------- |
| UI input              | `cometline/src/lib/features/composer/components/Composer.svelte` | Message composer                                   |
| UI render             | `cometline/src/lib/features/chat/components/ChatView.svelte` | Coordinates the chat UI for one session              |
| Turn submission       | `cometline/src/lib/stores/chat/session-turns.svelte.ts` | Sends or queues messages for each session |
| SSE client            | `cometline/src/lib/client/cometmind.ts`               | HTTP and SSE calls to CometMind                      |
| SSE reducer           | `cometline/src/lib/reducers/chat.ts`                  | Turns stream events into UI state                    |
| Electron entrypoint   | `cometline/electron/src/main.ts`                      | Entry file for the Electron main process (ESM)       |
| Electron runtime      | `cometline/electron/src/domains/runtime.ts`           | Sets up the sidecar, settings, windows, and IPC domains |
| Electron IPC contract | `cometline/electron/src/shared/api.ts`                | Typed methods on `window.electronAPI`                |
| API server            | `cometmind/internal/apigen`, `internal/server/routes.go`       | Generated strict routes, plus hand-registered exclusions |
| Turn lifecycle        | `cometmind/internal/turn/`                            | One turn per session, saved input, and the queue |
| Agent loop            | `cometmind/internal/agent/runner.go`                  | Multi-step LLM calls and tools                       |
| Jobs                  | `cometmind/internal/jobs/`, `scheduler/`, `autonomy/` | Saved work queue and scheduled work                  |
| Coding harness        | `cometmind/internal/acp/`                             | Fixed CLI profiles for `delegate_coding_task`        |
| MCP                   | `cometmind/internal/mcp/`                             | External MCP tools and OAuth                         |
| LLM stream            | `comet-sdk/llm/stream.go`                             | `StreamMessage`                                      |
| API contract          | `cometmind/openapi.yaml`                              | OpenAPI file that the other API files must match     |

## What's next

[02-architecture.md](./02-architecture.md) explains why these boundaries exist. It also names the contracts the system depends on.
