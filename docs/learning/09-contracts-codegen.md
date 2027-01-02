# 09 - Contracts and Generated Code

> **Prerequisite:** [08-cometline-frontend.md](./08-cometline-frontend.md)  
> **Next:** [10-development-guide.md](./10-development-guide.md)

## Why contracts matter

Cometline's three modules share **contracts** that describe the data they exchange and store. If you change a field in one module but leave the others expecting the old format, you may see a type error. Some problems are harder to spot: the UI may show the wrong data without reporting an error, or the app may fail to read saved data.

Use the map below to find the source file for your change. Some tools generate code from these files, while other parts of the app need matching edits by hand.

## Contract map

```text
cometmind/openapi.yaml          → TS client + Go types
cometmind/internal/db/schema.sql → sqlc Go queries
cometmind/internal/event/event.go → SSE wire format (mirrored in openapi.yaml)
cometline/src/lib/features/settings/schema.ts → must match cometmind/internal/runtimesettings/defaults.json
```

**Rule:** Edit the source and run the generator. The next run will overwrite any changes you make directly to a generated file.

---

## OpenAPI contract

### Source

Start with `cometmind/openapi.yaml` if the client and server disagree about the HTTP API. This **OpenAPI** file describes both the requests and responses for **REST** calls and the live events the server sends through **SSE** (Server-Sent Events).

### Generated outputs

| Output            | Generator             | Path                                         |
| ----------------- | --------------------- | -------------------------------------------- |
| TypeScript client | `@hey-api/openapi-ts` | `cometline/src/lib/generated/cometmind-api/` |
| Go types          | `oapi-codegen`        | `cometmind/internal/apigen/types.gen.go`     |

### Regenerate

```bash
# From repo root
make generate

# Or individually
cd cometline && pnpm run generate:api
cd cometmind && go generate ./internal/apigen
```

### When to update

- You add, remove, or change an API endpoint.
- You change the schema for a request or response.
- You add a new `StreamEvent` type.

For example, adding a field to a response changes its schema even if the endpoint still uses the same path.

### Checklist for API changes

1. Edit `openapi.yaml`.
2. Run `make generate`.
3. Implement the generated strict-server method in `internal/server/`. Only excluded routes, such as the one in `messages.go`, are registered by hand in `routes.go`.
4. If the route changes configuration or uses stored credentials, protect it in `internal/server/auth.go` and mark it with `clientToken` in `openapi.yaml`.
5. Update the matching file in `cometline/src/lib/client/` if a hand-written path changes.
6. If SSE types change, update the code that handles those events. Check `reducers/chat.ts` for chat updates, `sessions/session-runtime-events.ts` for run and queue events, and `memory-toasts` or the layout for other runtime updates. Some events need changes in more than one place.
7. Add or update tests in `cometmind/internal/contract/contract_test.go`.

### Client token

Protected operations list the `clientToken` security scheme. Clients send `Authorization: Bearer <token>`, and the server answers `401` without it. `requiresClient` in `internal/server/auth.go` enforces the rule. It covers every write under prefixes such as `/api/v1/settings` automatically, so a new route there also needs the mark. `TestOpenAPIMarksProtectedRoutes` fails if the code and the spec disagree.

---

## SSE event contract

Each SSE event arrives as a JSON object. The receiver uses the `type` field to tell, for example, whether to append text or display a tool call. This field acts as the discriminator, so the Go code and the OpenAPI `StreamEvent` schema must agree on the event types.

### Full event catalog

**Turn rendering:** `text_delta`, `reasoning_start`, `reasoning_delta`, `tool_call`, `tool_result`, `step_finish`, `turn_status`, `turn_recover`, `error`, `done`

**Runs and queue:** `run_started`, `run_finished`, `queue_popped`, `session_cleared`

**Delegation:** `subagent_started`, `subagent_progress`, `subagent_finished`

**Context and memory:** `context_budget`, `memory_injected`, `memory_updated`, `memory_compaction_completed`

**Runtime notifications:** `inbox_message_created`, `inbox_message_archived`, `personas_changed`, `settings_changed`, `skill_review_updated`, `wiki_review_updated`, `skill_curator_deleted`, `skill_curator_merged`

**Media:** `assistant_image`, `assistant_video`

### Consumer matrix

| Consumer                                                    | Events                                                |
| ----------------------------------------------------------- | ----------------------------------------------------- |
| Chat reducer (`reducers/chat.ts`)                           | Session-turn rendering, including `turn_recover` and context budget |
| Transcript UI (`MessageContextChips`, image bubble/lightbox) | Persisted message-context references and `assistant_image` media |
| Session runtime events (`sessions/session-runtime-events.ts`) | `run_started`, `run_finished`, `queue_popped`, and `session_cleared` |
| Runtime SSE (`GET /api/v1/events` → layout / memory toasts) | Background memory lifecycle, inbox-created/archived notifications, review results, and persona and settings changes |

The chat reducer turns incoming events into updates to the conversation. For example, the transcript can show a saved image inside a message bubble and open it in a larger view over the page (a lightbox). Background memory updates and inbox notifications appear outside the chat.

### Go source of truth

In `cometmind/internal/event/event.go`, you'll find the Go structs for each event and the helper functions that send them, such as `TextDelta`, `ToolCall`, and `Done`.

### TypeScript mirror

`cometline/src/lib/types.ts` re-exports the `StreamEvent` union that `make generate` builds from `openapi.yaml`. Each event shape needs to match the corresponding event in Go.

### Adding a new SSE event

1. Extend `StreamEvent` in `openapi.yaml`.
2. Add a struct and an emitter in `event/event.go`.
3. Run `make generate`.
4. Handle the event in `reducers/chat.ts`, `sessions/session-runtime-events.ts`, or the layout. `node scripts/check-repo-invariants.mjs` fails if none of them names it. For example, when compaction finishes shortening stored memories, the UI shows a runtime notice rather than adding a chat row.
5. If the event needs a new visual element, add a component or a `ChatItem` variant. Place a new variant in `features/chat/thread-layout.ts`.
6. Extend `contract_test.go`.

---

## Database contract (sqlc)

### Sources

| File                        | Role                              |
| --------------------------- | --------------------------------- |
| `internal/db/schema.sql`    | Table definitions                 |
| `internal/db/queries/*.sql` | SQL queries with named parameters |

`sqlc` generates Go code from these SQL files.

### Generated (do not edit)

| File                    | Contents      |
| ----------------------- | ------------- |
| `internal/db/*.sql.go`  | Query methods |
| `internal/db/db.go`     | DB wrapper    |
| `internal/db/models.go` | Row structs   |

The Go code calls the generated query methods through the database wrapper, so you can change the SQL without rewriting that layer by hand.

### Regenerate

```bash
cd cometmind && go run github.com/sqlc-dev/sqlc/cmd/sqlc@v1.31.1 generate
```

The command runs the same sqlc version listed in the `sqlc vX.Y.Z` header of the generated files. You don't need a separate installation.

### Migrations

CometMind creates new databases from `schema.sql`. To upgrade existing databases, it runs SQL files from `internal/db/migrations/` that are built into the program. `TestMigrationsFromV1MatchFreshSchema` fails if the upgraded database doesn't match `schema.sql`.

When you change `schema.sql`, add the next numbered migration for existing users. Each migration records its progress in `user_version`. If a file contains `DROP TABLE`, the rebuild runs in one transaction so all changes succeed or fail together. The only step in Go is `skipIfApplied` in `internal/db/migrate.go`.

### Checklist for schema changes

1. Edit `schema.sql`.
2. Add `internal/db/migrations/NNNN_description.sql` for the next version. Do not add a Go slice of statements.
3. Add or update queries in `queries/*.sql`.
4. Regenerate with the pinned sqlc command above.
5. Update `session/service.go` if domain logic changes.
6. Update server handlers and tests.

---

## Electron IPC contract

Electron uses inter-process communication (**IPC**) to pass messages between the renderer and the main process. No generator keeps the two sides in sync, so you need to update them together.

| Source                                | Mirror                                               |
| ------------------------------------- | ---------------------------------------------------- |
| `electron/src/shared/api.ts`          | TypeScript `ElectronAPI` interface                   |
| `electron/src/preload.ts`             | Exposed methods                                      |
| `electron/src/domains/runtime-ipc.ts` | Typed handler composition                            |
| `electron/src/domains/ipc.ts`         | `ipcMain.handle` / `ipcMain.on` channel registration |

When you add an IPC method, declare it in the shared type, expose it to the renderer through the preload bridge, and update the matching handler or domain registration.

---

## Settings schema

The UI edits settings as one object. In `cometline/src/lib/features/settings/schema.ts`, Zod checks this object and converts its values to the format the app expects.

Each part has one owner:

- CometMind keeps runtime settings, including providers and `cometmind.*`, in `~/.cometmind/cometline-settings.json`. Clients use `GET` and `PATCH /api/v1/settings`.
- CometMind keeps personas in its database. Clients use `/api/v1/personas`.
- The client keeps `appearance`, `shortcuts`, and `app`. Electron stores them in `~/.cometmind/cometline-desktop.json`.

The OpenAPI spec describes the runtime settings document as an open object. `cometmind/internal/runtimesettings/defaults.json` holds the defaults, and `schema.test.ts` checks that they match the TypeScript defaults. Electron imports the same TypeScript schema for desktop preferences.

`cometmind/internal/settingsapply` decides how to apply a change. Prefer a reload when possible. Some changes require stopping and starting the gateway (a gateway recycle). A full restart is for process-level changes such as the log level.

`internal/settingsapply/testdata/apply-cases.json` records the expected choice for sample changes. Add a case there for a new runtime group.

When you add a settings field, update the TypeScript schema, the Go defaults, and `internal/config` together, especially if the field affects when the app reloads or restarts. See [../SETTINGS_AND_PERSISTENCE.md](../SETTINGS_AND_PERSISTENCE.md).

---

## Codegen freshness check

```bash
make check   # includes codegen freshness verification
```

Before you commit a contract change, run `make generate` and then `make check`. The automated checks in CI will fail if the generated files no longer match their sources.

---

## Contract dependency diagram

```mermaid
flowchart TB
    OAPI[openapi.yaml]
    SCHEMA[schema.sql]
    QUERIES[queries/*.sql]
    EVENTS[event/event.go]

    OAPI -->|openapi-ts| TS[generated/cometmind-api/]
    OAPI -->|oapi-codegen| GO[apigen/types.gen.go]
    SCHEMA -->|sqlc| SQLGO[db/*.sql.go]
    QUERIES -->|sqlc| SQLGO

    TS --> CLIENT[client/cometmind.ts]
    TS --> TYPES[types.ts partial]
    EVENTS --> SERVER[server.go SSE write]
    EVENTS --> TYPES
    TYPES --> REDUCER[reducers/chat.ts]
    SQLGO --> SESSION[session/service.go]
    SESSION --> SERVER
```

---

## Version skew risks

If a change works in one module but fails in another, check whether they still use the same version of the contract.

| Scenario                                                             | Symptom                                     | Fix                                                                                                                           |
| -------------------------------------------------------------------- | ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `openapi.yaml` changed, but the TS client was not regenerated       | Type errors in the client                   | `make generate`                                                                                                               |
| `schema.sql` changed, but sqlc was not run                          | Compile errors in session                   | Run the pinned sqlc command above                                                                                             |
| New SSE event exists in Go only                                     | The reducer ignores the events              | Add it to `openapi.yaml`, run `make generate`, and handle it |
| A protected route lacks `clientToken` in the spec | `TestOpenAPIMarksProtectedRoutes` fails | Mark the route in `openapi.yaml` |
| The migration is missing                                            | The database breaks for existing users      | Add the next `internal/db/migrations/NNNN_description.sql`                                                                    |
| The settings schema changed, but the Go defaults did not | `schema.test.ts` fails, or the runtime ignores the field | Update `src/lib/features/settings/schema.ts`, `cometmind/internal/runtimesettings/defaults.json`, and `internal/config` |
| A generated file was edited by hand                                  | The next generate overwrites that edit      | Edit the source only                                                                                                          |

---

## What's next

[10-development-guide.md](./10-development-guide.md) walks you through the commands for common changes and shows how to check your work before opening a pull request.
