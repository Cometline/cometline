# Instruction ablation scorecard

## Pre-registered prune rule

From `preregistered.json`: drop the larger instruction bundle unless its **median** task score exceeds the smaller bundle by **≥ 2.0** points (0–10 rubric).

## Agent ablation (conditions A / B / C)

| Requirement | Status |
|-------------|--------|
| 3 isolated replicates × 3 conditions | **Not run** |
| Commits differing only in instruction text | **Not created on remote** (bundles saved under `conditions/` for a future runner) |
| Transcript leak audit | **Not run** |
| Blinded judge on diffs | **Not run** |
| Median scores / prune rule applied | **No scores — no prose deleted on ablation grounds** |

### Precise blockers (what was tried)

1. **No API to start a Cloud Agent with a custom always-applied `AGENTS.md` only.** This run inherits workspace rules, plugins, and user rules from the Cursor product; there is no supported knob in `cursor-cloud` MCP (listed agents, triggered builds, environment JSON) to run nine sessions where *only* markdown instruction files differ.
2. **Cannot disable bundled context** (GitNexus block, Svelte plugin rules, user rules) per replicate, which violates “differs ONLY in the text under test.”
3. **No access to a separate judge model pipeline** for blinded diff grading; only the current agent model is available.
4. **`Task` / subagent spawn** was not used because subagents share the same environment rules and would not produce independent “fresh isolated” instruction ablation.

## Partial: automated probe baseline (not agent performance)

These probes validate that **enforcement** holds on this branch (rubric tasks `sse-event` and `repo-invariants`). They do **not** measure whether extra instruction text helps agents complete tasks.

| Probe | Command | Result |
|-------|---------|--------|
| SSE contract coverage | `go test -race ./internal/contract/...` | Pass (this branch) |
| Repo invariants + AGENTS guard | `go test -race ./internal/repoinvariants/...` | Pass (this branch) |
| Full gate | `make check` | See final report commit |

**Interpretation:** Probes pass ⇒ mechanical rules are test-backed. They say nothing about A vs B vs C agent median scores.

## Docs/skills “never opened”

Not measured (requires ablation transcripts).

## Deletions from ablation

None (no scores).

## GitNexus trailer (classification, not ablation)

The `<!-- gitnexus:start -->` block (~2.9 KiB) was **tool-operation prose** (MCP call recipes and skill paths), not irreducible judgment. It was removed from committed `AGENTS.md` and is rejected by `TestAgentsMDHasNoCommittedGitNexusBlock`. This is not a prune-rule deletion: conditions A/B/C were never scored.