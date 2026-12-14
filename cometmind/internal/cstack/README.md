# Cstack

Workflow files for cstack mode. The router reads a file only when a task matches its name.

## Bundled snapshot

`snapshot/` is a copy of [Cometline/cometline-cstack](https://github.com/Cometline/cometline-cstack): its `manifest.json` and the playbooks, principles, and functional skills it lists. The pack has no agent kickoffs yet, so the snapshot has none. The folder is embedded into the binary, so cstack works with no network.

- `snapshot/source.json` records the pack commit and date.
- `snapshot/history.json` lists the hash of every body each pack path has had in the pack repo's history.
- `seed-history.json` lists the playbooks and principles this repo embedded before the snapshot existed. It does not change.

Do not edit `snapshot/` by hand. Change the pack repo, then refresh:

```bash
scripts/refresh-cstack-snapshot.sh        # main
scripts/refresh-cstack-snapshot.sh <ref>  # a tag, branch, or commit
cd cometmind && go test ./internal/cstack/
```

The script needs git and node. It builds the new folder next to `snapshot/`, copies only `manifest.json` and the files it lists, writes `source.json` and `history.json`, and then swaps it in. A failed run leaves the old snapshot in place. The tests fail if the manifest and the copied files disagree, or if `history.json` is missing a current body.

## Install rules

- `Root()` installs the snapshot into `~/.cometmind/cstack/` when no pack is recorded, or when the snapshot version is newer than the installed one.
- At startup `EnsurePack()` fetches the remote manifest once, with one deadline for the whole fetch. Shutdown cancels it. Offline or on any error it keeps the installed files and records the error. It does not retry. Settings → Update retries on demand.
- A remote pack is installed only when its version is newer than the installed one. An older remote never replaces a newer bundled snapshot.
- Every remote file is downloaded before the install starts. The install copies the workflow dir to `cstack.staging`, applies the pack there, writes `.pack-state.json` there, and swaps the folder in. A failure or crash leaves the old dir and its state. The next start removes a leftover staging dir and puts back `cstack.old` if the swap stopped halfway.
- A file counts as untouched when its body matches the hash the app last wrote, or any body the pack or this repo has ever shipped for that path. An untouched file is replaced.
- A file the user changed is kept, listed in `kept_edits`, and gets the new pack body next to it as `<name>.new`. To take the new version, move the `.new` file over it or delete the edited file.
- If the bundled install or recovery fails, for example because a file cannot be read or the staging dir cannot be created, startup logs it once, keeps the existing files, and reports it as `last_install_error`. The next successful install clears it. Startup fails only when the workflow dir cannot be used at all: HOME cannot be resolved, the dir cannot be created or is not a dir, or an interrupted swap left `cstack.old` that cannot be put back.
- A remote version that is not a plain integer, such as `v7`, installs nothing and is reported in `last_fetch_error`.
- A `<name>.new` file whose pack file was dropped from a later pack is deleted on the next install.
- A pack file the user deleted comes back on the next install. Deleting a file is how you reset it. Files that are not in the pack are never touched.

## Upstream fix still to do

The pack repo's README still describes the old fetch rules. The snapshot does not copy that README. Proposed change to `README.md` in Cometline/cometline-cstack:

```markdown
# cometline-cstack

Workflow pack for Cometline cstack. The app embeds a snapshot of this repo and installs it when nothing newer is installed, so cstack works offline. At startup the app fetches manifest.json once and installs the pack only when its version is newer than the installed one. Settings → Connector → Update fetches again.

manifest.json lists the version and the markdown files. Raise the version for every change. A file the user changed is kept, and the new body is saved next to it as <name>.new. A deleted file comes back on the next install.

After a change here, refresh the app's snapshot with scripts/refresh-cstack-snapshot.sh in Cometline/cometline.
```

Do not put these files in the skill registry.
