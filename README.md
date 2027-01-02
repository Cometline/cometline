# Cometline

<img src="./cometline/static/app_icon.png" alt="Cometline" width="104" />

**An AI companion for your workspace.**

Cometline is a local-first AI companion with a native desktop chat UI and a powerful agent runtime behind it. It remembers what matters, keeps each project isolated, lets you switch personas, maintains a persistent knowledge wiki, leaves you inbox notes from background work, delegates coding to specialized agents, and runs the same brain as a Discord bot — all on your machine.

## Personas

Orb, Minako, and Souma are ready on first launch. The setup wizard lets you choose who to talk to first and give each teammate a job. Open **Settings → Personas** to edit them, add back a persona you removed, or create one of your own. Switch spaces from the sidebar. Each persona has its own chats, memories, and SOUL prompt. The app icon stays Orb.

| Persona | Avatar | Style |
| --- | :---: | --- |
| **Orb** (default) | <img src="./static/orb-face.png" width="80" alt="Round cobalt Orb" /> | Keeps track of your team and hands work to the right persona. |
| **Minako** | <img src="./static/minako-face.png" width="80" alt="Minako with soft curls" /> | Warm, expressive, and quick to encourage you. |
| **Souma** | <img src="./static/souma-face.png" width="80" alt="Souma with a swept fringe" /> | Steady, understated, and fond of dry humor. |

## Why Cometline?

- **Live avatars** — See when a persona is thinking, using an MCP tool, or writing a reply.
- **Semantic memory** — Automatically retrieves and learns context across sessions; compact, search, and re-embed when you change embedding models
- **LLM wiki** — Persistent Karpathy-style knowledge wiki at `~/.cometmind/wiki/` (`@runtime/wiki`), with backlinks, browse/edit in the workspace panel, and the built-in `/llm-wiki` skill
- **Inbox** — Agents leave short notes via `leave_inbox_message` (bell icon); reply later to internalize as memory, or dismiss
- **Jobs and scheduling** — Track work on a Kanban-style jobs board, claim/complete leases, and materialize one-shot or cron schedules (optional autonomous worker)
- **In-process coding + harness delegation** — Native `edit_file` / `run_command` tools with diffs in chat, spawn parallel subagents, or hand off to OpenCode / Claude Code / Codex
- **Session terminal** — Per-session terminal panel; select output and send it into chat as context
- **Workspace panel** — Browse the web, workspace file tree, and wiki side-by-side; capture page/file/terminal snippets as composer context chips (`@` mentions)
- **Local Ollama** — Optional private chat and embedding models via a user-installed Ollama daemon (setup wizard, health checks, model pull)
- **Workspace isolation** — Separate chat history, sessions, tools, and memories per project; file access stays sandboxed to the active workspace
- **Agent Skills** — Reusable prompt templates via slash commands, drafts before promotion, and overlap detection when synthesizing new skills
- **Discord bot** — Same agent runtime as a Discord bot with per-thread sessions, @mention gating, and skill invocation
- **Native chat UI** — SvelteKit + Electron with streaming, reasoning blocks, mini-window + session drawer, keyboard shortcuts, and auto-update
- **Multi-provider** — Anthropic, OpenAI, OpenAI-compatible, Ollama, OpenCode Go, ChatGPT Codex, and xAI Grok (subscription auth); OpenCode Go models auto-route to Chat Completions, Anthropic Messages, or OpenAI Responses per model
- **MCP client** — External Model Context Protocol servers over stdio or streamable HTTP, including OAuth-protected remote servers
- **Backup and retention** — Zip backups of `~/.cometmind`, plus retention for aged tool-output / agent-tmp files

## Quick Start

### Prerequisites

- macOS 13+ (Apple Silicon or Intel)

### Install

Install with Homebrew after adding the trusted tap:

```bash
brew tap cometline/tap
brew install --cask cometline
```

Or in one command:

```bash
brew install --cask cometline/tap/cometline
```

Or download the latest signed release from [GitHub Releases](https://github.com/Cometline/cometline/releases). The app is notarized and includes auto-update support.

The app will open and prompt you to configure a provider. Add your API key (or connect Ollama), enable models, and choose default model roles in Settings → Providers. For a local no-API-key path, see [Running with Ollama](./cometline/docs/ollama-local.md).

### Install on Linux (experimental)

Linux builds are published on [GitHub Releases](https://github.com/Cometline/cometline/releases) for x64 and arm64. Replace `<version>` below with the release number (for example `0.1.0`).

| Your machine | AppImage (any distro) | `.deb` (Debian, Ubuntu, and derivatives) |
| --- | --- | --- |
| x64 (Intel/AMD, `uname -m` prints `x86_64`) | `Cometline-<version>-linux-x86_64.AppImage` | `Cometline-<version>-linux-amd64.deb` |
| arm64 (`uname -m` prints `aarch64`) | `Cometline-<version>-linux-arm64.AppImage` | `Cometline-<version>-linux-arm64.deb` |

Pick one. On Ubuntu 24.04 and newer the `.deb` is the easier choice, because it installs the sandbox permission for you. Updates are the main reason to pick the AppImage (see below).

#### AppImage

```bash
chmod +x Cometline-<version>-linux-x86_64.AppImage
./Cometline-<version>-linux-x86_64.AppImage
```

- **FUSE.** AppImages need FUSE 2. Ubuntu 22.04 and newer do not install it by default: run `sudo apt install libfuse2` (Ubuntu 24.04: `sudo apt install libfuse2t64`). If you would rather not install it, run `./Cometline-<version>-linux-x86_64.AppImage --appimage-extract-and-run`. That unpacks the app to a temporary folder on every start, so launches are slower and use more disk space.
- **Sandbox errors.** On Ubuntu 24.04 and other distros that restrict unprivileged user namespaces (AppArmor), an AppImage can exit right away with an error about the sandbox or `chrome-sandbox`. An AppImage cannot carry the setuid helper that would fix this, so pick one of these:
  1. *Allow only Cometline (recommended).* Create an AppArmor profile for that one file, then load it. Change the path to where you keep the AppImage:

     ```bash
     sudo tee /etc/apparmor.d/cometline-appimage >/dev/null <<'EOF'
     abi <abi/4.0>,
     include <tunables/global>

     profile cometline-appimage /home/YOU/Applications/Cometline-*.AppImage flags=(unconfined) {
       userns,
     }
     EOF
     sudo apparmor_parser -r /etc/apparmor.d/cometline-appimage
     ```

     Risk: Cometline is allowed to create user namespaces, which Chromium needs for its own sandbox. Nothing else on the system changes.
  2. *Run without the sandbox:* `./Cometline-<version>-linux-x86_64.AppImage --no-sandbox`. Risk: Chromium's renderer sandbox is switched off, so a bug in a web page or other content shown in the app is much easier to turn into access to your account. Use it for a quick test, not as your everyday setup.
  3. *Install the `.deb` instead.* It ships the AppArmor profile and no extra steps are needed.

  Avoid turning off the restriction for the whole system (`kernel.apparmor_restrict_unprivileged_userns=0`); that weakens every app on the machine.

#### Debian package

```bash
sudo apt install ./Cometline-<version>-linux-amd64.deb   # arm64: ...-linux-arm64.deb
cometline
```

The package is named `cometline`, installs the app in `/opt/Cometline`, adds the `cometline` command and a "Cometline" entry in your app launcher. To remove it:

```bash
sudo apt remove cometline
```

Removing the package does not delete your data (see below).

#### Updates

Only the AppImage checks for updates and updates itself. The `.deb` never checks: download the new `.deb` from Releases and install it the same way (`sudo apt install ./<new file>.deb`).

#### Where your data lives

- `~/.cometmind`: sessions database, settings (`cometline-settings.json`, `cometline-desktop.json`), memory, and media. The CometMind command-line tool is copied to `~/.cometmind/bin/cometmind` when you run the AppImage.
- `~/.config/Cometline`: the desktop app's own data (window state, caches, cookies).

Delete both folders to reset Cometline completely. Back them up first if you want to keep your chats.

#### What works, and what does not

- **X11** is the primary target and what was tested (Debian 13 under Xvfb). **Wayland** and **arm64** are experimental: the arm64 packages have not been run on real hardware yet. On Wayland, global shortcuts (the mini-window shortcut) and screenshots may not work; if windows misbehave, try `--ozone-platform=x11` to run through XWayland.
- **Tray.** Cometline shows a tray icon when your desktop has a StatusNotifier tray (for example KDE, XFCE, waybar, or GNOME with the AppIndicator extension). Closing the main window (the close button or Ctrl+W) then hides it to the tray, and the app keeps running; click the icon to bring the window back, or use **Quit Cometline** in its menu. Without a tray host, for example plain GNOME, there is no icon, and closing the main window quits Cometline.
- Linux uses its own shortcut defaults: Esc stops a response, Alt+T cycles reasoning effort, Ctrl+W closes the window, Ctrl+Q quits. Change any of them in Settings → Shortcuts.
- Open at login and System Settings links are macOS-only and hidden on Linux.
- Copying a video file works on Linux if `wl-copy` (Wayland, from the `wl-clipboard` package) or `xclip` (X11) is installed.

#### Local models with Ollama on Linux

Install [Ollama](https://ollama.com/download) yourself; Cometline does not install it. Then make sure it is running, either in a terminal or as a service:

```bash
ollama serve                    # foreground, in a terminal
sudo systemctl start ollama     # if the installer set up the systemd service
```

Cometline talks to Ollama at `http://127.0.0.1:11434` and offers `gemma4:e2b` / `gemma4:e4b` as the recommended chat models on Linux. See [Running with Ollama](./cometline/docs/ollama-local.md).

#### Troubleshooting

| Problem | Fix |
| --- | --- |
| AppImage says it cannot load `libfuse.so.2`, or nothing happens | Install `libfuse2` (`libfuse2t64` on Ubuntu 24.04), or run with `--appimage-extract-and-run`. |
| App exits immediately with a sandbox / `chrome-sandbox` error | See "Sandbox errors" above. On Ubuntu 24.04 prefer the `.deb`, or add the AppArmor profile. |
| `cometline: command not found` | You are using the AppImage; that command only exists for the `.deb`. Run the AppImage file directly. |
| `apt` says it cannot find the file, or dpkg says `package architecture (arm64) does not match system (amd64)` | Keep the `./` in front of the file name, and download the file that matches your CPU (`amd64` for x64, `arm64` for arm64; `uname -m`). |
| The window opens but chats never load, or the app says CometMind is not ready | Another program or a leftover Cometline process is using port 7700. Close all Cometline windows, run `pkill -f "cometmind serve"`, and start Cometline again. |
| Ollama card says Ollama is not running | Start it with `ollama serve` or `sudo systemctl start ollama`, then check `curl http://127.0.0.1:11434`. It should answer "Ollama is running". |
| Mini-window shortcut (Ctrl+Alt+Space) does nothing | Another app or your desktop may own that key, or you are on Wayland. Pick a different shortcut in Settings → Shortcuts. |
| Ctrl+W in the terminal panel deletes a word instead of closing the window | That is intended: shell keys such as Ctrl+C, D, W, R, L, U, K, A, E go to the shell while the terminal is focused. Click outside the terminal first. |
| No tray icon, or the window vanished after closing | If a tray icon is shown, closing hid the window there; click the icon to reopen it. If there is no tray icon, your desktop has no tray host (plain GNOME, for example), so closing quit Cometline; start it again from your launcher. |
| Blurry text or wrong scaling on a HiDPI Wayland desktop | Wayland is experimental; try `--ozone-platform=x11`. |

## Features

### Semantic Memory

Cometline builds a persistent memory layer for your companion:

- **Auto-retrieve** — relevant memories are injected before each turn
- **Auto-extract** — new facts and preferences are captured after conversations
- **Compaction** — merge/prune stale entries manually from Settings → Memory, or automatically on extract
- **Re-embed** — when you change the embedding model, a cancellable background job rebuilds vectors; retrieval keeps the previous index until the new one finishes
- **Workspace-scoped** — memories stay tied to the project they belong to
- **Agent tools** — `list_memories`, `search_memories`, `create_memory`, `update_memory`, `delete_memory`, `recall_task_outcome`
- **Manageable** — browse, edit, search, and compact memories in Settings

### LLM Wiki

A compounding personal knowledge base separate from atomic memory facts:

- **Persistent mount** — `@runtime/wiki/` maps to `~/.cometmind/wiki/` (not age-purged)
- **Built-in skill** — `/llm-wiki` for ingest, query, research, and lint (Karpathy LLM Wiki pattern)
- **Browse in UI** — list, preview, edit, and follow `[[wikilinks]]` / backlinks in the workspace panel and composer `@` search
- **Agent file tools** — read/write wiki pages through the same workspace-scoped file APIs via the runtime mount

### Inbox

Background work can leave notes without interrupting chat:

- **Bell inbox** — open messages from the chrome; badge shows unread count
- **Agent tool** — `leave_inbox_message` for scheduled/autonomy results worth a later glance
- **Reply or dismiss** — replies are internalized as memory by a background worker; dismiss archives the note
- **Job deep links** — optional `job_id` ties a note back to the jobs board

### Jobs And Scheduling

Cometline includes a lightweight work queue for tasks that outlive a single chat turn:

- **Jobs board** — create, edit, archive, unblock, and inspect job event history in the desktop UI
- **Runtime leases** — CometMind can claim a job for a session, heartbeat while work is active, release it, or mark it complete
- **Scheduled jobs** — define one-shot `run_at` jobs or recurring `cron_expr` schedules that materialize into the normal jobs queue
- **Agent CRUD** — tools for jobs and scheduled jobs (`create_job`, `list_scheduled_jobs`, …)
- **Autonomy** — optional worker that claims ready jobs and runs bounded agent sessions
- **Notifications** — optional desktop notifications and sidebar indicators for claimed, completed, released, or blocked jobs

### Workspace Isolation

Every project is a first-class workspace with its own boundary:

- **Separate sessions** — chat history does not leak across projects
- **Scoped tools** — file and shell tools operate only inside the active workspace (plus explicit runtime mounts like `@runtime/wiki`)
- **Per-workspace skills** — discover skills from `~/.cometmind/skills/`, `~/.agents/skills/`, `{workspace}/.agents/skills/`, `{workspace}/.claude/skills/`, OpenCode, and Claude Code skill roots

### Chat Interface

- **Streaming responses** with visible reasoning blocks, tool call activity, and edit diffs
- **Multimodal input** — paste or drop images (PNG, JPEG, GIF, WebP) and text files
- **Rich markdown** — syntax highlighting, math (KaTeX), tables, and embedded link previews
- **Context chips** — attach web page, file, directory, wiki, or terminal selections before send
- **Mini window** — compact `/mini` routes with a session drawer for quick access across workspaces
- **Session terminal** — integrated terminal per session; selection becomes chat context
- **Workspace panel** — browser + workspace/wiki file tree with preview snippets and history
- **Navigate history** — forward/back through panel and chat navigation
- **Keyboard shortcuts** — remappable bindings with live tooltips on chrome buttons

### Local Models (Ollama)

Run private chat and memory embeddings through a user-installed [Ollama](https://ollama.com) daemon — Cometline does not bundle or silently install it:

- Settings → Models → **Ollama Local** (also available in the setup wizard)
- Health check against `http://127.0.0.1:11434`, catalog cards, and in-app model pull
- Assign roles independently (chat/title vs memory embeddings); no silent fallback to cloud
- Changing the embedding model triggers a cancellable re-embed job

See [Running with Ollama](./cometline/docs/ollama-local.md).

### Coding Agents

CometMind can code in-process or delegate to an external harness:

**Native (default)** — `edit_file`, `write_file`, windowed `read_file`, `glob`, `grep`, and `run_command` with timeout/output spill. Edits stream as pretty diffs in chat. Spawn parallel helpers with `spawn_general_agent` / `wait_subagents`.

**External harness (opt-in)** — Settings → CometMind → Coding task delegation enables `delegate_coding_task` for OpenCode, Claude Code, or Codex through fixed non-interactive CLI profiles. Command paths and arguments are built into CometMind and are not user-editable.

```
You: Help me refactor the auth module
CometMind: I'll handle this with native edit tools...
[edit_file diffs stream in chat]
```

### Discord Bot

Each persona can have its own Discord bot under **Settings → Personas → Agent**. `cometmind serve` starts and supervises those bots. You can also run a standalone bot with the same agent runtime:

```bash
# Set your bot token
export DISCORD_BOT_TOKEN=your_token_here

# Start the gateway
cometmind gateway run --platform discord
```

Features:
- Per-thread sessions with persistent memory
- @mention gating (bot only responds when mentioned)
- Allowlisted users and channels
- Slash commands and skill invocation

### Built-in Tools

CometMind registers tools by surface (parent agent vs coding subagent). Highlights:

| Area | Tools |
| --- | --- |
| Files / shell | `read_file`, `edit_file`, `write_file`, `list_dir`, `glob`, `grep`, `run_command` |
| Web | `web_fetch`, `web_search` |
| Skills | `load_skill`, `read_skill_file`, `write_skill`, draft list/read/write/promote |
| Memory | `list_memories`, `search_memories`, `create_memory`, `update_memory`, `delete_memory`, `recall_task_outcome` |
| Jobs | `list_jobs`, `create_job`, `claim_job`, `update_job`, `complete_job`, `release_job`, `propose_job`, scheduled-job CRUD |
| Agents | `spawn_general_agent`, `wait_subagents`, optional `delegate_coding_task` |
| Inbox | `leave_inbox_message`, `get_job` |
| Settings | `list_settings`, `get_settings`, `patch_settings` |
| MCP | `list_mcp_servers`, `reconnect_mcp_server`, `search_mcp_tools`, `use_mcp_tool` |

Tools on connected MCP servers are found with `search_mcp_tools` and called through `use_mcp_tool`; they are not added to the tool list one by one.

### Agent Skills

Skills are reusable prompt templates — built-in slash commands plus custom skills in `~/.cometmind/skills/`, global `~/.agents/skills/`, workspace-local `.agents/skills/` / `.claude/skills/`, and optional OpenCode or Claude Code skill roots:

```
/create-skill Build a skill for reviewing PRs
/llm-wiki ingest https://example.com/notes
/tdd Help me implement the user auth feature
/my-skill Run my custom workflow
```

Built-in composer commands include `/change`, `/create-skill`, `/model`, `/job`, `/list-jobs`, and `/clear`.

Skills can be drafted before promotion. Drafts live in `~/.cometmind/skill-drafts/` and are managed through CometMind's skill draft APIs plus the Cometline `/skills` route (Drafts tab). When synthesizing a new skill, CometMind detects overlap against managed live skills and drafts (similar name/description) so you can refine or reuse instead of duplicating.

### MCP Tools

MCP servers are configured in Settings → CometMind → MCP and persisted under `cometmind.mcp` in `~/.cometmind/cometline-settings.json`.

- Supported transports: `stdio` and streamable `http` (a saved `sse` transport is read as `http`)
- The main agent and in-process subagents (research and coding) reach MCP server tools through `search_mcp_tools` and `use_mcp_tool`, plus `list_mcp_servers` and `reconnect_mcp_server`
- Keepalive + auto-reconnect for flaky servers; Settings UI can import Cursor-style `mcp.json`
- Remote OAuth servers use CometMind-managed PRM/authorization-server discovery, Dynamic Client Registration, Authorization Code + PKCE, and headless refresh
- OAuth token files live under `~/.cometmind/mcp-oauth/`, not inside the settings JSON

### Backup And Retention

Settings → CometMind → Storage:

- **Zip backup** of the entire `~/.cometmind` data directory (wiki, database, settings, skills, …)
- **Retention** for aged `tool-output` and `agent-tmp` runtime files
- Session retention controls for old conversations
- Sidecar logs under `~/.cometmind/logs/`

## Architecture

```
┌─────────────────────────────────────────────────────────┐
│  cometline    Electron + SvelteKit desktop shell        │
│               Chat UI, settings, workspace panel, terminal,   │
│               mini window, inbox, jobs, animations      │
├─────────────────────────────────────────────────────────┤
│  cometmind    Go agent runtime                          │
│               Agent loop, tools, memory, wiki, inbox,   │
│               coding CLI / subagents, MCP, jobs,        │
│               scheduler, Discord gateway, HTTP/SSE API  │
├─────────────────────────────────────────────────────────┤
│  comet-sdk    Go LLM I/O library                        │
│               Anthropic + OpenAI + Codex + xAI + Ollama │
│               + compatible APIs                         │
└─────────────────────────────────────────────────────────┘
```

- **cometline** — Desktop renderer that talks to CometMind over HTTP/SSE
- **cometmind** — Local agent runtime with SQLite persistence, serves the API on `127.0.0.1:7700`
- **comet-sdk** — Provider-agnostic streaming LLM library with retry logic, tool-call assembly, and Anthropic/OpenAI/Codex/xAI adapters

See [ARCHITECTURE_GUIDE.md](./ARCHITECTURE_GUIDE.md) for the system design, or [docs/learning/](./docs/learning/00-README.md) for a newcomer path.

## Development

```bash
git clone https://github.com/Cometline/cometline.git
cd cometline
make install   # frontend dependencies
make dev       # build the CometMind sidecar and launch the Electron dev app
make check     # codegen freshness, Go tests, Svelte checks (what CI runs)
```

[AGENTS.md](./AGENTS.md) is the command reference and repository rules. [docs/learning/](./docs/learning/00-README.md) walks through the three modules. All development happens in this repository; the historical `comet-sdk`, `cometmind`, and `cometline` repos are archived.

## Configuration

CometMind owns runtime settings in `~/.cometmind/cometline-settings.json` and stores personas in its database. The app edits both through the CometMind API, which never returns saved API keys or tokens. Desktop UI state (appearance, shortcuts, the open space) lives in `~/.cometmind/cometline-desktop.json`.

```json
{
  "providers": [
    {
      "id": "openai",
      "name": "OpenAI",
      "method": "openai",
      "enabled": true,
      "baseURL": "https://api.openai.com/v1",
      "apiKey": "...",
      "selectedModel": "gpt-4o",
      "models": ["gpt-4o"],
      "enabledModels": ["gpt-4o"]
    }
  ],
  "defaultProviderId": "openai",
  "defaultModelId": "gpt-4o",
  "cometmind": {
    "acp": { "enabled": false, "defaultHarness": "opencode" },
    "storage": {
      "retentionDays": 90,
      "backup": { "enabled": false }
    }
  }
}
```

Manage this file through the Settings UI unless you are intentionally hand-editing local configuration. Default model roles (chat, title, memory) are set under Settings → Providers → Model roles.

Each agent step uses the smaller of the current model's output limit and 32,000 tokens. A stored `cometmind.maxTokens` value is not that limit.

## License

Apache License 2.0. See [LICENSE](./LICENSE).

## Links

- [Learning path](./docs/learning/00-README.md)
- [Architecture guide](./ARCHITECTURE_GUIDE.md)
- [Agent and contributor guide](./AGENTS.md)
- [Ollama local setup](./cometline/docs/ollama-local.md)
- [Issues](https://github.com/Cometline/cometline/issues)
