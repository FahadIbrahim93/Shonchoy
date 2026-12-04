# Development and verification

## Prerequisites and local setup

- Use Node.js 24 and npm to match GitHub Actions. Keep `package-lock.json` synchronized with `package.json`.
- `PORT` defaults to 3000. `GEMINI_API_KEY` is a server-side secret for the optional advisor, not a requirement for bookkeeping. If needed, copy `.env.example` to `.env.local` and use an authorized test key. Never put it in client code or commit it.
- `data/*.json` is gitignored. The app and tests do not read `data/shonchoy-db.json`. Leave shop exports and other local JSON books out of git.

## Local Firebase emulators

Outside `NODE_ENV=production`, Shonchoy does not use the hosted Firebase project. `npm run dev` talks to the local Auth and Firestore emulators. The default project is `demo-shonchoy`, Firestore is `127.0.0.1:8080`, and Auth is `127.0.0.1:9099`. Set `FIRESTORE_EMULATOR_HOST` and `FIREBASE_AUTH_EMULATOR_HOST` to `host:port` (no URL scheme) before startup to override those hosts. If a host variable is empty, the dev server fills in that default so the Admin SDK cannot fall through to the hosted project. On this path the server removes `GOOGLE_APPLICATION_CREDENTIALS` and `FIREBASE_CONFIG` from its own process environment.

Java 21 or newer is required. `firebase.json` pins the emulator ports and `firestore.rules`. Pass `--project demo-shonchoy` so the CLI does not use the hosted project. In one terminal:

```bash
npx firebase-tools emulators:start --project demo-shonchoy --only auth,firestore
```

In another:

```bash
npm run dev
```

The dev process prints `emulator project demo-shonchoy` before it serves traffic. Sign-in uses the Auth emulator, not the hosted Google provider. With the emulator UI enabled, open `http://127.0.0.1:4000`. Google Workspace consent against the real Google APIs is not part of this default path.

To use the hosted project from a development process, set `SHONCHOY_ALLOW_HOSTED_FIREBASE` to the exact value `1` in the environment or in gitignored `.env.local`, and leave the emulator host variables unset. The server prints a warning that names the project. Combining that opt-in with an emulator host refuses to start. Production (`NODE_ENV=production`) ignores the opt-in and keeps the hosted configuration in `firebase-applet-config.json`, including its named Firestore database.

The Firestore integration test uses a disposable emulator and does not start Auth:

```bash
jar="${TMPDIR:-/tmp}/firestore-emulator.jar"
curl --fail --retry 3 -o "$jar" https://storage.googleapis.com/firebase-preview-drop/emulator/cloud-firestore-emulator-v1.19.8.jar
echo "9d43599ed6151199e8d604dc87fac51218e49e5f3a48519b1ae560bbe5e3382d  $jar" | sha256sum --check
java -jar "$jar" --host 127.0.0.1 --port 8713 --rules firestore.rules --project_id demo-shonchoy
FIRESTORE_EMULATOR_HOST=127.0.0.1:8713 npm run test:emulator
```

Do not point local work at hosted merchant data. A project id that starts with `demo-` stays on the emulator.

## Commands

These are the intended checks for a reviewable revision, not a claim they currently pass.

```bash
npm ci
npm run verify
```

Use `npm run dev` for local development. `npm run preview` serves the Vite output only; it does not verify Express startup or the authenticated server API. For a release candidate, start the actual production server, load the home page and refresh an app route, then test the affected workflow with synthetic data. Record the exact revision and results. Use browser evidence for the customer-facing path and emulator or test-account evidence for data isolation.

## Code map

| Area | Entry point |
| --- | --- |
| Screens and state | `App.tsx`, `components/` |
| Invoices, stock and persistence | `services/firestoreStore.ts`, `types.ts`, `firestore.rules` |
| Google sign-in and Workspace | `services/firebase.ts`, `services/googleWorkspaceAuth.ts`, `services/workspaceApi.ts` |
| Express startup and optional AI endpoint | `server.ts` |
| Security design | [security_spec.md](../security_spec.md) |

## Google Workspace and recovery

Basic Google sign-in requests identity access. The pilot's optional **Google Workspace → Connect Drive and Sheets** action requests only `https://www.googleapis.com/auth/drive.file`. It creates or lists app-created, shop-tagged files. Existing untagged backups and arbitrary spreadsheet IDs are excluded from the pilot picker. Disconnect ends local access and clears session file selections. Owners can revoke the grant in their Google account. Docs, Gmail, Calendar and Tasks are gated.

For a protected staging check, use dedicated test owners, verify the exact authorized domain, redirect URI and OAuth client, enable Drive and Sheets, and inspect the consent screen for per-file access. Test denial, report creation, backup, revocation, reconnect and account switching with synthetic files. [Sheets scopes](https://developers.google.com/workspace/sheets/api/scopes) · [Firebase Google sign-in](https://firebase.google.com/docs/auth/web/google-signin).


In an isolated environment, export a synthetic ledger and try **Restore full ledger** as the original owner into an empty ledger. It covers stock, customers, invoices and receipts, preserves IDs and invoice/payment dates, and accepts JSON up to 4 MB. Use the configured test Firestore database and verify the server identity has access. Record reconciliation and repeat-restore behavior. This runbook is not hosted verification.

The [Engineering checks workflow](../.github/workflows/engineering.yml) runs `npm run verify` and the Firestore integration suite against a local emulator. See the [evidence snapshot](PILOT_READINESS.md#evidence-snapshot) for what has passed and what remains.
