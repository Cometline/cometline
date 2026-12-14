#!/usr/bin/env bash
# Replace the bundled cstack pack with a copy of Cometline/cometline-cstack.
# Usage: scripts/refresh-cstack-snapshot.sh [ref]   (default: main)
set -euo pipefail

REF="${1:-main}"
REPO="${CSTACK_REPO:-https://github.com/Cometline/cometline-cstack.git}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DEST="$ROOT/cometmind/internal/cstack/snapshot"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

git clone --quiet "$REPO" "$WORK/pack"
git -C "$WORK/pack" checkout --quiet "$REF"
COMMIT="$(git -C "$WORK/pack" rev-parse HEAD)"
DATE="$(git -C "$WORK/pack" log -1 --format=%cI)"

mkdir -p "$WORK/out"
git -C "$WORK/pack" archive "$COMMIT" | tar -x -C "$WORK/out"
printf '{\n  "repo": "Cometline/cometline-cstack",\n  "commit": "%s",\n  "date": "%s"\n}\n' "$COMMIT" "$DATE" >"$WORK/out/source.json"

rm -rf "$DEST"
mv "$WORK/out" "$DEST"

echo "cstack snapshot: $COMMIT ($DATE)"
echo "Run: cd cometmind && go test ./internal/cstack/"
