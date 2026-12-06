#!/usr/bin/env bash
# Real ID-token test (design §11, B-1): a fresh pinned Firestore emulator on
# 127.0.0.1:8713 plus the Auth emulator from pinned firebase-tools@15.38.1 on
# 127.0.0.1:9099, project demo-shonchoy, loopback only. No hosted Auth.
set -euo pipefail
jar="${1:?pass the checksum-verified Firestore emulator jar}"
out="${2:?pass the log directory}"
: "${FIRESTORE_EMULATOR_HOST:?loopback emulator host required}"
: "${FIREBASE_AUTH_EMULATOR_HOST:?loopback Auth emulator host required}"
if [[ "$FIRESTORE_EMULATOR_HOST" != "127.0.0.1:8713" || "$FIREBASE_AUTH_EMULATOR_HOST" != "127.0.0.1:9099" ]]; then
  echo "Refusing to run against a non-CI emulator endpoint." >&2
  exit 1
fi
mkdir -p "$out"
config_dir="$(mktemp -d)"
cat > "$config_dir/firebase.json" <<'JSON'
{ "emulators": { "auth": { "host": "127.0.0.1", "port": 9099 }, "ui": { "enabled": false }, "singleProjectMode": true } }
JSON

java -jar "$jar" --host 127.0.0.1 --port 8713 --rules firestore.rules \
  --project_id demo-shonchoy > "$out/auth-token-firestore.log" 2>&1 &
emulator_pid=$!
trap 'kill "$emulator_pid" 2>/dev/null || true; wait "$emulator_pid" 2>/dev/null || true; rm -rf "$config_dir"' EXIT
curl --silent --show-error --fail --retry 20 --retry-delay 1 --retry-connrefused \
  "http://$FIRESTORE_EMULATOR_HOST/" >/dev/null

repo="$(pwd)"
npx --yes firebase-tools@15.38.1 emulators:exec --only auth --project demo-shonchoy \
  --config "$config_dir/firebase.json" \
  "cd '$repo' && node --test tests/auth-token.integration.mjs" 2>&1 | tee "$out/auth-token-tests.log"
exit "${PIPESTATUS[0]}"
