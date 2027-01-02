# Settings And Persistence

This guide explains the rules behind the settings modal, who owns each kind of
setting, and the save flow across renderer, Electron, and CometMind.

This area is easy to break because the UI is draft-based, some controls save
immediately, some require an explicit Save, and runtime state, persona state,
and client preferences have different owners.

## Source Of Truth

Runtime settings (`providers`, `defaultProviderId`, `defaultModelId`, `cometmind.*`), owned by CometMind:

- `~/.cometmind/cometline-settings.json`
- Clients read and change them through `GET` and `PATCH /api/v1/settings`.

Personas (roster, profiles, SOUL, avatars, preferences, SOUL history), owned by CometMind:

- the `persona*` tables in `~/.cometmind/cometmind.db`
- Clients use `/api/v1/personas` and `/api/v1/soul-histories`.

Client preferences (`appearance`, `shortcuts`, `app`, including `app.personaId`, the space this client has open):

- `~/.cometmind/cometline-desktop.json` in Electron
- `localStorage` under `cometline-settings` in a browser

The renderer joins the three into one `ProviderSettings` object for display. Each part is saved to its own owner.

Relevant files:

- `cometmind/internal/runtimesettings/` - settings service, defaults, and file store
- `cometmind/internal/settingsapply/` - classification, patch merging, and redaction
- `cometmind/internal/persona/`
- `cometmind/internal/config/config.go`
- `cometline/src/lib/stores/settings.svelte.ts`
- `cometline/src/lib/stores/desktop-settings.ts`
- `cometline/src/lib/features/settings/settings-patch.ts`
- `cometline/electron/src/domains/settings.ts`

Rule:

- CometMind no longer reads `config.toml`. Do not write docs or features that assume it.
- Electron never writes `cometline-settings.json`.
- Do not teach agents to edit `cometline-desktop.json` by hand or via tools.
- `persona.Service` is the only writer of persona state.

## Personas

`cometmind/internal/persona` holds every roster rule: membership, built-ins and
their defaults, the installable catalog, avatar tokens, preferences, and SOUL
history. The shipped SOUL text is embedded in the binary, so a headless runtime
has a working roster.

- Persistence sits behind the `Store`, `Reader`, and `Tx` interfaces in `store.go`. `sqlite.go` is the only implementation. Each write is one transaction.
- After a write, CometMind publishes the `personas_changed` event. `serve` also notices writes from other processes, such as a gateway.
- Preference patches can carry the values the client expected. A mismatch is a conflict.
- `save_persona` calls the service directly. Every installed persona has it in its main chats. Discord chats get it only when the gateway has an allowed-users list. A persona can create others and edit itself or another persona. Only Orb edits Orb. The tool cannot delete personas, and Orb cannot be deleted at all.
- Before `save_persona` replaces a SOUL, the previous text goes to SOUL history in the same transaction. Users restore earlier versions in Settings → Personas.
- SOUL proposals are retired. A proposal that was still pending is kept in history, marked as proposed.
- File tools, the workspace file API, and sandboxed commands cannot write `cometmind.db` and its journal files, `cometline-desktop.json`, or the old `personas/` directory.
- The first `serve` on a new profile installs Minako and Souma. A profile is new when it had no `cometline-desktop.json` and no desktop keys in `cometline-settings.json`, and its database holds no chats, memories, jobs, or other earlier content. Electron creates that file before starting CometMind, so it says so with `--created-desktop-settings`. CometMind records the decision once, so later deletions stick.
- Backups include personas because they include the database.
- The TypeScript roster (`cometline/src/lib/personas/roster.ts`) only indexes what CometMind served. Its placeholder for the time before the first answer and its face vocabulary are checked against `cometmind/internal/persona/testdata/`.

`COMETMIND_SYSTEM_PROMPT_PATH` replaces every persona SOUL for that process.

A headless runtime can still set `cometmind.systemPromptPath` in the settings file. That file stands in for the SOUL of every persona without a saved SOUL, and `cometmind settings reload` picks up changes. A `save_persona` call that leaves out `soul_markdown` keeps using the file. The API hides the key and keeps it across client writes. Desktop installs ignore it: a `serve` whose launcher supplied the client token, the gateways it starts, and any data directory with a `cometline-desktop.json` or desktop keys in the settings file.

### Importing personas from older releases

Older releases kept personas in `cometline-desktop.json` and `~/.cometmind/personas/`.
On its first start, CometMind copies them into the database once:

- It reads `cometline-desktop.json`, or the same keys in an old combined `cometline-settings.json`.
- It copies profiles, SOUL text, avatars, preferences, and SOUL history, with pending proposals kept in that history. Old `appearance.heroComposer` and `heroComposerByPersona` values become per-persona glow.
- A recorded path that no longer exists falls back to the same file under the current data directory.
- The copy and its completion mark commit together. A malformed document or a read error stops startup, and the next start tries again.
- The source files stay in place. Electron keeps the old persona keys in `cometline-desktop.json` unchanged and hides them from windows. Those keys can still hold old Discord bot tokens.

## Client Token

Routes that change personas or runtime configuration, spend stored credentials, or start configured processes need `Authorization: Bearer <token>`. Without it they answer `401`. This keeps an agent with `run_command` from calling them directly.

- Protected: every write under `/api/v1/personas`, `/settings`, `/gateways`, `/mcp`, and `/ollama`, every route under `/provider-auth`, plus memory and jobs settings, re-embedding, backup runs, and model lookups. `openapi.yaml` marks each one with the `clientToken` scheme.
- `cometmind/internal/server/auth.go` is the one place that checks credentials. `Authenticator` decides who the caller is, and `requiresClient` decides which routes need one. Remote authentication belongs behind the same interface.
- To protect another route, add it in `auth.go` and mark it in `openapi.yaml`. A test fails when the two disagree.

Where the token comes from:

- Desktop: Electron makes a new token on each launch and writes it to the sidecar over an inherited pipe (`--client-token-fd 3`). It stays in memory, and windows ask for it over IPC. An in-process restart carries it over another pipe. Child processes never inherit it.
- Headless: `cometmind serve` keeps a token in `~/.cometmind/.private/client-token` (mode `0600`). `cometmind token` prints it and `cometmind token rotate` replaces it from the next start. Backups skip that directory.
- `cometmind serve --client-token-stdin` reads a token of your choice from stdin and keeps it in memory only.
- In a browser, paste the token into the setup wizard or Settings → App, or open the app with `#token=<token>`. The tab keeps it in `sessionStorage`.

Agent file tools, every file the runtime reads on its own (through `paths.Open`), and the `run_command` guard on macOS and Linux refuse to read `.private`. Skill exports, backups, and media do not follow symlinks. On macOS, `git` and `rg` helpers also run under that guard while the directory or a subscription session exists.

Limits:

- Agents can still change runtime settings, including MCP servers, with `patch_settings` or by editing `cometline-settings.json`.
- Coding harnesses and MCP servers run without the guard and can read the token file.
- Windows, and Linux without Landlock, have no OS guard, so `run_command` can read the token file there. `--client-token-stdin` avoids the file.
- The guard is best effort. A command that gets another program to act for it outside the guard, such as a git hook run through the workspace git API on Linux, can still reach the file.
- All other routes, including chats and sessions, need no token.

## Subscription Sign-In

CometMind runs ChatGPT (Codex) and Grok (xAI) sign-in in `cometmind/internal/providerauth`. The OAuth protocol lives in `comet-sdk/provider/codex/login.go` and `provider/xai/login.go`.

- `GET /api/v1/provider-auth/{provider}` reports whether a session exists. `POST .../flows` starts a sign-in, `GET .../flows/{id}` polls it, and `POST .../flows/{id}/cancellation` stops it. All of them need the client token and none returns a token.
- xAI uses the device-code flow. The app shows the code and the link.
- Codex uses the browser flow with the `http://localhost:1455/auth/callback` redirect when the app runs on the same machine. Otherwise it defaults to the device-code flow that `codex login --device-auth` uses, which the user may have to allow in ChatGPT security settings. As a fallback, the user can paste the redirect address; `POST .../flows/{id}/redirect` checks its OAuth state.
- Sessions stay in `~/.codex/auth.json` (or `$CODEX_HOME`) and `~/.cometmind/xai/auth.json` (or `$XAI_HOME`).
- `cometline/src/lib/provider-auth/sign-in.svelte.ts` drives the flow, and `ProviderSignInDialog.svelte` shows it for both settings and setup.

Protection and tradeoff: agent file tools, the workspace file API, and the `run_command` guard refuse both files. Delegated coding harnesses run outside that guard, so a delegated Codex CLI still reads and refreshes `~/.codex/auth.json`. That also means a delegated harness, or an MCP server, can read these files, and running `codex` through `run_command` cannot use the login. Backups still include the xAI session.

## Secrets

Secrets are write-only for clients: provider and embedding API keys, MCP `env`
and `headers` values, Discord bot tokens, and other token or password fields.

- A stored secret is served as `__REDACTED__`. An unset one is `""`.
- Omitting a secret or sending `__REDACTED__` keeps the stored value. `""` clears it. A patch that sends `__REDACTED__` for a secret with nothing stored is rejected. The embedding key is exempt because it is derived from a provider or the environment.
- Anything that needs the real value runs in CometMind: model lookups (`POST /api/v1/providers/model-lookups`), Ollama (`/api/v1/ollama/*`), and Cursor MCP import (`POST /api/v1/settings/mcp/cursor-imports`).
- A model lookup uses a stored key only for the method and base URL it was stored with. After changing either, the user enters the key again or saves first.
- Each server previewed from Cursor carries an `importToken`. Sending it back with the server fills in that server's secrets, even after a rename or a restart. Previewed ids never reuse the id of a stored server.
- An embedding key copied from a provider follows that provider's key. Only providers that support embeddings lend a key, and the memory API lends it only for the provider's own endpoint.
- Credential query parameters in MCP URLs, such as `?API_KEY=...`, are redacted too. The settings UI moves an API-key header into the URL, and CometMind hides its value there.

Rule:

- Give a new secret field a name `settingsapply` recognizes, or add the name to `secretNames` in `client.go`.

### Import and export

- `GET /api/v1/settings/export` returns the runtime settings with secrets redacted.
- `POST /api/v1/settings/import` replaces the runtime settings. Redacted or omitted secrets keep the values already stored. A redacted secret with nothing stored stays unset, so moving to a new machine this way needs the secrets entered again.
- `cometmind settings export` and `cometmind settings import` on the host copy the file with its secrets.
- The app has no import or export screen.

## Persistence Categories

There are three persistence modes in the settings area.

### 1. Pending-save settings

These live in the modal draft until the user clicks `Save changes`.

Examples:

- provider config and enabled models
- default model roles
- most `cometmind` runtime config
- appearance settings like caret trail and terminal theme
- mini window inactivity timeout
- storage and retention settings
- memory retrieval, lifecycle, and embedding settings
- MCP server configuration
- jobs, autonomous job worker, and scheduler settings
- image and video generation models

### 2. Instant-save settings

These persist immediately without using the pending-save button.
`settingsStore.savePreferences({ ... })` is the one way to save them.
Open at login and screen capture use their own IPC calls. The open space
(`app.personaId`) is saved by `settingsStore.selectSpace(...)`; a running session
keeps its own persona.

Examples:

- shortcuts
- `app.openAtLogin`
- confirmation prompts and the file search source
- the open space
- workspace panel width
- intro/setup completion flags

### 3. Action-based settings operations

These are not draft-vs-save fields. They are explicit commands.

Examples:

- saving a persona and its preferences (model, glow, Discord) in the persona editor
- fetch provider models
- Codex sign-in
- memory create/delete/search
- memory compaction preview/run
- job create/update/archive/unblock/delete and scheduled-job operations
- MCP connection tests, reconnects, OAuth logins, and Cursor config import
- backups
- workspace selection and cleanup

## The Draft Model

The settings modal is draft-based.

Key behavior:

- `createSettingsController()` owns one open panel: the draft, dirty state, the active tab, instant edits, and saving.
- It clones persisted settings into a local draft when the panel opens and remembers that starting point as `base`.
- Editing controls usually mutate only `controller.draft`. Replacing `controller.draft` also clears model role pins that no longer resolve.
- Closing the modal discards unsaved draft edits.
- Saving sends what changed since `base` and then resets the draft from saved data.
- A clean draft follows changes made elsewhere. A draft with edits keeps them, and saving it leaves untouched fields as the other writer set them.

Important files:

- `cometline/src/lib/features/settings/settings-controller.svelte.ts`
- `cometline/src/lib/features/settings/settings-draft.ts` - pure cloning and memory mapping helpers
- `cometline/src/lib/features/settings/components/SettingsPanel.svelte`

Rule:

- Do not quietly persist draft-only fields during ordinary input changes.

## Dirty-State Rules

Dirty state is snapshot-based, not flag-based.

Key file:

- `cometline/src/lib/features/settings/pending-settings.ts`

Important behavior:

- The `OWNERSHIP` table assigns every settings field to exactly one tab, or to `untracked` when the field is saved outside the draft.
- `pendingSections(draft, persisted)` returns the set of tabs with unsaved edits. It compares normalized `cometmind` values and is a pure function.
- The controller derives `hasPendingChanges`, `saveDisabled`, and `navSectionDirty(...)` from that set plus the memory panel's `isDirty()`.
- `SECTION_PERSISTENCE_HINTS` documents which section fields are pending, instant, or action-based.

Untracked fields:

- `shortcuts`
- every `app` field except `miniWindowInactivityTimeoutMinutes`
- `appearance.heroComposer`, which follows the active persona
- `cometmind.gateway.discord.enabled`

Rule:

- When adding a settings field, decide explicitly whether it is pending-save, instant-save, or action-based, then give it an owner in `OWNERSHIP`. Type checking fails until a new `cometmind` group has one, and `pending-settings.test.ts` fails if a field marks no tab or more than one.

## The `isDirty()` Guardrail In Memory Settings

This is the most important postmortem rule in the settings UI.

Key file:

- `cometline/src/lib/features/settings/components/SettingsMemoryPanel.svelte`
- `cometline/src/lib/features/settings/settings-controller.svelte.ts`

The invariant:

- `isDirty()` is consumed from a `$derived` path in `createSettingsController()`.
- `isDirty()` and everything it calls must be pure reads of reactive state.
- It must not mutate `$state`.

Why:

- Mutating reactive state during a `$derived` evaluation breaks Svelte 5 dependency tracking.
- That regression previously caused embedding changes to stop re-triggering the Save button state, leaving `Save changes` disabled.

Safe pattern:

- `computeEmbeddingPayload(base)` is pure and can be used by `isDirty()`.
- `applyEmbeddingSelection()` is impure and must be used only in save-time code paths.
- `buildSavePayload()` is allowed to call the impure helper because it runs during an explicit save action, not during dirty-state derivation.

Rule:

- Never call `buildSavePayload()`, `syncFields()`, or any mutating helper from `isDirty()` or from anything used by `$derived` dirty-state computation.

## Cross-Layer Save Flow

### Renderer load

`settingsStore.load()`:

- reads client preferences through `getDesktopSettings` in Electron, or from `localStorage`
- fetches runtime settings and the roster from CometMind
- normalizes the joined settings and updates `modelStore`

CometMind may still be starting. `settingsStore.awaitRuntime()` then retries every second, and the settings panel and setup wizard wait for runtime settings. `settings_changed` and `personas_changed` events keep every client current, and a reconnect refetches both.

Key file:

- `cometline/src/lib/stores/settings.svelte.ts`

### Renderer save orchestration

`settings-controller.svelte.ts` owns the modal save flow.

Important behavior:

- syncs panel-owned fields first with `syncFields()`
- preserves current UI selection state across save
- branches for memory-section save semantics
- delegates to `settingsStore.save(...)` without choosing a runtime action
- builds the status message from the `action` and `reload` outcome that come back
- resets the draft from the saved result

Memory-section behavior:

- builds a memory API payload from the memory panel
- mirrors embedding choice into the shared settings draft
- persists shared JSON settings and live memory settings together

### Renderer persistence

`settingsStore.save(...)`:

- normalizes and validates settings
- sends the changed runtime fields to `PATCH /api/v1/settings`
- saves changed client preferences to this client
- waits for CometMind to come back when it reports a restart
- optionally sends `PUT /api/v1/memories/settings`
- runs retention/session sync when the runtime is ready
- returns `{ settings, action, memory, reload }`

`settingsStore.savePreferences(...)` writes client preferences only. It sends only the changed fields, applies them immediately, skips unchanged values, and skips retention sync.

Key files:

- `cometline/src/lib/stores/settings.svelte.ts`
- `cometline/src/lib/features/settings/settings-patch.ts`
- `cometline/src/lib/client/settings.ts`

### CometMind write path

`PATCH /api/v1/settings` takes a JSON merge patch (RFC 7386). `providers` and
`cometmind.mcp.servers` also accept an object keyed by item id, where `null`
removes an item. An optional `base_revision` rejects the patch if settings moved on.

Writes and applies run one at a time, including `patch_settings` from agents. Each one:

- loads the stored document and fills in missing defaults
- merges the patch and restores kept secrets
- validates the result
- chooses `none`, `reload`, `restart`, or `gateway`
- writes `cometline-settings.json` with `0600` permissions
- performs the action, falling back to a restart when a reload fails
- publishes `settings_changed`
- returns the redacted settings, a `revision`, the chosen `action`, and the `reload` outcome

Callers cannot choose the action. The only named exception is `setup-wizard`, which always restarts CometMind.

Key files:

- `cometmind/internal/runtimesettings/service.go`
- `cometmind/internal/settingsapply/client.go`
- `cometmind/internal/runtime/settings.go`

### Electron write path

`saveDesktopSettings` merges the given fields into `cometline-desktop.json`,
refreshes global shortcuts and menus, applies open-at-login, and tells every
window. It ignores runtime keys and keeps a one-time private backup of the file
before the first rewrite.

Key files:

- `cometline/electron/src/domains/settings-apply.ts`
- `cometline/electron/src/domains/settings.ts`

### Backend load path

`cometmind/internal/config/config.go`:

- creates `~/.cometmind/` if needed
- loads `cometline-settings.json` when present
- writes a minimal JSON settings file when it is missing. `serve` writes the full default document from `runtimesettings/defaults.json` first.
- applies env overrides and effective defaults. Overrides such as `COMETMIND_API_KEY` affect the running process only; they are not saved or shown to clients.

Rule:

- If you change the runtime settings shape or semantics, review the renderer schema, `runtimesettings/defaults.json`, and backend loading together. `schema.test.ts` fails when the two sets of defaults differ.

## Restart Rules

Almost all CometMind runtime settings apply via in-place `Runtime.Reload` so the
current chat turn survives. That includes:

- provider / default model / ACP / skills / MCP / prompt-related runtime knobs
- memory settings and embedding/extraction provider rebuilds
- storage cleanup interval and jobs reconcile interval
- autonomy worker config

`cometmind serve` supervises one Discord gateway process per persona that enabled
one (`cometmind/internal/gatewaysup`). It starts them once the port is bound, restarts one
when its settings change, retries a crashed one up to five times with backoff, and stops them at shutdown. `GET /api/v1/gateways`
reports their status. A change under `cometmind.gateway` restarts every gateway
(`gateway` apply class) while `serve` stays up. New gateway platforms should plug
into the same `cometmind.gateway.*` tree and `processctl.GatewayModes()`.

A full restart of `serve` remains only for process-level changes (`logLevel`,
`host`, `port`) and for the setup wizard. Client preferences and personas are not
`patch_settings` targets.

Agent tools `list_settings` / `get_settings` / `patch_settings` (parent registry
only) read/write `cometline-settings.json` through the same service, with API-key redaction and auto-apply
reload / gateway restart. They reject desktop keys (`appearance`, `shortcuts`,
`app`) that belong to the client, `personas`, plus unsupported process-level
paths.

CometMind restart is not required for:

- shortcuts
- open-at-login
- persona edits, including Discord settings (gateway process sync only)
- workspace panel width
- intro/setup flags
- MCP connection tests/reconnect/OAuth actions

Operational detail:

- To restart, `serve` answers the request, shuts down cleanly, and replaces itself in place. The process id stays the same, so Electron keeps tracking the sidecar.
- `Reload` reconnects MCP; in-flight MCP tool calls can fail even though the chat turn continues.

Rule:

- Prefer reload (and `gateway` apply for `cometmind.gateway`) over full serve restart.
- `cometmind/internal/settingsapply/testdata/apply-cases.json` pins `Classify` and
  `ClassifyClient`. Add a case there when a new runtime group appears. A case where
  client changes deliberately differ records `client` and a `reason`.

## Other Persisted Files

Not everything lives in `cometline-settings.json`.

Also persisted:

- `~/.cometmind/cometline-workspace.json` - selected workspace path
- `~/.cometmind/cometmind.db` - runtime SQLite database, including personas
- `~/.cometmind/personas/` - persona files from older releases, kept after the import
- `~/.cometmind/media/{storage_session_id}/` - gallery blobs; survive session/workspace delete until removed in Gallery
- `~/.cometmind/logs/cometline.log` - CometMind sidecar log (10MB rotate → `.log.1`)
- `~/.cometmind/logs/cometline-gateway.log` - Discord gateway log (rotated at gateway start past 10MB)
- `~/.cometmind/tool-output/` - spilled tool output (`@runtime/tool-output` in file tools only); age-purged by retention (default 7 days)
- `~/.cometmind/agent-tmp/` - shared `@runtime/tmp` in file tools only; age-purged by retention (default 3 days)
- `~/.cometmind/mcp-oauth/{server}.json` - MCP OAuth access/refresh token cache
- `~/.cometmind/mcp-oauth/{server}.client.json` - MCP OAuth registered client metadata

Rule:

- Before adding a new file on disk, confirm that the data cannot fit one of the existing storage paths.

## Memory Settings Nuance

There is one subtle area worth calling out.

Shared JSON persistence clearly covers:

- provider-linked embedding selection mirrored into frontend settings

Live runtime API persistence clearly covers:

- `PUT /api/v1/memories/settings`

But the full durability path for every memory retrieval/lifecycle runtime setting is less obvious than the main shared JSON path.

Practical rule for contributors:

- If you change memory settings, verify both immediate runtime behavior after reload and persistence across process restarts.
- Do not assume that because a setting round-trips through the API, it is already persisted in the same way as shared JSON settings.

## Files To Read Before Changing Settings

- `cometline/src/lib/features/settings/components/SettingsMemoryPanel.svelte`
- `cometline/src/lib/features/settings/settings-controller.svelte.ts`
- `cometline/src/lib/stores/settings.svelte.ts`
- `cometline/src/lib/features/settings/pending-settings.ts`
- `cometline/src/lib/features/settings/settings-patch.ts`
- `cometmind/internal/runtimesettings/service.go`
- `cometline/electron/src/domains/settings.ts`
- `cometline/electron/src/domains/settings-domain.ts`
- `cometline/electron/src/domains/settings-apply.ts`
- `cometmind/internal/settingsapply/classify.go`
- `cometmind/internal/settingsapply/client.go`
- `cometmind/internal/config/config.go`

## Tests That Protect This Area

- `cometline/src/lib/features/settings/pending-settings.test.ts`
- `cometline/src/lib/features/settings/settings-controller.svelte.test.ts`
- `cometline/src/lib/features/settings/settings-save.test.ts`
- `cometline/src/lib/features/settings/settings-patch.test.ts`
- `cometline/src/lib/stores/settings-save.svelte.test.ts`
- `cometline/electron/src/domains/settings-domain.test.ts`
- `cometmind/internal/runtimesettings/service_test.go`
- `cometmind/internal/server/settings_handlers_test.go`
- `cometmind/internal/settingsapply/shared_cases_test.go`
- `cometline/src/lib/features/settings/components/SettingsMemoryPanel.svelte.test.ts`
- `cometmind/internal/config/config_test.go`
- `cometmind/internal/server/memory_handlers_test.go`

Rule:

- Settings changes should usually come with an update to one of these tests, especially if the change touches dirty-state or restart semantics.
