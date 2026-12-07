# Protected staging Firebase

Staging must use a Firebase project **different from** `gen-lang-client-0316658005`. That ID is the production project, and the staging guard rejects it by design. Fahad creates the staging project himself in the Firebase console. Nothing in this repository creates it or hard-codes its ID: the project ID and web config are supplied only through environment variables (names below). Use placeholders such as `<isolated-firebase-project>` in docs and examples, never a real new ID.

Do not deploy the ordinary build as staging. An unconfigured production build continues to use the checked-in production Firebase profile and, after B5, requires `SHONCHOY_PROD_ADMIN_CREDENTIALS_JSON` (see [PRODUCTION_FIREBASE.md](PRODUCTION_FIREBASE.md)). Preview builds now refuse missing staging configuration; hosted staging must serve the built web assets through the Express runtime so both browser and Admin guards execute.

1. Confirm isolated empty Firebase project/database IDs, test-only rules, and protected hosting access. Do not accept production data or accounts.
2. Both build and runtime must set `SHONCHOY_FIREBASE_TARGET=staging`, `SHONCHOY_STAGING_PROJECT_ID`, `SHONCHOY_STAGING_DATABASE_ID` (prefer `(default)` for the staging Firestore database unless Fahad says otherwise), and `SHONCHOY_STAGING_CLIENT_CONFIG` containing only the isolated Firebase web app's `projectId`, `authDomain` (default project's firebaseapp.com domain), `apiKey` and `appId`. Do not set emulator variables or the legacy hosted opt-in.
3. Configure only the server secret `SHONCHOY_STAGING_ADMIN_CREDENTIALS_JSON` with a dedicated least-privilege staging service account, never in a Vite-prefixed variable, web config, committed file, or build artifact. The runtime rejects credentials for another project. No Google credential is used by the build.
4. Run `npm run build`, then start the existing Express entry point with `NODE_ENV=production npm start`. The runtime refuses a missing or mismatched browser build marker or credential. A static-only deployment does not run that guard and is not the staging path.
5. Before OAuth, verify the protected HTTPS origin/redirect in the isolated Firebase/Google configuration, verify the Google APIs that the Workspace screens use are enabled for that project, and authorize two dedicated Google test owners. With synthetic data, verify identity-only sign-in, denied-consent behavior, the optional Workspace connection with the scopes `main` actually requests (confirm them in the test, not just the UI), ownership isolation in one browser after switching accounts, reconnect/revoke, and same-owner restore reconciliation. Record revision and results without credentials or shop data.

## Rules and indexes

`firestore.rules` and `firestore.indexes.json` are deployed to the staging project only after Fahad or the PM approves the exact command and target project. Never target `gen-lang-client-0316658005`. This repository change does not deploy them.

## Vercel

`vercel.json` rewrites `/api/*` to the Express function entry. Source is `api/entry.ts`; `npm run build` bundles it to committed `api/index.js` (server modules inlined, npm packages external) so Vercel does not leave a bare `../server/app.ts` import. The bundled file is checked in because Vercel matches `functions` patterns against the repo before build — a gitignored `api/index.js` fails with `unused_function`. SPA deep links go to `index.html`. `"git.deploymentEnabled": false` so Git pushes never auto-deploy. Built browser assets are expected under `public/**` on Vercel (the platform ignores `express.static`). `includeFiles` ships the Vite Firebase target markers under `dist/`. Environment variables are set on the Vercel project by Fahad/Antigravity (Preview), never committed. Prefer Node **24.x** (`package.json` `engines`). No external Firebase, Vercel or Google project configuration is performed by this code.

### Preview env checklist (operators; agents cannot set these)

| Name | Where | Notes |
| --- | --- | --- |
| `SHONCHOY_FIREBASE_TARGET` | Preview **build + runtime** | Must be `staging` |
| `SHONCHOY_STAGING_PROJECT_ID` | Preview build + runtime | Isolated project ≠ production |
| `SHONCHOY_STAGING_DATABASE_ID` | Preview build + runtime | Usually `(default)` |
| `SHONCHOY_STAGING_CLIENT_CONFIG` | Preview build + runtime | Public web config JSON only |
| `SHONCHOY_STAGING_ADMIN_CREDENTIALS_JSON` | Preview **runtime only** (Sensitive) | Staging service-account JSON; PEM `\n` escapes are normalized |
| Emulator / `SHONCHOY_ALLOW_HOSTED_FIREBASE` | **Unset** on Preview | Staging guard rejects them |

After a protected Preview URL exists, unauthenticated packaging smoke (not Gate 5 sign-off):

```sh
STAGING_BASE_URL='https://<protected-preview-host>' npm run smoke:staging
# Optional (never commit values): STAGING_VERCEL_SHARE=… or bypass header pair
```

Full Gate 5 steps and ownership: [GATE5_CHECKLIST.md](GATE5_CHECKLIST.md). Fahad copy-paste: [GATE5_FAHAD_CHECKLIST.md](GATE5_FAHAD_CHECKLIST.md).

## Rate-limit TTL (console)

After the first approved staging deploy of the ledger server, set a Firestore TTL policy on the `rateLimits` collection's `expiresAt` field in the isolated staging project console. Until that console step is done, rate-limit bucket documents accumulate; they stay tiny at pilot volume.
