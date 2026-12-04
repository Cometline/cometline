# Instruction ablation — execution report

See **`SCORECARD.md`** for the prune rule, blockers, and probe-only results.

## Artifacts prepared for a future ablation runner

| File | Role |
|------|------|
| `preregistered.json` | Prune rule, rubric, tasks |
| `conditions/A_full_baseline_AGENTS.md` | Condition A text (`main` @ d616ce28 `AGENTS.md`) |
| `conditions/B_domain_judgment_core.md` | Condition B (judgment core without GitNexus block) |
| `conditions/C_minimal_root.md` | Condition C (minimal root) |

A future runner should: (1) create three git commits that change only these files (and symlink `CLAUDE.md` → `AGENTS.md`), (2) launch isolated agents with no extra rules, (3) collect transcripts, (4) blind-grade diffs.

## What ran in this Cloud Agent session

- **Probe tests** only (`internal/contract`, `internal/repoinvariants`).
- **Inventory verification** (`TestInventoryJSONMatchesFilesystem`).

## What did not run

Nine isolated agent replicates, leak audit, blinded judge, prune-rule deletions. Reasons are documented in `SCORECARD.md` (missing per-session instruction control, non-isolated rule bundles, no judge pipeline).

## Follow-up on this branch (still no scores)

Committed `AGENTS.md` no longer includes the GitNexus trailer. That removal is a classification (vendor tool-operation prose), recorded in `SCORECARD.md`. Condition B text matches the remaining judgment core. Median scores stay empty.