# Production Firebase Admin (fail-closed)

Production Express must not rely on Application Default Credentials on Vercel. Roadmap package **B5** requires a dedicated server-only secret.

1. Production browser builds emit `dist/shonchoy-production-target.json` with the checked-in project ID `gen-lang-client-0316658005` and its named Firestore database from `firebase-applet-config.json`.
2. Set **only** on the production Vercel project (Production env): `SHONCHOY_PROD_ADMIN_CREDENTIALS_JSON` — a service-account JSON whose `project_id` is `gen-lang-client-0316658005`. Never put this in a `VITE_*` variable, web config, git, or chat.
3. The runtime refuses to start when the build marker is missing/mismatched, when the credential JSON is missing/invalid, when the credential belongs to another project, or when staging Admin credentials are present.
4. Staging continues to use `SHONCHOY_STAGING_*` and `SHONCHOY_STAGING_ADMIN_CREDENTIALS_JSON` only ([STAGING_FIREBASE.md](STAGING_FIREBASE.md)). Local emulator and non-production `npm run dev` do not require the production secret.
5. Fahad sets the secret and deploys (D1 / D3). Engineering does not paste values into the repository.

This document is not authorization to deploy or to change hosted Firebase.
