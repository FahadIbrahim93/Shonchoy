# Changelog

All notable changes to Shonchoy are listed here, newest first, in the style of [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Entries are taken from the merged pull request titles and descriptions. Dates are merge dates (UTC). A merge is not a deployment: no hosted deployment has been made, and the hosted gate 5 rehearsal (Google sign-in, consent, isolation and restore on an isolated staging Firebase project) is still unverified. See [pilot readiness](docs/PILOT_READINESS.md).

## [Unreleased]

### Added
- Ledger B-2 follow-ups (review, unmerged, stacked on B-2): the Payments screen's all-time collections split into collected before refunds / refunded / net; Bangla uses 'ক্যাশ' for cash so it isn't confused with Nagad (wording pending Fahad's OK); product imports list every skipped row with its reason; the invariant check runs offline on a backup file; B-1/B-2 docs, the gate 5 limiter-timeout check and operator notes.
- Ledger PR B-2 (review, unmerged, stacked on B-1): the browser's sales, payments, cancels, stock counts, item creation and archiving go through the server ledger, and the Firestore rules deny every browser ledger write. Cancel issues a numbered credit note instead of deleting; items and customers are archived instead of deleted; the VAT rate moves to Settings; the day-end report shows credit notes; export/restore v2; a server-down message with Retry and no queue. Deploys nothing.
- Ledger PR B-1 (review, unmerged): additive server ledger routes with numbered credit notes, stock movements and audit events, server-owned VAT and poisha rounding, the shared Firestore rate limiter (#32) extended to the ledger routes with a per-scope fail policy, the Vercel function entry with a fail-closed guard, and a real Auth-emulator ID-token CI test. Not called by the browser yet; rules unchanged. See [docs/LEDGER_B1.md](docs/LEDGER_B1.md).
- Fail-closed staging Firebase guard: staging builds and the Express runtime must name a distinct staging project through environment variables and refuse the production project ([#25](https://github.com/FahadIbrahim93/Shonchoy/pull/25), 2026-12-05; originally #20). Verified locally only.
- Simple day-end report on the Payments screen, using Asia/Dhaka days and a CSV download ([#16](https://github.com/FahadIbrahim93/Shonchoy/pull/16), 2026-12-05).
- Product-first Quick Sale for cash checkout ([#21](https://github.com/FahadIbrahim93/Shonchoy/pull/21), 2026-12-05).
- Repeatable pilot gates 1-4 as an emulator test, with historical evidence kept separate from current results ([#13](https://github.com/FahadIbrahim93/Shonchoy/pull/13), 2026-12-05).

### Changed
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
