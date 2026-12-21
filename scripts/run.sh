#!/usr/bin/env bash
#
# Launches the Pedal Forge desktop application.
#
#   scripts/run.sh              launch the desktop application
#
# This is the product. The browser preview is a separate script, and it is
# only a shortcut for looking at the interface.
#
# Set GPU=1 to ask for hardware rendering. By default the application falls
# back to software rendering when the machine cannot make a rendering buffer,
# which happens on virtual machines and on some Wayland sessions.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
for argument in "$@"; do
  case "$argument" in
    -h|--help)
      sed -n '2,12p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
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
say "checking that the core builds"
cargo build --manifest-path src-tauri/Cargo.toml --quiet || fail "the Rust core does not build"
LOG="$(mktemp)"
APP_PID=""
launch() {
  # The application runs in its own session, so the whole group goes
  # together when it has to be started again or stopped.
  # shellcheck disable=SC2086
  setsid env $1 pnpm tauri:dev >"$LOG" 2>&1 &
  APP_PID=$!
}
stop_app() {
  if [ -n "${APP_PID:-}" ]; then
    kill -- "-$APP_PID" 2>/dev/null || true
    kill "$APP_PID" 2>/dev/null || true
    APP_PID=""
  fi
}
cleanup() {
  stop_app
  rm -f "$LOG"
}
trap cleanup EXIT INT TERM
if [ "${GPU:-0}" = "1" ]; then
  say "launching with hardware rendering"
else
  say "launching the desktop application"
fi
launch ""
render_broken() {
  grep -qE "Failed to create GBM buffer|Protocol error" "$LOG" 2>/dev/null
}
start_in_software() {
  say "the session cannot render on the GPU, starting again in software"
  stop_app
  : >"$LOG"
  launch "GDK_BACKEND=x11 WEBKIT_DISABLE_DMABUF_RENDERER=1 LIBGL_ALWAYS_SOFTWARE=1"
}
software=0
sleep 8
if [ "$software" -eq 0 ] && render_broken; then
  software=1
  start_in_software
fi
while kill -0 "$APP_PID" 2>/dev/null; do
  if [ "$software" -eq 0 ] && render_broken; then
    software=1
    start_in_software
    continue
  fi
  sleep 2
done
say "the application stopped"
tail -n 30 "$LOG" || true
