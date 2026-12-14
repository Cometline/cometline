# Cstack

Workflow files for cstack mode. The router reads a file only when a task matches its name.

## Bundled snapshot

`snapshot/` is a full copy of [Cometline/cometline-cstack](https://github.com/Cometline/cometline-cstack): its `manifest.json`, playbooks, principles, and functional skills. `snapshot/source.json` records the commit and date it was copied from. The pack has no agent kickoffs yet, so the snapshot has none. The whole folder is embedded into the binary, so cstack works with no network.

Do not edit `snapshot/` by hand. Change the pack repo, then refresh:

```bash
scripts/refresh-cstack-snapshot.sh        # main
scripts/refresh-cstack-snapshot.sh <ref>  # a tag, branch, or commit
cd cometmind && go test ./internal/cstack/
```

The script replaces `snapshot/` with the pack tree at that ref and rewrites `source.json`. The tests fail if a manifest path is missing from the snapshot, or a snapshot file is missing from the manifest.

## Install rules

- `Root()` installs the snapshot into `~/.cometmind/cstack/` when no pack is recorded, or when the snapshot version is newer than the installed one.
- At startup `EnsurePack()` fetches the remote manifest once. Offline or on any error it keeps the installed files and records the error. It does not retry. Settings → Update retries on demand.
- A remote install downloads every file before it writes any, and each file is replaced in one rename.
- `.pack-state.json` records the version, the source (`bundled` or `remote`), the hash of each file the app wrote, and the last fetch result. A file is replaced only when it is missing or still matches the hash the app wrote. A file the user changed is kept and listed in `kept_edits`.
- On the first install the hashes of the playbooks the app shipped before the snapshot (`previousSeed` in `pack.go`) count as untouched, so those old copies are upgraded.

Do not put these files in the skill registry.
