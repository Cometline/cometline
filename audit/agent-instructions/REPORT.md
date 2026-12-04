# Agent instructions audit — final report

**Baseline:** `main` @ `d616ce2859ac9704913c47b0c7b1ee1e18a72350`  
**Finished on branch:** `cursor/agent-instructions-audit-bcf3`, then fast-forwarded onto `dev` for one PR into `main`

## Summary

| Step | Status |
|------|--------|
| 1. Inventory + claim classification | Done — `inventory.json` (38 markdown files), `generate_inventory.py` |
| 2. Mechanical enforcement + prose deletion | Done — see enforcement table below |
| 3. Blinded ablation (A/B/C) | **Not run** — blockers in `ablation/SCORECARD.md`; **no scores fabricated** |
| 4. Prune-rule deletions from ablation | **None** (no scores) |

## AGENTS.md

- Restored from a 267-byte self-pointer stub to a substantive judgment core (~3.6 KiB).
- **GitNexus trailer reclassified:** MCP tool-operation prose (duplicate of vendor skill paths), **removed from committed `AGENTS.md`**. Not an ablation-driven deletion; classified as `restates_code` / vendor-managed context. `TestAgentsMDHasNoCommittedGitNexusBlock` prevents re-committing the injected block.
- Guard: `cometmind/internal/repoinvariants/agentsmd.go` + `TestValidateAgentsMarkdownRejectsPointerStub` still reject the old stub.

## Mechanical enforcement added

| Area | Enforcement |
|------|-------------|
| Monorepo layout, `go.work`, module `replace` edges | `cometmind/internal/repoinvariants` tests |
| sqlc pin vs generated header | `TestMakefileSQLCVersionMatchesGeneratedHeader` |
| Hand-registered HTTP routes | `TestHandRegisteredRoutesStableSet` |
| SSE `StreamEvent` OpenAPI coverage | `internal/contract/stream_event_coverage_test.go` |
| Frontend feature layout | repoinvariants feature-dir tests |
| Raw hex colors in Svelte | `cometline/scripts/lint-colors.mjs` via `make check` / CI |
| `AGENTS.md` substance + size budget | `ValidateAgentsMarkdown`, size budget test |
| Audit inventory byte sizes | `TestInventoryJSONMatchesFilesystem` |

## Human / product docs (unchanged scope)

- `ARCHITECTURE_GUIDE.md`, `docs/learning/*`: banners mark human onboarding, not default agent load.
- **Product runtime preserved:** `cometline/SOUL.md`, `cometline/SOUL_MAN.md`, `cometmind/internal/skills/builtin/*/SKILL.md`.

## Ablation

Pre-registered rule and condition texts: `ablation/preregistered.json`, `ablation/conditions/{A,B,C}_*.md`.

**Why not run here:** Cloud Agent sessions cannot isolate instruction markdown from bundled workspace rules (plugins, user rules, GitNexus), and there is no separate blind judge pipeline. See `ablation/SCORECARD.md` and `ablation/RESULTS.md`.

**Probe-only evidence (enforcement, not agent performance):**

- `go test -race ./internal/contract/...` — recorded in CI / final `make check` on this branch
- `go test -race ./internal/repoinvariants/...` — same

## Remaining work for a future runner

1. Create three commits on a throwaway branch that differ **only** in `AGENTS.md` / `CLAUDE.md` symlink target content (A/B/C bundles).
2. Start nine isolated agent sessions with **no** extra always-on rules.
3. Transcript leak audit (files opened vs prompt-only mentions).
4. Blinded judge + rubric in `preregistered.json`; apply prune rule; delete prose only where scores justify it.