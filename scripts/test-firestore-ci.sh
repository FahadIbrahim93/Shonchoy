#!/usr/bin/env bash
# Run every manifest entry on a fresh emulator process. Keep concurrent
# clients within each test; do not rerun, skip, or downgrade failures.
set -euo pipefail
jar="${1:?pass the checksum-verified Firestore emulator jar}"
out="${2:?pass the emulator log directory}"
: "${FIRESTORE_EMULATOR_HOST:?loopback emulator host required}"
if [[ "$FIRESTORE_EMULATOR_HOST" != "127.0.0.1:8713" ]]; then
  echo "Refusing to run against a non-CI Firestore endpoint." >&2
  exit 1
fi
mkdir -p "$out"
files="$(node --input-type=module -e '
  import fs from "node:fs";
  const tokens = JSON.parse(fs.readFileSync("package.json", "utf8"))
    .scripts["test:emulator"].trim().split(/\s+/);
  if (tokens[0] !== "node") {
    throw new Error("CI must run every explicit integration file in test:emulator.");
  }
  let i = 1;
  if (tokens[i] !== "--test") {
    throw new Error("CI must run every explicit integration file in test:emulator.");
  }
  const files = tokens.slice(i + 1);
  if (!files.length ||
      new Set(files).size !== files.length ||
      files.some(file => !/^tests\/[a-z0-9-]+\.integration\.mjs$/.test(file))) {
    throw new Error("CI must run every explicit integration file in test:emulator.");
  }
  console.log(files.join("\n"));
')"

# The suite is part of required CI. An earlier parallel one-process run could
# produce malformed Listen frames; do not share one server across test files.
emulator_pid=""
stop_emulator() {
  if [[ -z "$emulator_pid" ]]; then
    return
  fi
  if [[ "${OS:-}" == "Windows_NT" ]]; then
    # $! is an MSYS pid; taskkill needs the Windows pid (which owns the JVM child).
    local winpid=""
    winpid="$(cat "/proc/$emulator_pid/winpid" 2>/dev/null || true)"
    taskkill //PID "${winpid:-$emulator_pid}" //T //F >/dev/null 2>&1 || true
  else
    kill "$emulator_pid" 2>/dev/null || true
  fi
  for _ in $(seq 1 50); do
    kill -0 "$emulator_pid" 2>/dev/null || break
    sleep 0.1
  done
  if kill -0 "$emulator_pid" 2>/dev/null; then
    kill -9 "$emulator_pid" 2>/dev/null || true
  fi
  if ! kill -0 "$emulator_pid" 2>/dev/null; then
    wait "$emulator_pid" 2>/dev/null || true
  fi
  emulator_pid=""
  # A stale emulator would silently serve the next file, so require the port gone.
  for _ in $(seq 1 30); do
    if ! curl --silent --output /dev/null --max-time 1 "http://$FIRESTORE_EMULATOR_HOST/"; then
      return
    fi
    sleep 0.2
  done
  echo "Emulator still listening on $FIRESTORE_EMULATOR_HOST after stop." >&2
  exit 1
}
trap stop_emulator EXIT

overall=0
while IFS= read -r file; do
  name="$(basename "$file" .integration.mjs)"
  echo "Running $file against a fresh pinned Firestore emulator"
  java -jar "$jar" --host 127.0.0.1 --port 8713 --rules firestore.rules \
    --project_id demo-shonchoy > "$out/$name-emulator.log" 2>&1 &
  emulator_pid=$!
  if ! curl --silent --show-error --fail --retry 20 --retry-delay 1 --retry-connrefused \
    "http://$FIRESTORE_EMULATOR_HOST/" >/dev/null || ! kill -0 "$emulator_pid" 2>/dev/null; then
    echo "Fresh emulator did not start for $file" >&2
    tail -n 40 "$out/$name-emulator.log" >&2
    overall=1
    stop_emulator
    continue
  fi
  if ! node --test "$file" 2>&1 | tee "$out/$name-tests.log"; then
    overall=1
  fi
  stop_emulator
done <<< "$files"
exit "$overall"
