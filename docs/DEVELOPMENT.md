# Development and verification

## Prerequisites and local setup

- Use Node.js 22 or newer and npm. Treat `package-lock.json` as the npm reproducibility input; reconcile it with `package.json` in the release-engineering change, not as an incidental local repair.
- Use a disposable Firebase environment for authentication and Firestore tests. The frontend and Express proxy read the web-project configuration in `firebase-applet-config.json`. Confirm the effective project before signing in or writing data. Do not use hosted merchant data to work around missing local setup.
- `PORT` defaults to 3000. `GEMINI_API_KEY` is a server-side secret for the optional advisor, not a requirement for bookkeeping. If needed, copy `.env.example` to `.env.local` and use an authorized test key. Never put it in client code or commit it.

## Commands

These are the intended checks for a reviewable revision, not a claim they currently pass.

```bash
npm ci
npm run lint
npm run lint:rules
npm run build
NODE_ENV=production npm start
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

On the inspected release baseline, clean npm installation and production startup are blocked. The project-wide type check also has existing errors. See the dated [readiness snapshot](PILOT_READINESS.md#evidence-snapshot) before troubleshooting; do not substitute an ad hoc install or the Vite preview for a passing release check.
