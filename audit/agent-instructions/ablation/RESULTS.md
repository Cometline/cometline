# Instruction ablation — execution report

## Ran

- **Probe tests** for rubric tasks exist and were executed on this branch:
  - `go test -race ./internal/contract/...` (includes `TestStreamEventContractCasesCoverOpenAPIDiscriminator`)
  - `go test -race ./internal/repoinvariants/...`

## Not run (environment limits)

| Step | Reason |
|------|--------|
| 3× isolated agent replicates per condition A/B/C | This cloud agent run cannot spawn nine independent Cursor agent sessions on commits that differ only by instruction text. |
| Transcript leak audit (files opened vs prompt-only) | Requires those isolated runs and tool telemetry export. |
| Blinded diff grading with a separate judge model | Requires replicate outputs and a judge pipeline not available in this run. |
| Applying the pre-registered prune rule to delete prose | **Deferred** — no median scores; do not treat ablation as passing or failing any doc set. |

## Recommendation until ablation completes

- Treat **`make check` + `repoinvariants` + shrunk `AGENTS.md`** as the enforced baseline.
- Human learning docs and `ARCHITECTURE_GUIDE.md` are labeled **human-only**; they were not deleted pending product/education review.
- Re-run ablation using the protocol in `preregistered.json` on a machine that can launch isolated agents.