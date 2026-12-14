#!/usr/bin/env bash
# Replace the bundled cstack pack with a copy of Cometline/cometline-cstack.
# Usage: scripts/refresh-cstack-snapshot.sh [ref]   (default: main)
# Needs git and node. Copies manifest.json and the files it lists, writes
# source.json (commit and date) and history.json (the hash of every body each
# listed path has had), then swaps the new folder in.
set -euo pipefail

REF="${1:-main}"
REPO="${CSTACK_REPO:-https://github.com/Cometline/cometline-cstack.git}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DEST="$ROOT/cometmind/internal/cstack/snapshot"
PARENT="$(dirname "$DEST")"

WORK="$(mktemp -d)"
NEW="$(mktemp -d "$PARENT/.snapshot-new.XXXXXX")"
OLD="$PARENT/.snapshot-old.$$"
cleanup() {
  rm -rf "$WORK" "$NEW"
  if [ -d "$OLD" ] && [ ! -d "$DEST" ]; then mv "$OLD" "$DEST"; fi
  rm -rf "$OLD"
}
trap cleanup EXIT

git clone --quiet "$REPO" "$WORK/pack"
git -C "$WORK/pack" checkout --quiet --detach "$REF"

node --input-type=module - "$WORK/pack" "$NEW" <<'JS'
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const [pack, out] = process.argv.slice(2);
const git = (...args) => execFileSync('git', ['-C', pack, ...args], { maxBuffer: 1 << 26 });
const allowed = (p) =>
	/^(playbooks|principles|skills|agents)\/[^\0]+\.md$/i.test(p) && !p.split('/').includes('..');

const manifest = JSON.parse(readFileSync(join(pack, 'manifest.json'), 'utf8'));
if (!manifest.version || !Array.isArray(manifest.files) || manifest.files.length === 0) {
	throw new Error('manifest.json has no version or files');
}
copyFileSync(join(pack, 'manifest.json'), join(out, 'manifest.json'));
for (const { path } of manifest.files) {
	if (!allowed(path)) throw new Error('manifest path not allowed: ' + path);
	mkdirSync(dirname(join(out, path)), { recursive: true });
	copyFileSync(join(pack, path), join(out, path));
}

const blobs = new Map();
for (const commit of git('rev-list', 'HEAD').toString().trim().split('\n')) {
	for (const line of git('ls-tree', '-r', commit).toString().trim().split('\n')) {
		const [meta, path] = line.split('\t');
		const [, type, blob] = meta.split(' ');
		if (type === 'blob' && allowed(path)) blobs.set(path + '\0' + blob, [path, blob]);
	}
}
const history = {};
for (const [path, blob] of blobs.values()) {
	const sum = createHash('sha256').update(git('cat-file', 'blob', blob)).digest('hex');
	(history[path] ??= new Set()).add(sum);
}
const sorted = Object.fromEntries(
	Object.keys(history)
		.sort()
		.map((path) => [path, [...history[path]].sort()])
);
writeFileSync(join(out, 'history.json'), JSON.stringify(sorted, null, 2) + '\n');

const commit = git('rev-parse', 'HEAD').toString().trim();
const date = git('log', '-1', '--format=%cI').toString().trim();
const source = { repo: 'Cometline/cometline-cstack', commit, date };
writeFileSync(join(out, 'source.json'), JSON.stringify(source, null, 2) + '\n');
console.log('cstack snapshot: ' + commit + ' (' + date + '), version ' + manifest.version);
JS

chmod 755 "$NEW"
if [ -d "$DEST" ]; then mv "$DEST" "$OLD"; fi
mv "$NEW" "$DEST"
rm -rf "$OLD"
echo "Run: cd cometmind && go test ./internal/cstack/"
