#!/usr/bin/env bash
#
# Opens the interface in a browser, served by the Rust development bridge.
#
#   scripts/browser.sh          the interface in a browser
#
# This is a shortcut for looking at the interface quickly, and it is not
# the product. The Rust dev bridge serves the same core functions as the
# desktop application, so the layout, the preview and every edit behave the
# same; the Cycles export and the native file dialogs are missing here.
#
# Set PORT to choose the port the interface is served on, and BRIDGE_PORT to
# choose the port of the development bridge.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
PORT="${PORT:-1430}"
BRIDGE_PORT="${BRIDGE_PORT:-1433}"
for argument in "$@"; do
  case "$argument" in
    -h|--help)
      sed -n '2,13p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *)
      echo "unknown option: $argument" >&2
      exit 2
      ;;
  esac
done
say() {
  printf '\033[36m▸\033[0m %s\n' "$1"
}
fail() {
  printf '\033[31m✗\033[0m %s\n' "$1" >&2
  exit 1
}
command -v cargo >/dev/null 2>&1 || fail "cargo is not on the path; install Rust from https://rustup.rs"
command -v pnpm >/dev/null 2>&1 || fail "pnpm is not on the path; install it with 'npm install -g pnpm'"
if [ ! -d "$ROOT/node_modules" ]; then
  say "installing the interface dependencies"
  pnpm install || fail "could not install the interface dependencies"
fi
# The bridge holds the core for the browser ---------------------------------
say "building the development bridge"
cargo build --manifest-path src-tauri/Cargo.toml --quiet --bin devserver
say "starting the development bridge on port $BRIDGE_PORT"
./src-tauri/target/debug/devserver "$BRIDGE_PORT" &
BRIDGE_PID=$!
cleanup() {
  kill "$BRIDGE_PID" 2>/dev/null || true
}
trap cleanup EXIT INT TERM
# The interface -------------------------------------------------------------
say "starting the interface on port $PORT"
BRIDGE_PORT="$BRIDGE_PORT" pnpm dev --port "$PORT" --strictPort &
VITE_PID=$!
for _ in $(seq 1 60); do
  if curl -fsS -o /dev/null "http://localhost:$PORT/" 2>/dev/null; then
    break
  fi
  sleep 0.5
done
say "the interface is on http://localhost:$PORT"
say "this is the browser preview, not the desktop application"
if [ "${NO_OPEN:-0}" != "1" ]; then
  for opener in xdg-open gio open; do
    if command -v "$opener" >/dev/null 2>&1; then
      "$opener" "http://localhost:$PORT" >/dev/null 2>&1 || true
      break
    fi
  done
fi
wait "$VITE_PID"
