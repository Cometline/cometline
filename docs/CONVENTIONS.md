# Conventions

One way to do each thing. This page is the short form. Controller, error, and testing details stay in [cometline/docs/FRONTEND_PATTERNS.md](../cometline/docs/FRONTEND_PATTERNS.md). Colors, type, and motion stay in [cometline/STYLING.md](../cometline/STYLING.md) and [FRONTEND_DESIGN_SYSTEM.md](./FRONTEND_DESIGN_SYSTEM.md).

## Go

Modules are `github.com/Cometline/cometline/comet-sdk` and `github.com/Cometline/cometline/cometmind`, on Go 1.26. There is no root `go.work`. The HTTP server is `cometmind/internal/server`. SQLite is opened in `cometmind/internal/sqlite`.

`make lint` runs golangci-lint (`govet`, `staticcheck`, `errcheck`, `errorlint`, `revive`, `depguard`, and the formatters). depguard does not exempt `cmd/session.go` or `internal/session/wire.go`.

Put interfaces next to the code that calls them, not next to the implementation.

Wrap errors with `fmt.Errorf("context: %w", err)` so callers can use `errors.Is` and `errors.As`. Sentinels are package-level `var Err... = errors.New(...)`.

### HTTP handlers

Routes come from the generated Gin strict server in `cometmind/internal/apigen` (`server.gen.go`). Add an operation to `openapi.yaml`, implement the strict-server method, and run `make generate`.

These operations stay hand-registered in `internal/server/routes.go` because the strict generator cannot express them: `postSessionMessage`, `streamSessionEvents`, `streamRuntimeEvents`, `getSessionMedia`, `getMediaContent`, `exportSkill`, `pullOllamaModel`.

The spec documents two error shapes, and both remain: `{error:{code,message}}` (`ErrorResponse`) and `{"error":"string"}` (`SimpleErrorResponse`).

`internal/apigen` is imported only by `internal/server`. `internal/db` is not imported by `internal/server` or `internal/gateway`.

### Migrations

A fresh database is built from `cometmind/internal/db/schema.sql`. Upgrades are the embedded files in `cometmind/internal/db/migrations/`. `TestMigrationsFromV1MatchFreshSchema` fails if `schema.sql` and the migrations drift. A file that contains `DROP TABLE` runs as a transactional rebuild. The only Go-side step is `skipIfApplied` in `internal/db/migrate.go`.

### Tools

`internal/tools` is the registry. Families live in subpackages of that directory. `TestToolFamiliesDoNotImportParent` fails if a family imports the parent package. depguard cannot express that rule: a deny of `internal/tools` also matches `toolkit`, `fs`, and `sandbox`. `TestDefaultRegistryCoversFamilySpecs` fails if a Spec name never reaches the default registry and is not in the optional-deps allowlist.

## Frontend

Feature code lives in `cometline/src/lib/features/{chat,composer,gallery,inbox,jobs,onboarding,settings,shell,sidebar,skills,usage,workspace}`. `src/lib/components/` is shared primitives only.

The renderer calls CometMind only through `#lib/client`. Electron IPC channel names live only in `cometline/electron/src/shared/ipc-channels.ts`. Colors, spacing, and motion use design tokens (`var(--*)` in `app.css`); do not add raw hex in components.
