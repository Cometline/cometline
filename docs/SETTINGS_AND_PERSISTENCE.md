# Settings And Persistence

This guide explains the rules behind the settings modal, the shared desktop
settings file, and the save flow across renderer, Electron, and CometMind.

This area is easy to break because the UI is draft-based, some controls save
immediately, some require an explicit Save, and some state is shared with the
runtime while other state is desktop-only.

## Source Of Truth

Runtime settings (agent-editable + CometMind):

- `~/.cometmind/cometline-settings.json`

Desktop / UI-only settings (Electron only; `patch_settings` never writes these keys):

- `~/.cometmind/cometline-desktop.json` — `appearance`, `shortcuts`, `app` (persona, open-at-login, …), plus a copy of `systemPromptPath`

Current truth in code:

- Electron merges both files for the Settings UI, and splits on every write
- First read of a monolithic `cometline-settings.json` peels desktop keys into `cometline-desktop.json` (idempotent migration)
- CometMind loads only `cometline-settings.json` (runtime); it ignores the desktop file (`systemPromptPath` is stamped into the settings file by Electron)

Relevant files:

- `cometline/electron/src/domains/settings.ts`
- `cometline/electron/src/domains/settings-domain.ts`
- `cometline/electron/src/domains/settings-apply.ts`
- `cometmind/internal/config/config.go`
- `cometmind/internal/settingsapply/split.go`
- `cometline/src/lib/stores/settings.svelte.ts`

Rule:

- CometMind no longer reads `config.toml`. Do not write docs or features that assume it.
- Do not teach agents to edit `cometline-desktop.json` by hand or via tools.
- `cometline/electron/src/domains/personas.ts` is the only writer of persona state (profiles, preferences, selection, SOUL review). Each write broadcasts and keeps the per-persona Discord gateways in step. `save_persona` leaves a change request in `~/.cometmind/personas/.requests/` and waits for Electron to apply it.

## Persistence Categories

There are three persistence modes in the settings area.

### 1. Pending-save settings

These live in the modal draft until the user clicks `Save changes`.

Examples:

- provider config and enabled models
- default model roles
- most `cometmind` runtime config
- appearance settings like hero glow and caret trail
- persona selection (`app.personaId`, the open space). A running session keeps its own persona.
- mini window inactivity timeout
- storage and retention settings
- memory retrieval, lifecycle, and embedding settings
- MCP server configuration
- jobs, autonomous job worker, and scheduler settings
- image and video generation models

### 2. Instant-save settings

These persist immediately without using the pending-save button.
`settingsStore.savePreferences({ ... })` is the one way to save them.
Open at login, screen capture, and the Discord toggle use their own IPC calls.

Examples:

- shortcuts
- `app.openAtLogin`
- confirmation prompts and the file search source
- Discord gateway enabled/run toggle
- workspace panel width
- intro/setup completion flags

### 3. Action-based settings operations

These are not draft-vs-save fields. They are explicit commands.

Examples:

- fetch provider models
- Codex sign-in
- memory create/delete/search
- memory compaction preview/run
- job create/update/archive/unblock/delete and scheduled-job operations
- MCP connection tests, reconnects, OAuth logins, and Cursor config import
- import/export settings
- workspace selection and cleanup

## The Draft Model

The settings modal is draft-based.

Key behavior:

- `createSettingsController()` owns one open panel: the draft, dirty state, the active tab, instant edits, and saving.
- It clones persisted settings into a local draft when the panel opens.
- Editing controls usually mutate only `controller.draft`. Replacing `controller.draft` also clears model role pins that no longer resolve.
- Closing the modal discards unsaved draft edits.
- Saving replaces persisted settings and then resets the draft from saved data.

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

- prefers `window.electronAPI.getProviderSettings()`
- falls back to `localStorage` in browser/dev contexts
- normalizes settings and updates `modelStore`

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
- saves through Electron IPC, or through browser `localStorage` using the same classifier
- optionally sends `PUT /api/v1/memories/settings`
- runs retention/session sync when the runtime is ready
- reconnects to CometMind when the writer reports `restart`
- returns `{ settings, action, memory, reload }`

`settingsStore.savePreferences(...)` uses the same write path for desktop preferences. It sends only the changed fields, so a stale renderer copy cannot revert runtime settings. It applies them immediately, skips unchanged values, and skips retention sync.

Key file:

- `cometline/src/lib/stores/settings.svelte.ts`

### Electron write path

The `saveProviderSettings` IPC handler calls the writer from `createSettingsSaver(...)`. Saves run one at a time. Each one:

- reads the stored settings
- merges the incoming fields into the stored settings and normalizes the result
- splits and writes `cometline-settings.json` (runtime) + `cometline-desktop.json` (UI)
- applies `0600` permissions
- diffs the settings before and after the write to choose `none`, `reload`, `restart`, or `gateway`
- refreshes global shortcuts
- reloads or restarts CometMind when that action requires it
- syncs Discord gateway side effects
- applies open-at-login
- returns the merged normalized settings, the chosen `action`, and the `reload` outcome

Callers cannot choose the action. The only named exception is `setup-wizard`, which always restarts CometMind.

Key files:

- `cometline/electron/src/domains/settings-apply.ts`
- `cometline/src/lib/features/settings/settings-apply.ts`
- `cometline/electron/src/domains/settings.ts`

### Backend load path

`cometmind/internal/config/config.go`:

- creates `~/.cometmind/` if needed
- loads `cometline-settings.json` when present
- writes a minimal JSON settings file on first boot when it is missing
- applies env overrides and effective defaults

Rule:

- If you change shared settings shape or semantics, review renderer schema, Electron normalization, and backend loading together.

## Restart Rules

Almost all CometMind runtime settings apply via in-place `Runtime.Reload` so the
current chat turn survives. That includes:

- provider / default model / ACP / skills / MCP / prompt-related runtime knobs
- memory settings and embedding/extraction provider rebuilds
- storage cleanup interval and jobs reconcile interval
- autonomy worker config

Discord gateway token / process-env fields recycle the **gateway process only**
(`gateway` apply class via `cometmind.gateway`; today `gateway-discord`). The main
`serve` sidecar stays up. New gateway platforms should plug into the same
`cometmind.gateway.*` tree and `processctl.GatewayModes()`.

Full main-sidecar restart remains only for process-level changes such as listen
host/port and `logLevel`, which Electron passes to the sidecar at startup, and for
the setup wizard. Desktop-only fields (persona/icon, appearance,
shortcuts, packaged prompt path) are not agent-tool apply targets.

Agent tools `list_settings` / `get_settings` / `patch_settings` (parent registry
only) read/write `cometline-settings.json` with API-key redaction and auto-apply
reload / gateway restart. They reject desktop keys (`appearance`, `shortcuts`,
`app`) that belong in `cometline-desktop.json`, plus unsupported process-level
paths.

CometMind restart is not required for:

- shortcuts
- open-at-login
- Discord gateway enabled toggle (gateway process sync only)
- workspace panel width
- intro/setup flags
- MCP connection tests/reconnect/OAuth actions

Operational detail:

- Electron waits for the sidecar to exit before respawning it to avoid port `7700` reuse and SQLite WAL lock issues.
- `Reload` reconnects MCP; in-flight MCP tool calls can fail even though the chat turn continues.

Rule:

- Prefer reload (and `gateway` apply for `cometmind.gateway`) over full serve restart.
- `classifySettingsChange` and `settingsapply.Classify` share one table of cases,
  `cometmind/internal/settingsapply/testdata/apply-cases.json`, and both test suites run it.
  Add a case there when a new runtime group appears. A case where the desktop writer
  deliberately differs records `desktop` and a `reason`.

## Other Persisted Files

Not everything lives in `cometline-settings.json`.

Also persisted:

- `~/.cometmind/cometline-workspace.json` - selected workspace path
- `~/.cometmind/cometmind.db` - runtime SQLite database
- `~/.cometmind/media/{storage_session_id}/` - gallery blobs; survive session/workspace delete until removed in Gallery
- `~/.cometmind/logs/cometline.log` - CometMind sidecar log (10MB rotate → `.log.1`)
- `~/.cometmind/logs/cometline-gateway.log` - Discord gateway log (same rotation)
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
- `cometline/src/lib/features/settings/settings-apply.ts`
- `cometline/electron/src/main.ts`
- `cometline/electron/src/domains/runtime.ts`
- `cometline/electron/src/domains/settings.ts`
- `cometline/electron/src/domains/settings-domain.ts`
- `cometline/electron/src/domains/settings-apply.ts`
- `cometmind/internal/settingsapply/classify.go`
- `cometmind/internal/config/config.go`

## Tests That Protect This Area

- `cometline/src/lib/features/settings/pending-settings.test.ts`
- `cometline/src/lib/features/settings/settings-controller.svelte.test.ts`
- `cometline/src/lib/features/settings/settings-save.test.ts`
- `cometline/src/lib/features/settings/settings-apply.test.ts`
- `cometline/src/lib/stores/settings-save.svelte.test.ts`
- `cometline/src/lib/stores/settings-save-electron.test.ts`
- `cometline/electron/src/domains/settings-apply.test.ts`
- `cometmind/internal/settingsapply/shared_cases_test.go`
- `cometline/src/lib/features/settings/components/SettingsMemoryPanel.svelte.test.ts`
- `cometmind/internal/config/config_test.go`
- `cometmind/internal/server/memory_handlers_test.go`

Rule:

- Settings changes should usually come with an update to one of these tests, especially if the change touches dirty-state or restart semantics.
