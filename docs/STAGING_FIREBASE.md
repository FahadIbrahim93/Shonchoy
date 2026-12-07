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

`vercel.json` rewrites `/api/*` to the Express function entry `api/index.ts` and SPA deep links to `index.html`. It sets `"git.deploymentEnabled": false` so Git pushes never auto-deploy. Built browser assets are expected under `public/**` on Vercel (the platform ignores `express.static`). Environment variables are set on the Vercel project by Fahad (Preview only), never committed. No external Firebase, Vercel or Google project configuration is performed by this code.

After a protected Preview URL exists, unauthenticated packaging smoke (not Gate 5 sign-off):

```sh
STAGING_BASE_URL='https://<protected-preview-host>' npm run smoke:staging
```

Full Gate 5 steps and ownership: [GATE5_CHECKLIST.md](GATE5_CHECKLIST.md).

## Rate-limit TTL (console)

After the first approved staging deploy of the ledger server, set a Firestore TTL policy on the `rateLimits` collection's `expiresAt` field in the isolated staging project console. Until that console step is done, rate-limit bucket documents accumulate; they stay tiny at pilot volume.
