# AGENTS.md

Instructions for AI agents and contributors working on this monorepo.

**Mechanically enforceable rules** (module layout, codegen/sqlc freshness, migrations, SSE contract coverage, hand-registered routes, frontend layout, color tokens, and more) are enforced by `make check` and `cometmind/internal/repoinvariants`. Do not re-litigate those in prose — fix the code and keep tests green.

**This file keeps judgment calls** that automation cannot make: ownership, scope, style taste, product/runtime boundaries, and how to navigate the repo.

## Monorepo map

| Path | Owns |
|------|------|
| `comet-sdk/` | Provider-agnostic LLM streaming and adapters |
| `cometmind/` | Agent runtime, SQLite, HTTP/SSE API, tools |
| `cometline/` | SvelteKit + Electron desktop UI |

Dependency direction is **cometline → cometmind → comet-sdk**. Run Go tooling inside `comet-sdk/` or `cometmind/`, not the repository root (no `go.work`).

Wire contracts and generated artifacts: `cometmind/openapi.yaml` and `cometmind/internal/db/schema.sql` are source of truth; run `make generate` after OpenAPI changes.

## Judgment calls

1. **Own the right module first.** If you change API, SSE, persistence, or IPC, update every layer that consumes the contract — do not patch only the symptom you see.
2. **Conventional commits** — `type(scope): description`, for example `feat(cometline): …`, `fix(cometmind): …`, `refactor(comet-sdk): …`.
3. **Match existing code style** in the package you touch. Use `docs/CONVENTIONS.md` and `cometline/docs/FRONTEND_PATTERNS.md` for humans; do not invent parallel patterns.
4. **Comments** only when logic is non-obvious; let tests and names carry enforceable behavior.
5. **Product/runtime text is not repo trash** — `cometline/SOUL.md`, `cometline/SOUL_MAN.md`, and `cometmind/internal/skills/builtin/*/SKILL.md` ship to **end users**. Do not delete or slim them unless product behavior is clearly dead.
6. **User-authored Agent Skills** live outside the repo (`~/.cometmind/skills/`, workspace `.agents/skills/`). Treat them as user data.
7. **Live provider tests** in `comet-sdk/` need API keys (`make test-live`); normal `go test` / `make check` stay CI-safe.
8. **Prefer reading contracts and code** over loading the full learning series into context. Human onboarding lives under `docs/learning/` and `ARCHITECTURE_GUIDE.md`.

## Workflow

1. Identify the owning module and blast radius before editing.
2. Implement the smallest correct change; avoid drive-by refactors.
3. Run targeted tests for packages you touched, then **`make check`** before hand-off.
4. For desktop behavior, verify with **`make dev`** when the change is not fully covered by automated tests.

### Closed-loop self-improvement

You may use Cometline to improve itself: register the repo as a workspace (`cd cometmind && go run . init --workspace ..`), ask CometMind for a change, and review harness output. That is optional; it does not replace `make check`.

## Troubleshooting heuristics

- Sidecar issues: `~/.cometmind/logs/cometline.log`, `make port`, confirm `cometmind/dist/cometmind` exists.
- Settings: `~/.cometmind/cometline-settings.json` (runtime) vs `cometline-desktop.json` (UI-only); agents must not write the desktop file.
- Failures in CI-heavy paths: reproduce with `go test -race` in the relevant module.

## Further reading (humans)

- [README.md](./README.md), [docs/CONVENTIONS.md](./docs/CONVENTIONS.md), [ARCHITECTURE_GUIDE.md](./ARCHITECTURE_GUIDE.md), [docs/learning/](./docs/learning/00-README.md), [cometmind/openapi.yaml](./cometmind/openapi.yaml)
