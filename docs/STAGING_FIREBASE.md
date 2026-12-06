# Protected staging Firebase

Staging must use a Firebase project **different from** `gen-lang-client-0316658005`. That ID is the production project, and the staging guard rejects it by design. Fahad creates the staging project himself in the Firebase console. Nothing in this repository creates it or hard-codes its ID: the project ID and web config are supplied only through environment variables (names below). Use placeholders such as `<isolated-firebase-project>` in docs and examples, never a real new ID.

Do not deploy the ordinary build as staging. An unconfigured production build continues to use the checked-in production Firebase profile. Preview builds now refuse missing staging configuration; hosted staging must serve the built web assets through the Express runtime so both browser and Admin guards execute.

1. Confirm isolated empty Firebase project/database IDs, test-only rules, and protected hosting access. Do not accept production data or accounts.
2. Both build and runtime must set `SHONCHOY_FIREBASE_TARGET=staging`, `SHONCHOY_STAGING_PROJECT_ID`, `SHONCHOY_STAGING_DATABASE_ID` (prefer `(default)` for the staging Firestore database unless Fahad says otherwise), and `SHONCHOY_STAGING_CLIENT_CONFIG` containing only the isolated Firebase web app's `projectId`, `authDomain` (default project's firebaseapp.com domain), `apiKey` and `appId`. Do not set emulator variables or the legacy hosted opt-in.
3. Configure only the server secret `SHONCHOY_STAGING_ADMIN_CREDENTIALS_JSON` with a dedicated least-privilege staging service account, never in a Vite-prefixed variable, web config, committed file, or build artifact. The runtime rejects credentials for another project. No Google credential is used by the build.
4. Run `npm run build`, then start the existing Express entry point with `NODE_ENV=production npm start`. The runtime refuses a missing or mismatched browser build marker or credential. A static-only deployment does not run that guard and is not the staging path.
5. Before OAuth, verify the protected HTTPS origin/redirect in the isolated Firebase/Google configuration, verify the Google APIs that the Workspace screens use are enabled for that project, and authorize two dedicated Google test owners. With synthetic data, verify identity-only sign-in, denied-consent behavior, the optional Workspace connection with the scopes `main` actually requests (confirm them in the test, not just the UI), ownership isolation in one browser after switching accounts, reconnect/revoke, and same-owner restore reconciliation. Record revision and results without credentials or shop data.

## Rules and indexes

`firestore.rules` and `firestore.indexes.json` are deployed to the staging project only after Fahad or the PM approves the exact command and target project. Never target `gen-lang-client-0316658005`. This repository change does not deploy them.

## Vercel

`vercel.json` (ledger PR B-1) sets `git.deploymentEnabled: false`, so a branch containing it never auto-deploys; a branch without it follows the Vercel project's own Git settings (on 7 Dec 2026 a read-only check found `shonchoy-staging` with no linked Git repository and no deployments). Its only build step is `node scripts/vercel-build.mjs`, which refuses to run outside a Vercel staging preview (`VERCEL_ENV=preview`, `SHONCHOY_FIREBASE_TARGET=staging`), builds with the staging target and copies `dist/` to `public/`. The function entry is `api/index.ts`; on Vercel the runtime refuses to start without the staging target, so a production environment fails closed until the production guard (B5) lands. A CI test pins these contents and that no workflow calls `vercel` or holds `VERCEL_TOKEN`. Environment variables are set on the Vercel project by Fahad (Preview only), never committed. No external Firebase, Vercel or Google project configuration is performed by this code.

After the staging Firestore database exists, add a TTL policy on the `rateLimits` collection group's `expiresAt` field in the Firebase console (a manual step that needs approval), so old rate-limit buckets expire.
