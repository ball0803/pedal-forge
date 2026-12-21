#!/usr/bin/env bash
#
# Checks that Pedal Forge is whole.
#
#   scripts/check.sh          run every check
#   scripts/check.sh --fast   skip the slow Rust tests
#
# The Rust core owns the model, the action reducer, the preview renderer and
# the Cycles bake; the interface has to agree with its contract. Every check
# has to pass before the application is worth looking at.
set -uo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
FAST=0
for argument in "$@"; do
  case "$argument" in
    --fast) FAST=1 ;;
    -h|--help)
      sed -n '2,9p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *)
      echo "unknown option: $argument" >&2
      exit 2
      ;;
  esac
done
if [ -t 1 ]; then
  GREEN=$'\033[32m'
  RED=$'\033[31m'
  YELLOW=$'\033[33m'
  BOLD=$'\033[1m'
  OFF=$'\033[0m'
else
  GREEN=""; RED=""; YELLOW=""; BOLD=""; OFF=""
fi
PASSED=0
FAILED=0
SKIPPED=0
run() {
  local name="$1"
  shift
  printf '%s▸%s %s ... ' "$BOLD" "$OFF" "$name"
  local output
  output="$("$@" 2>&1)"
  local code=$?
  if [ $code -eq 0 ]; then
    printf '%sok%s\n' "$GREEN" "$OFF"
    PASSED=$((PASSED + 1))
  else
    printf '%sfailed%s\n' "$RED" "$OFF"
    printf '%s\n' "$output" | tail -n 25 | sed 's/^/    /'
    FAILED=$((FAILED + 1))
  fi
}
skip() {
  printf '%s▸%s %s ... %sskipped%s\n' "$BOLD" "$OFF" "$1" "$YELLOW" "$OFF"
  SKIPPED=$((SKIPPED + 1))
}
commands_available() {
  for command in "$@"; do
    if ! command -v "$command" >/dev/null 2>&1; then
      echo "$command is not on the path"
      return 1
    fi
  done
}
# Prerequisites -------------------------------------------------------------
if ! command -v cargo >/dev/null 2>&1; then
  echo "cargo is not on the path; install Rust from https://rustup.rs" >&2
  exit 1
fi
if ! command -v pnpm >/dev/null 2>&1; then
  echo "pnpm is not on the path; install it with 'npm install -g pnpm'" >&2
  exit 1
fi
if [ ! -d "$ROOT/node_modules" ]; then
  echo "installing the interface dependencies"
  pnpm install || exit 1
fi
# The core ------------------------------------------------------------------
run "the Rust core builds" \
  cargo build --manifest-path src-tauri/Cargo.toml --quiet
if [ "$FAST" -eq 0 ]; then
  run "the Rust tests pass" \
    cargo test --manifest-path src-tauri/Cargo.toml --quiet
else
  skip "the Rust tests pass"
fi
# The interface -------------------------------------------------------------
run "the interface has no type errors" \
  pnpm typecheck
run "the interface tests pass" \
  pnpm test
run "the interface builds" \
  pnpm build
# The result ----------------------------------------------------------------
echo
if [ "$FAILED" -eq 0 ]; then
  printf '%s%s everything is in order%s' "$BOLD" "$GREEN" "$OFF"
  printf ' (%s passed' "$PASSED"
  if [ "$SKIPPED" -gt 0 ]; then
    printf ', %s skipped' "$SKIPPED"
  fi
  printf ')\n'
  echo
  echo "To try Pedal Forge, run: pnpm run"
  exit 0
fi
printf '%s%s %s of the checks failed%s\n' "$BOLD" "$RED" "$FAILED" "$OFF"
exit 1
