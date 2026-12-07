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
# Keep the temporary client write path for suites not yet re-pointed at B-2.
export SHONCHOY_CLIENT_LEDGER="${SHONCHOY_CLIENT_LEDGER:-1}"
mkdir -p "$out"
files="$(node --input-type=module -e '
  import fs from "node:fs";
  const tokens = JSON.parse(fs.readFileSync("package.json", "utf8"))
    .scripts["test:emulator"].trim().split(/\s+/);
  if (tokens[0] !== "node") {
    throw new Error("CI must run every explicit integration file in test:emulator.");
  }
  let i = 1;
  // Optional preload for temporary B-2 client-ledger dual-path.
  if (tokens[i] === "--import" && tokens[i + 1]) i += 2;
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
  if [[ -n "$emulator_pid" ]]; then
    kill "$emulator_pid" 2>/dev/null || true
    wait "$emulator_pid" 2>/dev/null || true
    emulator_pid=""
  fi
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
