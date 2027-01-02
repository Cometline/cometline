# 07 — cometline Desktop Shell (Electron)

> **Prerequisite:** [06-cometmind-features.md](./06-cometmind-features.md)  
> **Next:** [08-cometline-frontend.md](./08-cometline-frontend.md)

## Purpose

The browser sandbox limits what a web page can do. When the desktop app needs to start a process, read a file, or install an update, Electron handles that work.

Electron also opens native dialogs such as the system file picker. It works with the operating system to show a tray icon and let you start the app at login.

The page you see runs as a SvelteKit web app in the renderer. It sends HTTP requests to CometMind and uses inter-process communication (IPC) to exchange messages with Electron’s main process.

## Three-process model

```text
┌─────────────────────────────────────────────────┐
│  Electron MAIN (Node.js)                        │
│  src/main.ts -> domains/runtime.ts               │
│  Sidecar, IPC, settings, updater                 │
├─────────────────────────────────────────────────┤
│  CometMind SIDECAR (Go binary)                  │
│  cometmind serve — port 7700                    │
├─────────────────────────────────────────────────┤
│  RENDERER (Chromium + SvelteKit)                │
│  src/ — chat UI, no Node access                 │
└─────────────────────────────────────────────────┘
         ▲                    ▲
         │ IPC                │ HTTP/SSE
         │ (preload)          │ (fetch)
         └──── BrowserWindow ─┘
```

Electron’s **main process** uses Node.js to read files and start programs, including the CometMind **sidecar**. The renderer runs in Chromium, Electron’s browser engine, and must not use Node directly. Before the page loads, a **preload** script gives it a small API for calls to the main process. To receive live updates from CometMind, the page keeps an HTTP connection open for Server-Sent Events (SSE).

## Security posture

Even if a page script needs to open a file picker, it should never have direct access to Node.

To see how Electron enforces this rule, check the **webPreferences** for `BrowserWindow` in `electron/src/domains/windows.ts`.

| Setting            | Value                     | Why                        |
| ------------------ | ------------------------- | -------------------------- |
| `contextIsolation` | `true`                    | The renderer cannot reach Node |
| `nodeIntegration`  | `false`                   | No `require()` in the renderer |
| Preload only       | `electron/src/preload.ts` | Only a small API is exposed |

With **contextIsolation** enabled, page scripts cannot access Electron objects directly. They can use only the methods the preload script exposes.

All native requests go through `window.electronAPI`. To trace one, start in `electron/src/domains/runtime.ts` rather than `electron/src/app.ts`, which only starts the app. The runtime connects the modules that manage the sidecar, settings, IPC, windows, and updates. It also connects the terminal, personas, screen capture, and the workspace watcher.

Each assistant persona has its own space. When you switch spaces, `selectSpace` updates only `app.personaId`. It does not move a running session or change the workspace, the project folder the app uses.

## Preload bridge

Before the page loads, `electron/src/preload.ts` calls `contextBridge.exposeInMainWorld('electronAPI', { ... })`.

Through **contextBridge**, Electron shares a limited set of methods with the page. You can check their signatures in the `ElectronAPI` type in `electron/src/shared/api.ts`.

The renderer checks for `window.electronAPI` before calling a method. That way, you can also use `pnpm run dev` in a normal browser without Electron.

## IPC contract

Most of the methods below let the renderer ask Electron for help with desktop tasks. For example, when several files change at once, the workspace watcher waits briefly and refreshes the affected parts of the UI once. This avoids a separate refresh for every change.

| Method                                                                    | Purpose                                              |
| ------------------------------------------------------------------------- | ---------------------------------------------------- |
| `restartCometMind()`                                                      | Restart the entire sidecar, usually only after a host or port change. |
| `getWorkspacePath()` / `selectWorkspacePath()` / `setWorkspacePath(path)` | Workspace path management                            |
| `getProviderSettings()` / `saveProviderSettings(settings)`                | Merge the two files on read, split them on save, and apply changes such as a reload. |
| `fetchProviderModels(config)`                                             | Model list for providers that use an API key         |
| Codex / xAI auth helpers                                                  | Subscription session sign-in, or auth path discovery |
| MCP OAuth                                                                 | CometMind HTTP OAuth flow, not Electron IPC          |
| `readCursorMcpConfig()`                                                   | Import a Cursor-style MCP config                     |
| `notifyJob()`                                                             | Desktop notifications for job changes                |
| `watchWorkspace()` / `onWorkspaceChanged()`                               | Debounce UI refreshes after external file or Git changes. |
| Screen-capture access / preference methods                                | Read permission state and open OS settings           |
| `setSidebarOpen(payload)`                                                 | Animate the red, yellow, and green window buttons (traffic lights) on macOS. |
| `getFullScreen()` / `onFullScreenChange`                                  | Sync full-screen window state                        |
| `getAppVersion()`                                                         | Version string                                       |
| `checkForUpdates()` / `installUpdate()`                                   | Check for and install updates with the Sparkle library for macOS and electron-updater. |
| `setOpenAtLogin(enabled)`                                                 | macOS login item                                     |

Authorization for external tool servers that use the Model Context Protocol (MCP) takes a different path. CometMind handles OAuth over HTTP rather than Electron IPC. You approve access in your browser, and the app receives a token.

To trace an IPC call, start with the stable renderer contract in `electron/src/shared/api.ts` and `electron/src/preload.ts`. Then follow how `electron/src/domains/runtime-ipc.ts` connects the handlers and `electron/src/domains/ipc.ts` registers the channels. Use these module names rather than line numbers, which can change.

## Sidecar lifecycle

### Binary resolution

```text
Development:  ../cometmind/dist/cometmind (built by make dev)
Production:   extraResources/cometmind (bundled by electron-builder)
```

When electron-builder packages the desktop app, it uses **extraResources** to include the CometMind binary alongside the app.

### Start sequence

```text
spawn(cometmind, ["serve", "--port", "7700", "--watch-parent"])
  → poll GET /api/v1/health until 200
  → mark runtime as connected
```

With `--watch-parent`, the sidecar exits if Electron’s main process stops. The flag takes no argument, so leave out the parent process id (the number the operating system assigns to Electron’s main process).

### Stop sequence

```text
SIGTERM sidecar
  → wait for process exit (critical!)
  → resolve stop promise
```

Electron sends **SIGTERM** to ask the sidecar to stop, then waits for it to exit. The old process must free port 7700 and release the lock on the local SQLite database’s write-ahead log (WAL). SQLite uses this log when it writes data. If the new sidecar starts too soon, the connection fails.

### Reload vs restart vs gateway recycle

| Change class                                                                                                    | Behavior                                                |
| --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| Most runtime settings, including providers, memory, MCP, ACP/harness, storage cleanup, jobs, and autonomy | `Runtime.Reload` applies changes in place, so the process keeps running and the chat turn can continue. |
| `cometmind.gateway.*` (Discord token or env) | Stop and restart only the gateway (a recycle). The main `serve` process keeps running. |
| The host address or port the server listens on (the process bind) | Restart the main sidecar. |
| Desktop-only fields (`appearance`, `shortcuts`, `app`)                                                          | CometMind does not apply these. Only Electron handles them. |

For example, you can switch the external coding program (the ACP harness) without restarting CometMind. You can also change the jobs reconcile interval to control how often the worker checks the queue, or enable autonomy so jobs can start without a new user message.

A manual `restartCometMind()` IPC call still forces a full restart. Details are in the Restart Rules section of [../SETTINGS_AND_PERSISTENCE.md](../SETTINGS_AND_PERSISTENCE.md).

## Settings persistence

### Two-file model

| File                                   | Owns                                                                                                            |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `~/.cometmind/cometline-settings.json` | Runtime settings: providers and `cometmind.*` (ACP, MCP, memory, jobs, gateway, and more). Mode `0600`.         |
| `~/.cometmind/cometline-desktop.json`  | Desktop UI: `appearance`, `shortcuts`, `app`, plus a stamped `systemPromptPath`. `patch_settings` rejects these keys. `save_persona` is the exception: Orb writes another persona into `app.personas`. |

Electron writes `systemPromptPath` into the desktop file. It protects the runtime file with mode `0600`, so only the file owner can read and write it.

When you open Settings, Electron combines the two files into one view. When you save, it splits the settings between the files again.

Older versions kept both groups of settings in one JSON file. The first time Electron reads that file, it moves the desktop keys into the desktop file. This migration is idempotent: running it again leaves the result unchanged. CometMind reads only the runtime file and creates it with default values if it’s missing.

### Save flow

```text
Renderer draft → saveProviderSettings IPC
  → normalize full settings blob
  → split write: cometline-settings.json + cometline-desktop.json
  → refresh shortcuts / open-at-login / icon / native listeners
  → sync Discord gateway process if needed
  → Runtime.Reload, gateway recycle, or full restart per classify rules
  → renderer reconnects only when a full restart was requested
```

Before writing either file, Electron normalizes the full settings object (the blob) so its values follow a common format. The classification rules then determine whether to reload settings, restart just the gateway, or restart the entire sidecar.

If another program edits `~/.cometmind/cometline-desktop.json`, you don’t have to refresh the window. `watchSettingsFile` in `electron/src/domains/runtime.ts` detects the change, reads the file, and broadcasts the new settings through `onProviderSettingsChanged`. The layout applies them with `settingsStore.apply`. If the file is missing, the app waits until the next launch without reporting an error.

### Normalization

Both `electron/src/domains/settings.ts` and `settings/schema.ts` normalize settings. The renderer checks values when it loads them, but Electron makes the final decision about which values to save.

Split and merge helpers live in `electron/src/domains/settings-domain.ts`. Classify logic stays on the Go side, in `cometmind/internal/settingsapply/`.

Key sections:

| File     | Section                                               | Contents                                                                         |
| -------- | ----------------------------------------------------- | -------------------------------------------------------------------------------- |
| settings | `providers[]`, `defaultModelId` / `defaultProviderId` | Provider configs and default model roles                                         |
| settings | `cometmind`                                           | ACP/harness, MCP, memory, jobs, autonomy, scheduler, storage, gateway. `maxTokens` may still be in the file, but the agent does not use it as the reply limit. |
| desktop  | `appearance`                                          | Hero glow, caret trail, and more                                                 |
| desktop  | `shortcuts`                                           | Keyboard bindings                                                                |
| desktop  | `app`                                                 | openAtLogin, intro completion, `personaId` (the open space), and more            |

To change how the app connects to a model service, edit its provider configuration. For visual effects such as the hero glow or caret trail, use the appearance settings instead.

## Model discovery

Electron’s main process finds the available models for each provider. CometMind does not handle this step.

| Provider method                | Discovery                                                            |
| ------------------------------ | -------------------------------------------------------------------- |
| `opencode-go`                  | Uses a list built into the source code instead of fetching it over the network. |
| `anthropic`                    | `GET {baseURL}/v1/models` with header `x-api-key`                    |
| `openai` / `openai-compatible` | Sends a secret bearer token with `GET {baseURL}/models` to prove access. |
| `codex`                        | ChatGPT subscription session (`~/.codex/auth.json` or `$CODEX_HOME`) |
| `xai`                          | Reuses the local Grok session (`~/.cometmind/xai/auth.json`). |

For example, if you’ve already signed in to Grok locally, xAI can use that session’s token instead of an API key.

For providers that use API keys, Settings calls `fetchProviderModels` over IPC. Codex and xAI have their own authentication calls. If a temporary error interrupts a fetch, the app retries four times before stopping. Models you enter by hand stay in the provider’s `manualModels` list after the next fetch.

## Workspace management

```text
getWorkspacePath():
  1. COMETMIND_WORKSPACE_PATH env
  2. ~/.cometmind/cometline-workspace.json
  3. Default (often repo root or last used)

setWorkspacePath(path):
  → persist to cometline-workspace.json
  → POST /api/v1/workspaces to CometMind
  → renderer reloads session list
```

To set the workspace from outside the app, define the `COMETMIND_WORKSPACE_PATH` environment variable before launch. It takes priority over the path the app saved to disk in `cometline-workspace.json`.

## Logs and other paths

| Path                                      | Role                                      |
| ----------------------------------------- | ----------------------------------------- |
| `~/.cometmind/logs/cometline.log`         | Main sidecar log. At 10MB it rotates to `.log.1`. |
| `~/.cometmind/logs/cometline-gateway.log` | Discord gateway log                       |
| `~/.cometmind/tool-output/`               | Full results that were too large to show in chat |
| `~/.cometmind/agent-tmp/`                 | Shared temporary files for the agent      |

When the main log reaches 10MB, the app renames it to `.log.1` and starts a new log. If a tool result looks incomplete, check the tool output folder for the full text.

## Production URL scheme

The packaged app registers `app://bundle` so Electron can use the `app://` protocol to load pages and files from the bundle.

```text
app://bundle/index.html     → SPA entry
app://bundle/_app/...       → static assets
Fallback to index.html for client-side routes (/session/{id})
```

The desktop UI runs as a single-page app (SPA). It loads one HTML page, then changes routes in the browser. Scripts and styles load as static files. If a URL does not match a file, Electron returns `index.html` so the client can handle the route.

Without this fallback, reloading a session URL in the packaged app would return 404.

## Auto-update

- On macOS, updates use electron-updater and Apple’s notarization process, which checks the app before you open it.
- The renderer calls `checkForUpdates` and `installUpdate` over IPC.
- `UpdateButton.svelte` displays the update control over the page.
- Whenever the update state changes, Electron calls `onUpdateState` to notify the renderer.

## Native macOS features

| Feature                 | Implementation                           |
| ----------------------- | ---------------------------------------- |
| Traffic light animation | Opening or closing the sidebar moves the window controls |
| Hide on close           | The window hides instead of quitting     |
| Tray icon               | Optionally show the app alongside the other status icons in the system tray. |
| Login item              | `setOpenAtLogin`                         |

## Packaging pipeline

```bash
make package
  → cd cometmind && go build → dist/cometmind
  → cd cometline && pnpm build (SvelteKit static)
  → electron-builder (DMG/ZIP)
```

The `extraResources` field in `package.json` tells electron-builder to ship the sidecar binary outside Electron’s asar archive so it can run as a separate program.

`pnpm run build:electron-main` runs `scripts/build-electron.mjs`. It combines the main process source files into one bundle, starting at `electron/src/main.ts` and writing the result to `electron/dist/main.js`. The source uses ESM, the modern JavaScript module format.

The same script builds a separate bundle from the TypeScript preload script at `electron/src/preload.ts`. For this file, Electron loads the older CommonJS module format.

## Electron concern map

Use module and symbol names to find the code you need. Line numbers can change between releases.

| Concern                                    | Where to look                                                                |
| ------------------------------------------ | ---------------------------------------------------------------------------- |
| Where the ESM main process starts and connects the modules | `electron/src/main.ts`, `app.ts`, `domains/runtime.ts` |
| Starting, stopping, and checking the sidecar | `domains/cometmind-lifecycle.ts` |
| Settings merge / split / normalize         | `domains/settings.ts`, `domains/settings-domain.ts`                          |
| Outside desktop-settings write             | `watchSettingsFile` in `domains/runtime.ts`                                  |
| Reload / restart / gateway apply           | `domains/runtime-ipc.ts`, `domains/cometmind-lifecycle.ts`                   |
| Workspace                                  | `domains/settings.ts`, `domains/runtime-ipc.ts`                              |
| Model discovery and subscription auth      | `domains/provider-auth.ts`                                                   |
| Ollama health checks, model management, and downloads | `services/ollama.ts` |
| Cursor `mcp.json` import                   | `domains/provider-auth.ts`, `domains/runtime-ipc.ts`                         |
| Auto-updater                               | `domains/auto-updater.ts`                                                    |
| Window / tray / traffic lights             | `domains/windows.ts`, `domains/app-menu-tray.ts`, `domains/window-chrome.ts` |
| Preload and typed IPC contract             | `preload.ts`, `shared/api.ts`, `domains/ipc.ts`                              |

To trace a model pull, for example, start in the Ollama service to see how it downloads the model. To see how Electron starts the sidecar, follow the lifecycle module instead.

## Invariants

When you change the desktop shell, check that these rules still hold. The second column shows what can go wrong if you break one.

| Rule                                             | If broken                   |
| ------------------------------------------------ | --------------------------- |
| The renderer never imports Node                  | The page can run system code |
| Native access goes only through preload IPC      | Main and renderer duties get mixed |
| Sidecar stop waits for process exit              | Port 7700 or the WAL lock stays busy |
| Settings files use mode 0600                     | Other users can read API keys |
| Desktop keys stay out of agent tools             | Agents can change UI state  |
| `app://bundle` has an SPA fallback               | Reload of a packaged route fails |
| MCP OAuth token files stay outside settings JSON | Secrets can be written into the settings file |

## What's next

[08-cometline-frontend.md](./08-cometline-frontend.md) covers SvelteKit routes, stores, the SSE reducer, and chat UI components.
