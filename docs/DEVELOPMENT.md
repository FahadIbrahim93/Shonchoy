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

This runs TypeScript, Firestore rules lint, unit tests, Vite build, and a local **Express** smoke. The smoke checks home, a fresh app-route request and an unauthenticated restore rejection. It does not sign in or connect to a live ledger. `npm run preview` is only Vite static output; it cannot verify server endpoints.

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

## Bundle budget

The signed-out route must stay under 200 kB gzip. `npm run verify` builds the app and then runs `scripts/check-bundle-budget.mjs`, which sums the gzip size of every asset `dist/index.html` loads (entry, modulepreload links, stylesheet) and fails if the total exceeds the budget or if the report references the Firestore SDK. CI runs the same gate.

Keeping it there depends on two rules:

- `services/firebase.ts` imports `firebase/app` and `firebase/auth` only. The Firestore client is `services/firestoreDb.ts`.
- `App.tsx` calls the ledger through `services/store.ts`, which `import()`s `services/firestoreStore.ts` on the first authenticated call. Anything that statically imports `firestoreStore.ts` (or `firebase/firestore`) from the entry path puts ~148 kB gzip back on the first paint.

Measured initial route at N2 step 2: 150.9 kB gzip (entry 103.1 + app/auth 32.7 + icons 7.7 + CSS 7.4). Deferred: Firestore 148.1, store 7.7, recharts 125.5, Workspace 11.7, screens 1.9-12.6.

## Code map

| Area | Entry point |
| --- | --- |
| App shell, locale, and primary screens | `App.tsx`, `components/`, `i18n.ts` |
| Walk-in cash checkout | `components/QuickSaleDialog.tsx`, `services/store.ts`, `services/firestoreStore.ts` |
| Day-end report and receipt classification | `components/DayEndReport.tsx`, `services/dayEndReport.ts`, `services/paymentCollections.ts` |
| Ledger persistence and access boundaries | `services/firestoreStore.ts`, `firestore.rules`, `firestore.indexes.json` |
| Firebase target, sign-in, and Workspace | `services/firebaseTarget.ts`, `services/firebase.ts`, `services/googleWorkspaceAuth.ts` |
| Express and backup recovery | `server.ts`, `server/`; [security notes](../security_spec.md) |

Before hosted tests, use the [release runbook](HOSTED_RELEASE.md). See [pilot readiness](PILOT_READINESS.md) for actual results.
