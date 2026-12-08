#!/usr/bin/env bash
# Smoke-launch a packaged Linux build under a virtual X display.
# Verifies node-pty was rebuilt into app.asar.unpacked and can spawn a shell
# under the bundled Electron, the app starts, and the bundled CometMind sidecar
# answers its health check.
#
# Usage: scripts/linux-smoke.sh [path/to/linux-unpacked]
set -euo pipefail

APP_DIR="${1:-cometline/dist/linux-unpacked}"
BIN="$APP_DIR/cometline"
PTY="$APP_DIR/resources/app.asar.unpacked/node_modules/node-pty/build/Release/pty.node"
HEALTH_URL="http://127.0.0.1:7700/api/v1/health"
TIMEOUT_SECONDS="${SMOKE_TIMEOUT_SECONDS:-90}"

test -x "$BIN" || { echo "Missing executable: $BIN" >&2; exit 1; }
test -s "$PTY" || { echo "node-pty native module missing: $PTY" >&2; exit 1; }
file "$PTY" | grep -q 'ELF 64-bit' || { echo "pty.node is not a Linux ELF binary" >&2; exit 1; }
test -x "$APP_DIR/resources/cometmind" || { echo "Missing bundled cometmind" >&2; exit 1; }

# Load node-pty from the packaged app with Electron's own Node (same ABI as the
# app) and read output from a real pty.
PTY_OUT="$(ELECTRON_RUN_AS_NODE=1 "$BIN" -e '
const pty = require(require("path").resolve(process.argv[1], "resources/app.asar/node_modules/node-pty"));
const term = pty.spawn("/bin/sh", ["-c", "echo pty-ok:$(tty)"], { cols: 80, rows: 24 });
let out = "";
term.onData((data) => (out += data));
term.onExit(() => { process.stdout.write(out); process.exit(out.includes("pty-ok:/dev/pts/") ? 0 : 1); });
setTimeout(() => { process.stdout.write(out); process.exit(2); }, 10000);
' "$APP_DIR")" || { echo "node-pty spawn failed: $PTY_OUT" >&2; exit 1; }
echo "node-pty OK: $(printf '%s' "$PTY_OUT" | tr -d '\r')"

SMOKE_HOME="$(mktemp -d)"
LOG="$SMOKE_HOME/smoke.log"
cleanup() {
  if [ -n "${APP_PID:-}" ]; then
    # The app runs in its own process group (setsid) so xvfb-run, Electron,
    # and the CometMind sidecar all go down together.
    kill -TERM -- "-$APP_PID" 2>/dev/null || true
    for _ in $(seq 1 15); do
      kill -0 -- "-$APP_PID" 2>/dev/null || break
      sleep 1
    done
    kill -KILL -- "-$APP_PID" 2>/dev/null || true
  fi
  rm -rf "$SMOKE_HOME"
}
trap cleanup EXIT

# --no-sandbox: CI runners (Ubuntu 24.04+) restrict unprivileged user
# namespaces and the unpacked dir has no SUID chrome-sandbox.
HOME="$SMOKE_HOME" setsid xvfb-run -a "$BIN" --no-sandbox >"$LOG" 2>&1 &
APP_PID=$!

for _ in $(seq 1 "$TIMEOUT_SECONDS"); do
  if curl -fsS "$HEALTH_URL" >/dev/null 2>&1; then
    test -f "$SMOKE_HOME/.cometmind/cometmind.db" || { echo "CometMind DB was not created" >&2; exit 1; }
    echo "Linux smoke OK: app launched and CometMind is healthy"
    exit 0
  fi
  if ! kill -0 "$APP_PID" 2>/dev/null; then
    echo "App exited before CometMind became healthy" >&2
    cat "$LOG" >&2
    exit 1
  fi
  sleep 1
done

echo "Timed out waiting for CometMind health" >&2
cat "$LOG" >&2
exit 1
