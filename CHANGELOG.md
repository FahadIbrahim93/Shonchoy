# Changelog

All notable changes to Shonchoy are listed here, newest first, in the style of [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Entries are taken from the merged pull request titles and descriptions. Dates are merge dates (UTC). A merge is not a deployment: no hosted deployment has been made, and the hosted gate 5 rehearsal (Google sign-in, consent, isolation and restore on an isolated staging Firebase project) is still unverified. See [pilot readiness](docs/PILOT_READINESS.md).

## [Unreleased]

### Added
- Fail-closed staging Firebase guard: staging builds and the Express runtime must name a distinct staging project through environment variables and refuse the production project ([#25](https://github.com/FahadIbrahim93/Shonchoy/pull/25), 2026-12-05; originally #20). Verified locally only.
- Simple day-end report on the Payments screen, using Asia/Dhaka days and a CSV download ([#16](https://github.com/FahadIbrahim93/Shonchoy/pull/16), 2026-12-05).
- Product-first Quick Sale for cash checkout ([#21](https://github.com/FahadIbrahim93/Shonchoy/pull/21), 2026-12-05).
- Repeatable pilot gates 1-4 as an emulator test, with historical evidence kept separate from current results ([#13](https://github.com/FahadIbrahim93/Shonchoy/pull/13), 2026-12-05).

### Changed
- Screens load on first use and large dependencies get their own cacheable chunks (N2 step 1): Workspace, recharts and the account screens no longer ship in the initial route. Measured initial JS was **300.8 kB gzip** (app 111.3 + Firebase 181.9 + CSS 7.6) instead of a single 465.8 kB gzip bundle; Workspace (11.7) and recharts (133.8) load on demand.
- Firestore initialises after sign-in (N2 step 2): `services/firebase.ts` keeps only app + auth, the Firestore client lives in `services/firestoreDb.ts`, and the app calls the store through `services/store.ts`, which loads `services/firestoreStore.ts` on the first authenticated call. Measured initial route is **150.9 kB gzip** (entry 103.1 + app/auth 32.7 + icons 7.7 + CSS 7.4), under the 200 kB shell target; Firestore (148.1), the store (7.7), recharts (125.5) and the screens load on demand. `scripts/check-bundle-budget.mjs`, run by `npm run verify` and CI, fails if the signed-out route exceeds 200 kB gzip or references the Firestore SDK. Unreleased: on the branch behind [#36](https://github.com/FahadIbrahim93/Shonchoy/pull/36).
- Counter, mobile navigation, accessibility and day-end report polish ([#22](https://github.com/FahadIbrahim93/Shonchoy/pull/22), 2026-12-05).
- Main documentation and release gates refreshed, with operator and hosted-release runbooks ([#23](https://github.com/FahadIbrahim93/Shonchoy/pull/23), 2026-12-05).
- Concise pilot handoff section added to the README ([#17](https://github.com/FahadIbrahim93/Shonchoy/pull/17), 2026-12-04).
- Payment reports and day-end totals count only verified completed receipts; pending, failed and unclassified receipts stay visible ([#18](https://github.com/FahadIbrahim93/Shonchoy/pull/18), merged into the #16 branch, landed on `main` with #16).
- Pilot stock-gate test isolates emulator transport failures ([#19](https://github.com/FahadIbrahim93/Shonchoy/pull/19), merged into the #13 branch, landed on `main` with #13).

### Fixed
- Firestore's transitive gRPC dependency patched via a scoped override ([#24](https://github.com/FahadIbrahim93/Shonchoy/pull/24), 2026-12-05).
- Invoices CSV rows and file name use the local day, matching the date filter ([#14](https://github.com/FahadIbrahim93/Shonchoy/pull/14), 2026-12-04).

### Notes
- Draft [#15](https://github.com/FahadIbrahim93/Shonchoy/pull/15) (Workspace consent narrowed to Drive and Sheets files) is unmerged and unused; the Docs, Gmail, Calendar and Tasks Workspace screens remain in the app.
