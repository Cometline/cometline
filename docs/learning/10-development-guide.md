# 10 - Development Guide

> **Prerequisite:** [09-contracts-codegen.md](./09-contracts-codegen.md)  
> This is the practical reference for daily work.

## Prerequisites

- macOS 13+ (primary target)
- Go 1.26, Node.js 22, and pnpm 11.3.0 (`mise install` reads them from `mise.toml`)
- You don't need to install golangci-lint, govulncheck, or sqlc separately. The project uses `go run` to run specific versions of these tools.

The setup below is for macOS, the main platform Cometline targets. Once the app runs, use the command reference to find the checks for the module you're changing.

## First-time setup

```bash
git clone https://github.com/Cometline/cometline.git
cd cometline
make install    # pnpm install in cometline/
make dev        # build sidecar + launch Electron dev app
```

`make dev` builds CometMind and launches Electron. CometMind runs alongside the desktop app as a separate process called the sidecar.

To use the UI in a browser, run `cometmind serve` and `pnpm run dev:vite` yourself, then open `http://127.0.0.1:5173/#token=<token>` with the output of `cometmind token`. You can also paste it into the setup wizard or Settings → App. Without the token, CometMind rejects protected calls such as changes to personas and settings.

## Command reference

### Root Makefile

Run these commands from the repository root. After changing the HTTP API in the OpenAPI file, use `make generate` to update both clients and `make check` to verify the result.

| Command          | What it does                                  |
| ---------------- | --------------------------------------------- |
| `make install`   | Install frontend dependencies |
| `make generate`  | Regenerate the TypeScript and Go clients from OpenAPI |
| `make check`     | Check that generated files match their sources, run all tests, and check Svelte code |
| `make build`     | Build the SDK, CometMind, and renderer for production |
| `make package`   | Package the macOS Electron app with its sidecar |
| `make dev`       | Start the development sidecar and Electron |
| `make port`      | Show process listening on `127.0.0.1:7700`    |
| `make clean-log` | Remove `~/.cometmind/logs/cometline*.log`     |

Use `make build` to check the production build, including the renderer that draws the UI. Use `make package` when you need the macOS app with CometMind included.

### comet-sdk

```bash
cd comet-sdk
make test              # CI-safe unit tests
make test-live         # Live provider tests (needs API keys)
make build             # Verify compilation
make lint              # golangci-lint
```

For the same unit tests that run in continuous integration (CI), use `make test`. These tests don't contact a live provider. Use `make test-live` with API keys when you want to check a real provider's response.

### cometmind

```bash
cd cometmind
go test ./...                                    # All tests
go test -run TestPostMessageEmitsDoneAfterRunnerErrorEvent ./internal/server  # Specific test
go build ./...                                   # Verify compile
go run github.com/sqlc-dev/sqlc/cmd/sqlc@v1.31.1 generate  # After schema/query changes
```

To run CometMind directly from the command line during development:

```bash
cd cometmind
go run . init --workspace /path/to/project
go run . serve --port 7700
go run . chat "hello"
```

### cometline

```bash
cd cometline
pnpm run dev       # Vite + Electron
pnpm run check     # Type checking
pnpm run test      # Vitest
pnpm run lint      # ESLint
pnpm run storybook # Storybook
pnpm run build     # Production SvelteKit build
```

## GitNexus for exploration

The current GitNexus repo name is `cometline`.

```bash
node .gitnexus/run.cjs status
node .gitnexus/run.cjs query "concept you're exploring"
node .gitnexus/run.cjs context "SymbolName" -f path/to/file.go
node .gitnexus/run.cjs impact "SymbolName"    # before editing
```

Before editing a function, type, or method, run the impact command with its name to see which parts of the code use it.

Re-index after large changes with `node .gitnexus/run.cjs analyze`.

---

## Extension recipes

Choose the change you want to make below. Each set of steps points to the files you need to update across modules.

### Add a new LLM provider

1. In `comet-sdk/provider/<name>/`, implement the `Provider` interface.
2. Save sample provider responses as test fixtures and use them in `stream_test.go`.
3. In `cometmind/internal/provider/factory.go`, connect the provider ID.
4. In `cometmind/internal/config/config.go`, add a method constant if one is needed.
5. In `cometline/src/lib/features/settings/schema.ts`, add validation.
6. In `cometline/src/lib/types.ts`, add the `ProviderMethod` type.
7. In `SettingsProvidersPanel.svelte`, add UI fields if the provider is not standard.
8. Add model discovery in `cometmind/internal/discovery/models.go`. For a built-in provider, add it to `cometmind/internal/runtimesettings/defaults.json` too. Subscription sign-in lives in `cometmind/internal/providerauth` and the `login.go` files in `comet-sdk`.
9. Run `cd comet-sdk && make test && cd ../cometmind && go test ./...`.

When you test the new large language model (LLM) provider, use the right credentials. Subscription providers use a sign-in session rather than an API key.

### Enable coding-harness delegation

1. In Settings → App, enable **Coding task delegation**. Choose the external coding program (harness) to use: `opencode`, `claude`, or `codex`. The app saves your choice in `cometmind.acp.defaultHarness`.
2. Make sure the shell can find the harness CLI in one of the directories on `PATH`.
3. Leave the command and arguments unchanged. They are fixed in `cometmind/internal/acp/runner.go`, not in settings.
4. Check that the `delegate_coding_task` tool is registered.

Once the tool is available, the agent can use it to pass a coding task to the program you selected.

### Add a built-in tool

1. Add the tool in the matching family under `cometmind/internal/tools/` (`fsops`, `web`, `media`, `jobs`, `mcp`, `memory`, `settings`, `subagent`, `skills`, `inbox`, `spaces`, or `interact`).
2. Implement `toolkit.Tool` with `Spec()` and `Execute()`. A family must not import the parent `tools` package.
3. Register it in `registry_add.go` with the right `ToolSurface` flags in `surface.go`.
4. Add unit tests for the schema and for execution. If the chat should show the tool in a special way, add it to `special-tools.ts` in `cometline/src/lib/features/chat/`.
5. Check `sandbox/pathcheck.go` to see which files the workspace sandbox allows your tool to access.
6. Run `go test ./internal/tools/...`.

### Add a REST endpoint

1. Describe the new API path and its request and response in `cometmind/openapi.yaml`.
2. Implement the generated strict-server method under `cometmind/internal/server`. Routes come from `internal/apigen` (`server.gen.go`).
3. Hand-register a route in `internal/server/routes.go` only for the excluded operations: `postSessionMessage`, `streamSessionEvents`, `streamRuntimeEvents`, `getSessionMedia`, `getMediaContent`, `exportSkill`, and `pullOllamaModel`.
4. Run `make generate`.
5. If the route changes configuration, uses stored credentials, or starts configured processes, require the client token. Add it in `internal/server/auth.go` unless its prefix is already covered, and mark it with `clientToken` in `openapi.yaml`.
6. In `cometline/src/lib/client/`, add the client function to `cometmind.ts` or the matching feature file. UI code calls CometMind only through `#lib/client`.
7. Add a server test in `internal/server/*_test.go`.

To follow a REST request from the UI to the server, start with the client function and find the handler for the same API path.

### Add an SSE event type

1. In `openapi.yaml`, extend the `StreamEvent` schema.
2. In `internal/event/event.go`, add the Go struct and an emitter function that sends the event.
3. Run `make generate`.
4. Check that the generated `StreamEvent` union, which `cometline/src/lib/types.ts` re-exports, includes the event.
5. Handle the event in `reducers/chat.ts` for chat updates, in `sessions/session-runtime-events.ts` for run and queue updates, or in `routes/+layout.svelte` for other background updates. `node scripts/check-repo-invariants.mjs` fails if none of them names it.
6. Add a UI component if a new visual is needed. Decide where a new chat item goes in `features/chat/thread-layout.ts`.
7. Update `internal/contract/contract_test.go`.

With Server-Sent Events (SSE), the server can send updates over an open connection. Check that the client recognizes the new event when it arrives on that stream.

### Change database schema

1. Edit `internal/db/schema.sql` for fresh databases.
2. Add `internal/db/migrations/NNNN_description.sql` using the next number after the highest file number, which marks the current version. If the file contains `DROP TABLE`, the rebuild runs in one transaction. The only step in Go is `skipIfApplied` in `internal/db/migrate.go`.
3. Edit `internal/db/queries/*.sql`.
4. Run `go run github.com/sqlc-dev/sqlc/cmd/sqlc@v1.31.1 generate`.
5. In `internal/session/service.go`, update the domain logic.
6. Run `go test ./internal/session/... ./internal/server/...`. `TestMigrationsFromV1MatchFreshSchema` fails if the migrations produce a different schema from `schema.sql`.

### Add an Agent Skill

1. Create `~/.cometmind/skills/<name>/SKILL.md`.
2. Put `name` and `description` in the YAML frontmatter at the top of the file.
3. Use the Markdown body to explain the steps and give examples.
4. Type `/<name>` in the composer to run the skill.

### Add a settings field

1. In `src/lib/features/settings/schema.ts`, define the field's type and how to convert incoming values to the expected format.
2. Decide whether the key is desktop or runtime. Desktop keys belong to the client, under `appearance`, `shortcuts`, or `app`.
3. Add a UI control in a settings panel under `src/lib/features/settings/`.
4. For a runtime key, add its default to `cometmind/internal/runtimesettings/defaults.json`. If the value is a secret, make sure `settingsapply` redacts it.
5. Update `cometmind/internal/config/` and `settingsapply` so the runtime can read the field and decide whether to reload, restart the gateway, or restart the whole runtime.
6. Decide whether the control should wait for Save changes, save immediately, or start an action. Then give the field an owner in the `OWNERSHIP` table in `pending-settings.ts`.
7. See [../SETTINGS_AND_PERSISTENCE.md](../SETTINGS_AND_PERSISTENCE.md).

### Change jobs or scheduled jobs

1. Edit `cometmind/internal/jobs/` or `cometmind/internal/scheduler/`.
2. If saved data changes, update `cometmind/internal/db/schema.sql`, the queries, and the migrations.
3. If the API shape changes, update `cometmind/openapi.yaml` and run `make generate`.
4. Update `cometline/src/lib/client/cometmind.ts`.
5. Update `cometline/src/lib/features/jobs/`.
6. Check that job leases, events, retention, and notifications still work as expected.

For example, check when a worker's claim on a job expires and how long the system keeps data for completed jobs.

### Change MCP behavior

1. Update how CometMind connects to external tools through MCP in `cometmind/internal/mcp/`.
2. If you change which tools the agent can use, update `cometmind/internal/tools/registry_add.go`. Tool families must not import the parent `tools` package.
3. For management API changes, update `cometmind/openapi.yaml` and the generated clients.
4. Update `cometline/src/lib/features/settings/components/SettingsConnectorPanel.svelte`. `SettingsMCPPanel.svelte` is the older panel and is not the Connector page.
5. For Cursor import, update `cometmind/internal/runtimesettings/cursor.go`.

If you change how users authorize a connector with OAuth, check that the sign-in result reaches the UI through the CometMind API.

---

## Verification before PR

```bash
make check    # full gate from repo root
```

Run the full set of checks from the repository root before opening a pull request (PR).

While working on a single module, run at least the corresponding command below:

```bash
cd comet-sdk && go test ./...
cd cometmind && go test ./...
cd cometline && pnpm run check && pnpm run test
```

For a quick manual smoke test, start the app and try these steps:

```bash
make dev
# Send a message, verify streaming
# Change provider in Settings, verify in-place reload (not full restart)
# Only logLevel, host, or port changes should fully restart CometMind
# Configure/test an MCP server if touching MCP
# Create/claim/complete a job if touching jobs
# Run a tool (e.g. list_dir)
```

Check the main chat and settings flows first. If your change affects MCP or jobs, try the matching steps above as well.

---

## Commit conventions

```
type(scope): description

feat(cometline): add default model picker to settings
fix(cometmind): prevent tool execution path escape
refactor(comet-sdk): extract retry logic into helper
```

Use the module name as the scope: `cometline`, `cometmind`, or `comet-sdk`. For documentation or CI changes that span modules, use `docs` or `ci`.

---

## Runtime paths (debugging)

| Path                                      | Contents                                |
| ----------------------------------------- | --------------------------------------- |
| `~/.cometmind/cometline-settings.json`    | Runtime settings (providers, cometmind) |
| `~/.cometmind/cometline-desktop.json`     | Desktop UI settings                     |
| `~/.cometmind/cometline-workspace.json`   | Selected workspace                      |
| `~/.cometmind/cometmind.db`               | SQLite, including personas              |
| `~/.cometmind/logs/cometline.log`         | Sidecar logs                            |
| `~/.cometmind/logs/cometline-gateway.log` | Discord gateway logs                    |
| `~/.cometmind/mcp-oauth/`                 | Saved tokens for signing in to MCP servers |
| `~/.cometmind/.private/client-token`      | Client token of a standalone `serve` |
| `~/.cometmind/tool-output/`               | Tool output saved to disk (`@runtime/tool-output` in file tools only) |
| `~/.cometmind/agent-tmp/`                 | Shared temp files (`@runtime/tmp` in file tools only) |
| `~/.cometmind/wiki/`                      | Personal wiki (`@runtime/wiki` in file tools only) |
| `~/.cometmind/skills/`                    | Global skills                           |
| `~/.cometmind/cstack/`                    | Cstack workflow pack. Startup installs the bundled snapshot, then tries the remote pack once. Files you change are kept. |
| `~/.cometmind/skill-drafts/`              | Proposed skills awaiting review |

When a file tool gives you a runtime alias for saved output, use the matching path on disk if you need to open the file from a shell.

Environment overrides:

```bash
COMETMIND_PROVIDER=anthropic
COMETMIND_API_KEY=...
COMETMIND_MODEL=claude-sonnet-4-5
ANTHROPIC_API_KEY=...
OPENAI_API_KEY=...
# Codex / xAI use local subscription sessions, not these keys
```

If you're troubleshooting Codex or xAI, check the sign-in session saved on this machine rather than changing the API keys above.

---

## Troubleshooting

| Problem                 | Check                                                                       |
| ----------------------- | --------------------------------------------------------------------------- |
| Sidecar will not start  | `~/.cometmind/logs/cometline.log`, `make port`                              |
| Settings are not saved  | Is the JSON valid? Run `jq . ~/.cometmind/cometline-settings.json`          |
| API returns `401 unauthenticated` | The client token is missing or wrong. In a browser, get it with `cometmind token` and enter it in Settings → App. |
| Streaming has stopped updating | Check the browser console and make sure the reducer returns a new array instead of editing the old one in place. |
| A Go test fails         | Are you in the correct module directory?                                    |
| Generated files no longer match | Run `make generate`, then `make check`                               |
| The GitNexus index is old | `node .gitnexus/run.cjs analyze`                                          |
| MCP OAuth is broken     | Check `~/.cometmind/mcp-oauth/` and Settings → Connector. Google hosts also need the stamped client or `COMETLINE_GOOGLE_OAUTH_CLIENT_ID`. |
| Connector page is empty | Check the saved catalog in local storage, then the remote `cometline-connector` catalog URL |
| Cstack pack will not update | `GET /api/v1/cstack/pack?check=1`, then Settings → Connector → Official Skill Plugin. A failed fetch keeps the last files. |
| A job stays ongoing | Check when the job lease expires, inspect `job_events`, and review the autonomous worker settings. |

If a job still appears to be running, check whether the worker can continue on its own or needs another user message.

---

## Learning path recap

| #   | Doc               | You learned                                          |
| --- | ----------------- | ---------------------------------------------------- |
| 01  | Nutshell          | What Cometline is, and the path of one message       |
| 02  | Architecture      | Boundaries, contracts, and invariants                |
| 03  | Data flows        | Startup, the agent loop, settings, and packaging     |
| 04  | comet-sdk         | The provider interface, streaming, and retries       |
| 05  | cometmind runtime | Turns, runner, sessions, server, and tools           |
| 06  | Features          | Memory, MCP, the coding harness, Discord, skills, and jobs |
| 07  | Desktop           | Electron, the sidecar, IPC, and settings ownership |
| 08  | Frontend          | Routes, stores, the reducer, and components          |
| 09  | Contracts         | OpenAPI, sqlc, and the codegen workflow              |
| 10  | Development       | Commands, recipes, and verification                  |

To connect these topics, follow a streaming reply from the provider to the screen. As each piece arrives, check which rules must stay true across modules. For example, the reducer must leave the previous state unchanged even while the model is still writing.

## Further reading

- [../../AGENTS.md](../../AGENTS.md): rules for agents and for development automation
- [../../ARCHITECTURE_GUIDE.md](../../ARCHITECTURE_GUIDE.md): a contributor map that points at specific lines
- [../SETTINGS_AND_PERSISTENCE.md](../SETTINGS_AND_PERSISTENCE.md): the settings split and reload rules
- [cometmind/openapi.yaml](../../cometmind/openapi.yaml): the API spec
