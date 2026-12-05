# Protected staging Firebase

Do not deploy the ordinary build as staging. An unconfigured production build continues to use the checked-in production Firebase profile. Preview builds now refuse missing staging configuration; hosted staging must serve the built web assets through the Express runtime so both browser and Admin guards execute.

1. Confirm isolated empty Firebase project/database IDs, test-only rules, and protected hosting access. Do not accept production data or accounts.
2. Both build and runtime must set `SHONCHOY_FIREBASE_TARGET=staging`, `SHONCHOY_STAGING_PROJECT_ID`, `SHONCHOY_STAGING_DATABASE_ID` (including explicit `(default)` if appropriate), and `SHONCHOY_STAGING_CLIENT_CONFIG` containing only the isolated Firebase web app's `projectId`, `authDomain` (default project's firebaseapp.com domain), `apiKey` and `appId`. Do not set emulator variables or the legacy hosted opt-in.
3. Configure only the server secret `SHONCHOY_STAGING_ADMIN_CREDENTIALS_JSON` with a dedicated least-privilege staging service account, never in a Vite-prefixed variable, web config, committed file, or build artifact. The runtime rejects credentials for another project. No Google credential is used by the build.
4. Run `npm run build`, then start the existing Express entry point with `NODE_ENV=production npm start`. The runtime refuses a missing or mismatched browser build marker or credential. A static-only deployment does not run that guard and is not the staging path.
5. Before OAuth, verify the protected HTTPS origin/redirect in the isolated Firebase/Google configuration, verify Drive and Sheets APIs are enabled, and authorize two dedicated Google test owners. With synthetic data, verify identity-only sign-in, denied-consent behavior, optional `drive.file` authorization, Drive/Sheets ownership isolation in one browser after switching accounts, reconnect/revoke, and same-owner restore reconciliation. Record revision and results without credentials or shop data.

No external Firebase or Google project configuration is performed by this code.

The review branch disables Vercel Git automatic deployments so CI can run without publishing a staging URL.
