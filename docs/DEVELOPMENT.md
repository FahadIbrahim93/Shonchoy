# Development and verification

## Prerequisites

Use Node.js 24 and npm (matching CI), Java 21 or newer for Firestore, and two terminals. Install with `npm ci`. Do not use live records. Do not commit credentials, OAuth tokens, `.env.local`, company exports, or `data/*.json`.

## Run the app against disposable Firebase

From the repo, in one terminal:

```bash
npx firebase-tools@15.38.1 emulators:start --project demo-shonchoy --only auth,firestore
```

In another:

```bash
npm run dev
```

Open `http://127.0.0.1:3000`; emulator UI is `http://127.0.0.1:4000`. Check the startup message says **emulator project `demo-shonchoy`**. Auth defaults to `127.0.0.1:9099` and Firestore to `127.0.0.1:8080`. If you intentionally change ports, set `FIREBASE_AUTH_EMULATOR_HOST` and `FIRESTORE_EMULATOR_HOST` as `host:port` before starting the dev server. Use only loopback for tests.

Use the Auth emulator's synthetic sign-in, not a real Google account. Real Workspace consent is not part of this setup. Do not set `SHONCHOY_ALLOW_HOSTED_FIREBASE` for verification. `NODE_ENV=production` uses the configuration checked into `firebase-applet-config.json`, including its named hosted database; never mistake a production build for an isolated staging build. Keep `GEMINI_API_KEY` unset for core tests.

## Reproduce engineering checks

```bash
npm ci
npm run verify
```

This runs strict TypeScript, `eslint .` over the app, server, scripts and `firestore.rules`, the unit suite with enforced coverage floors (52 lines / 79 branches / 58 functions), the Vite build, a 550 kB per-JS-chunk bundle budget, the generated Vercel API bundle plus a drift check on `api/index.js`, and a local **Express** smoke. The smoke checks home, a fresh app-route request and an unauthenticated restore rejection. It does not sign in or connect to a live ledger. `npm run preview` is only Vite static output; it cannot verify server endpoints.

The scripts are named by target, which is easy to misread: `npm run lint` is the `tsc --noEmit` check and `npm run lint:ts` runs ESLint. CI additionally scans the full git history with pinned gitleaks and runs the Firestore and Auth emulator suites; those are not part of `npm run verify`.

The unit runner executes every `tests/*.test.mjs` file concurrently and some files spawn a real Vite build or a production `server.ts` child. On a loaded Windows machine the production-guard spawn can exceed its 20 s timeout. If that happens, rerun the file alone (`node --test tests/production-firebase.test.mjs`) to tell a load stall from a real startup failure, record both outcomes, and treat ubuntu CI as authoritative.

To run the Firestore suites the same way as [CI](../.github/workflows/engineering.yml), free port 8713 first. The script runs each test file once against a fresh emulator using the checked-in rules. It preserves the concurrent clients within a file and the logs for failures.

```bash
jar="${TMPDIR:-/tmp}/firestore-emulator-v1.19.8.jar"
logs="$(mktemp -d)"
curl --fail --retry 3 -o "$jar" https://storage.googleapis.com/firebase-preview-drop/emulator/cloud-firestore-emulator-v1.19.8.jar
echo "9d43599ed6151199e8d604dc87fac51218e49e5f3a48519b1ae560bbe5e3382d  $jar" | sha256sum --check &&
  env -u FIREBASE_AUTH_EMULATOR_HOST FIRESTORE_EMULATOR_HOST=127.0.0.1:8713 \
    bash scripts/test-firestore-ci.sh "$jar" "$logs"
```

`npm run test:emulator` is the integration manifest with a caller-managed emulator, not the isolated CI launcher. Do not treat a shared-emulator rerun as a replacement for failed CI. Record the exact revision and distinguish local, CI, and hosted evidence.

## Check ledger invariants offline

`scripts/check-invariants.ts --file <backup.json>` checks an owner's backup export (Business & Account → Export Backup, v1 or v2) without an emulator, a Firebase project or credentials. It exits 0 when clean, 1 with findings, and 2 when the file is missing, unreadable or not a Shonchoy backup. A backup export carries no stock movements or invoice counter, so those two checks are listed under `notChecked` rather than reported as passed. Without `--file`, the script keeps its emulator mode and still refuses to run without a loopback `FIRESTORE_EMULATOR_HOST`.

```bash
npm run check:invariants -- --file path/to/shonchoy-backup.json
```

Use synthetic backups only.

## Run the browser suite

```bash
npm run test:e2e
```

`scripts/e2e-stack.mjs` starts the whole loopback stack for Playwright: the app on 3100, Firestore on 8080, the Auth emulator on 9099 and a readiness gate on 3199, using the same pinned emulator jar and the browsers installed under `node_modules`. If 8080 or 9099 is already held, stop the stray emulator first; the stack fails instead of reusing it.

The specs in `e2e/` use synthetic fixtures only. Sign-in goes through the Auth emulator's synthetic accounts, Google API calls are intercepted with `page.route()` mocks, and there is no hosted Google or Firestore traffic. A mocked Google response proves the UI path, not the live integration; record it as such.

## Code map

| Area | Entry point |
| --- | --- |
| App shell, locale, and primary screens | `App.tsx`, `components/`, `i18n.ts` |
| Walk-in cash checkout | `components/QuickSaleDialog.tsx`, `services/firestoreStore.ts` |
| Day-end report and receipt classification | `components/DayEndReport.tsx`, `services/dayEndReport.ts`, `services/paymentCollections.ts` |
| Ledger persistence and access boundaries | `services/firestoreStore.ts`, `firestore.rules`, `firestore.indexes.json` |
| Firebase target, sign-in, and Workspace | `services/firebaseTarget.ts`, `services/firebase.ts`, `services/googleWorkspaceAuth.ts` |
| Express and backup recovery | `server.ts`, `server/`; [security notes](../security_spec.md) |

Before hosted tests, use the [release runbook](HOSTED_RELEASE.md). See [pilot readiness](PILOT_READINESS.md) for actual results.
