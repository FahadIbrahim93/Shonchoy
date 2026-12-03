# Development and verification

## Prerequisites and local setup

- Use Node.js 24 and npm to match GitHub Actions. Keep `package-lock.json` synchronized with `package.json`.
- Use a disposable Firebase environment for authentication and Firestore tests. The frontend and Express proxy read the web-project configuration in `firebase-applet-config.json`. Confirm the effective project before signing in or writing data. Do not use hosted merchant data to work around missing local setup.
- `PORT` defaults to 3000. `GEMINI_API_KEY` is a server-side secret for the optional advisor, not a requirement for bookkeeping. If needed, copy `.env.example` to `.env.local` and use an authorized test key. Never put it in client code or commit it.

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

Basic sign-in requests identity access. In **Google Workspace → Connect**, request the enabled Workspace permissions separately with the same test account. The connection is held in memory. Before hosted testing, confirm the Firebase project's Google sign-in provider, authorized domain and matching OAuth client. In Google Cloud, enable only the APIs needed for the features being checked, and configure OAuth consent and test users where required. Use the redirect URI provided by Firebase for that environment. See [Firebase Google sign-in](https://firebase.google.com/docs/auth/web/google-signin) and [Workspace OAuth consent](https://developers.google.com/workspace/guides/configure-oauth-consent).

In an isolated environment, export a synthetic ledger and try **Restore full ledger** as the original owner into an empty ledger. It covers stock, customers, invoices and receipts, preserves IDs and invoice/payment dates, and accepts JSON up to 4 MB. Use the configured test Firestore database and verify the server identity has access. Record reconciliation and repeat-restore behavior. This runbook is not hosted verification.

The [Engineering checks workflow](../.github/workflows/engineering.yml) runs `npm run verify` and the Firestore integration suite against a local emulator. See the [evidence snapshot](PILOT_READINESS.md#evidence-snapshot) for what has passed and what remains.
