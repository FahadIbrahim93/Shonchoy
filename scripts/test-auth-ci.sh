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
stop_process() {
  local pid="$1"
  if [[ -z "$pid" ]]; then
    return
  fi
  if [[ "${OS:-}" == "Windows_NT" ]]; then
    # $! is an MSYS pid; taskkill needs the Windows pid (which owns the child tree).
    local winpid=""
    winpid="$(cat "/proc/$pid/winpid" 2>/dev/null || true)"
    taskkill //PID "${winpid:-$pid}" //T //F >/dev/null 2>&1 || true
  else
    kill "$pid" 2>/dev/null || true
  fi
  for _ in $(seq 1 50); do
    kill -0 "$pid" 2>/dev/null || break
    sleep 0.1
  done
  if kill -0 "$pid" 2>/dev/null; then
    kill -9 "$pid" 2>/dev/null || true
  fi
  if ! kill -0 "$pid" 2>/dev/null; then
    wait "$pid" 2>/dev/null || true
  fi
}

stop_all() {
  stop_process "$firestore_pid"
  firestore_pid=""
  stop_process "$auth_pid"
  auth_pid=""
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
node --test tests/account-restore-http.integration.mjs 2>&1 | tee "$out/account-restore-http-tests.log"
