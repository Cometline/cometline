# AGENTS.md

Checks already enforce layout, generated code, import direction, SSE kinds, tool registration, IPC channel names, formatting, and tests. This file is only the judgment those checks cannot make. `make help` is the command list. `docs/learning/` is the human tour, not a required read before editing.

## Where to change

- Provider wire protocol, streaming, retries: `comet-sdk/`. Do not import cometmind.
- Agent loop, persistence, HTTP, tools, gateway: `cometmind/`.
- Chat UI, settings, Electron: `cometline/`. Call CometMind through `#lib/client`.

There is no root `go.work`. Run Go from `comet-sdk/` or `cometmind/`.

## When a check is not enough

- A new SSE kind still needs a product decision about which surface consumes it (chat reducer, session runtime, or layout toast). `scripts/check-repo-invariants.mjs` fails if no surface names the kind. It does not decide which surface is right.
- A new tool still needs tests for its own schema and failure behavior. Registration coverage does not prove the tool is correct. A family must not import the parent `tools` package. `TestToolFamiliesDoNotImportParent` fails if it does.
- Schema changes for existing users need a new file in `cometmind/internal/db/migrations/`, not only an edit to `schema.sql`. `TestMigrationsFromV1MatchFreshSchema` checks equivalence, not intent.
- Do not edit `*.gen.go`, `*.sql.go`, `db.go`, or `models.go`. Change `cometmind/openapi.yaml`, `cometmind/internal/event/event.go`, `schema.sql`, or `queries/`, then `make generate` or the pinned sqlc command in the Makefile.
- CometMind owns runtime settings (`~/.cometmind/cometline-settings.json`) and personas (database). Write them only through `internal/runtimesettings` and `internal/persona`. Appearance, shortcuts, and the open space belong to the client (`cometline-desktop.json` in Electron). Do not write that file from agent tools.
- Secrets are write-only for clients. Work that needs a stored key runs in CometMind.
- MCP OAuth tokens live in `~/.cometmind/mcp-oauth/`, mode `0600`, not in settings JSON.
- Finish with the tests that cover the change passing. `make test` is `go test -race ./...` in each Go module. A green run without `-race` does not match CI.

## Commit subjects

`type(scope): description`, imperative, no trailing period. Scopes are `comet-sdk`, `cometmind`, or `cometline`.

## Do not keep restating

If a rule can be a failing test or lint, add that check and delete the sentence. Do not add a tour of features, a second command table, or a "read these docs first" list here.
