#!/usr/bin/env bash
# Start pinned Auth + Firestore emulators for the Auth-token ledger test.
set -euo pipefail
jar="${1:?pass the checksum-verified Firestore emulator jar}"
out="${2:?pass the emulator log directory}"
: "${FIRESTORE_EMULATOR_HOST:?loopback Firestore host required}"
: "${FIREBASE_AUTH_EMULATOR_HOST:?loopback Auth host required}"
if [[ "$FIRESTORE_EMULATOR_HOST" != "127.0.0.1:8713" ]]; then
  echo "Refusing to run against a non-CI Firestore endpoint." >&2
  exit 1
fi
if [[ "$FIREBASE_AUTH_EMULATOR_HOST" != "127.0.0.1:9099" ]]; then
  echo "Refusing to run against a non-CI Auth endpoint." >&2
  exit 1
fi
mkdir -p "$out"

firestore_pid=""
auth_pid=""
stop_all() {
  if [[ -n "$firestore_pid" ]]; then
    kill "$firestore_pid" 2>/dev/null || true
    wait "$firestore_pid" 2>/dev/null || true
    firestore_pid=""
  fi
  if [[ -n "$auth_pid" ]]; then
    kill "$auth_pid" 2>/dev/null || true
    wait "$auth_pid" 2>/dev/null || true
    auth_pid=""
  fi
}
trap stop_all EXIT

echo "Starting pinned Firestore emulator for auth-token"
java -jar "$jar" --host 127.0.0.1 --port 8713 --rules firestore.rules \
  --project_id demo-shonchoy > "$out/auth-token-firestore.log" 2>&1 &
firestore_pid=$!

echo "Starting pinned firebase-tools Auth emulator"
# Auth only; Firestore comes from the pinned jar above. UI stays off so CI
# does not need port 4000.
npx --yes firebase-tools@15.38.1 emulators:start --only auth \
  --project demo-shonchoy > "$out/auth-token-auth.log" 2>&1 &
auth_pid=$!

if ! curl --silent --show-error --fail --retry 30 --retry-delay 1 --retry-connrefused \
  "http://$FIRESTORE_EMULATOR_HOST/" >/dev/null || ! kill -0 "$firestore_pid" 2>/dev/null; then
  echo "Firestore emulator did not start for auth-token" >&2
  tail -n 40 "$out/auth-token-firestore.log" >&2
  exit 1
fi

auth_ready=0
for _ in $(seq 1 60); do
  if ! kill -0 "$auth_pid" 2>/dev/null; then
    break
  fi
  # Auth emulator answers the identity toolkit path once it is up.
  if curl --silent --show-error --retry-connrefused \
    "http://$FIREBASE_AUTH_EMULATOR_HOST/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo" \
    -H 'content-type: application/json' \
    -d '{"email":"warmup@shonchoy.test","password":"warmup-pass","returnSecureToken":true}' \
    >/dev/null 2>&1; then
    auth_ready=1
    break
  fi
  sleep 1
done
if [[ "$auth_ready" -ne 1 ]]; then
  echo "Auth emulator did not start for auth-token" >&2
  tail -n 80 "$out/auth-token-auth.log" >&2
  exit 1
fi

node --test tests/auth-token.integration.mjs 2>&1 | tee "$out/auth-token-tests.log"
