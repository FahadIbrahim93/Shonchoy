# Changelog

All notable changes to Shonchoy are listed here, newest first, in the style of [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Entries are taken from the merged pull request titles and descriptions. Dates are merge dates (UTC). A merge is not a deployment: no hosted deployment has been made, and the hosted gate 5 rehearsal (Google sign-in, consent, isolation and restore on an isolated staging Firebase project) is still unverified. See [pilot readiness](docs/PILOT_READINESS.md).

## [Unreleased]

### Added
- Terms, privacy and consent (ported from the fork): `/privacy` and `/terms` in Bangla and English; a consent screen before the shop opens; each acceptance recorded once by the server per document version. Every server write (ledger sales, payments, corrections, item writes and backup restore) is refused with `403 shonchoy/consent-required` until that record exists. Text stays marked as a draft until legal approval. See [legal](docs/LEGAL.md).
- Security hardening (ported from the fork): CSP violation reports to `/api/v1/csp-reports`; platform-set client IP for the per-IP limits on the unauthenticated report endpoints; API region pinned to `bom1`. The per-instance rate-limit counter was already on `main` from #76 and is kept in its stricter form. CSP stays report-only until hosted sign-in is checked.
- Observability (ported from the fork): server and browser error reporting with optional Sentry, request ids, readiness check and a scheduled uptime check. See [observability](docs/OBSERVABILITY.md).
- Gate 5 Fahad-only copy-paste checklist ([GATE5_FAHAD_CHECKLIST.md](docs/GATE5_FAHAD_CHECKLIST.md)); tip-lag redeploy recipe on checklist (Preview `dbc71e3`, no `--prod`); `smoke:staging` accepts `STAGING_VERCEL_SHARE` for share-link sessions. C0 still green on deploy `c7cda17` / `dpl_44giZSih…`; **not** a Gate 5 pass.
- Gate 5 **C0 green** evidence on tip [`c7cda17`](https://github.com/FahadIbrahim93/Shonchoy/commit/c7cda173e3758f359c9c9f9cbc8f681efabec1b2) / deploy `dpl_44giZSihbS8Z82Cw49swGTUpksiL` (preview): `/api/health` **200** `{ok:true}`; unauth restore/ledger **401**. Checklist + PILOT_READINESS updated; Fahad C1/C3–C5 still open. **Not** a Gate 5 pass.
- Gate 5 prep + first hosted C0 smoke on SHA `920621a` (PR #50): checklist/template/`npm run smoke:staging`; READY deploy `dpl_mX4s7R5ZaGdW3oWfqznTk1pdpznx` on `shonchoy-staging` returned `/api/health` **500** (production marker built; staging env missing; later confirmed missing `server/app.ts` in the function). Superseded by tip `c7cda17` above.
- B9 gates 2–4 evidence on tip [`f4d0848`](https://github.com/FahadIbrahim93/Shonchoy/commit/f4d08484a10bcc3e132153bbc9bf9fc74df6818b): `npm run verify` **76/76**, fresh-emulator CI **19/19**, Auth-emulator **1/1**, tip Actions [47883459859](https://github.com/FahadIbrahim93/Shonchoy/actions/runs/47883459859); recorded in [pilot readiness](docs/PILOT_READINESS.md). Synthetic / loopback only. Not a Gate 5 claim.
- Post-merge documentation refresh: scorecard re-score ~7.4 @ `cd1bbef`, roadmap/SESSION/PILOT tip updates, [session evaluation](docs/SESSION_EVAL_2026-12-07.md) (overall 8/10). Not a Gate 5 claim.
- B-2 follow-ups on `main` [`cd1bbef`](https://github.com/FahadIbrahim93/Shonchoy/commit/cd1bbef) ([#42](https://github.com/FahadIbrahim93/Shonchoy/pull/42), 2026-12-07): all-time collections split into collected / refunded / net; Bangla cash label ক্যাশ (নগদ = Nagad); inventory import via server `ledgerApi.createItem` with per-row skip reasons. Offline backup `--file` checker not ported (invariants shape differs). Post-merge CI [47876190223](https://github.com/FahadIbrahim93/Shonchoy/actions/runs/47876190223).
- Ledger stack on `main` [`0da96a2`](https://github.com/FahadIbrahim93/Shonchoy/commit/0da96a2) (2026-12-07): docs roadmap [#33](https://github.com/FahadIbrahim93/Shonchoy/pull/33); ledger B-1 [#34](https://github.com/FahadIbrahim93/Shonchoy/pull/34); B-2 cutover + B5 + N2 [#37](https://github.com/FahadIbrahim93/Shonchoy/pull/37); scorecard polish N1/N3/B10 [#41](https://github.com/FahadIbrahim93/Shonchoy/pull/41). Post-merge CI [47873112250](https://github.com/FahadIbrahim93/Shonchoy/actions/runs/47873112250). Hosted Gate 5 and deploys still unverified.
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
- `smoke:staging` no longer false-fails on SPA security headers: Express owns `/api/*` (`serveSpa:false`); headers asserted on `/api/health`. `vercel.json` also mirrors report-only SPA headers for static HTML.
- Override `jose@4.15.9` so `jwks-rsa` (via `firebase-admin`) can `require()` it on Vercel Node 24 (`ERR_REQUIRE_ESM` crashed `/api/health` after the API bundle landed).
- Commit bundled `api/index.js` so Vercel `functions` pattern matches (CLI deploy of #50 tip failed with `unused_function` when the file was gitignored).
- Vercel staging `/api/health` packaging: bundle `api/entry.ts` → `api/index.js` during build so `server/` is not left as a bare `.ts` import (`ERR_MODULE_NOT_FOUND` / `FUNCTION_INVOCATION_FAILED`). Normalize escaped PEM newlines in staging Admin JSON. (PR #50)
- Firestore's transitive gRPC dependency patched via a scoped override ([#24](https://github.com/FahadIbrahim93/Shonchoy/pull/24), 2026-12-05).
- Invoices CSV rows and file name use the local day, matching the date filter ([#14](https://github.com/FahadIbrahim93/Shonchoy/pull/14), 2026-12-04).

### Notes
- Draft [#15](https://github.com/FahadIbrahim93/Shonchoy/pull/15) (Workspace consent narrowed to Drive and Sheets files) is unmerged and unused; the Docs, Gmail, Calendar and Tasks Workspace screens remain in the app.
- Gate 5 Fahad-only copy-paste checklist ([GATE5_FAHAD_CHECKLIST.md](docs/GATE5_FAHAD_CHECKLIST.md)); tip-lag redeploy recipe on checklist (Preview `dbc71e3`, no `--prod`); `smoke:staging` accepts `STAGING_VERCEL_SHARE` for share-link sessions. C0 still green on deploy `c7cda17` / `dpl_44giZSih…`; **not** a Gate 5 pass.
- Gate 5 **C0 green** evidence on tip [`c7cda17`](https://github.com/FahadIbrahim93/Shonchoy/commit/c7cda173e3758f359c9c9f9cbc8f681efabec1b2) / deploy `dpl_44giZSihbS8Z82Cw49swGTUpksiL` (preview): `/api/health` **200** `{ok:true}`; unauth restore/ledger **401**. Checklist + PILOT_READINESS updated; Fahad C1/C3–C5 still open. **Not** a Gate 5 pass.
- Gate 5 prep + first hosted C0 smoke on SHA `920621a` (PR #50): checklist/template/`npm run smoke:staging`; READY deploy `dpl_mX4s7R5ZaGdW3oWfqznTk1pdpznx` on `shonchoy-staging` returned `/api/health` **500** (production marker built; staging env missing; later confirmed missing `server/app.ts` in the function). Superseded by tip `c7cda17` above.
- B9 gates 2–4 evidence on tip [`f4d0848`](https://github.com/FahadIbrahim93/Shonchoy/commit/f4d08484a10bcc3e132153bbc9bf9fc74df6818b): `npm run verify` **76/76**, fresh-emulator CI **19/19**, Auth-emulator **1/1**, tip Actions [47883459859](https://github.com/FahadIbrahim93/Shonchoy/actions/runs/47883459859); recorded in [pilot readiness](docs/PILOT_READINESS.md). Synthetic / loopback only. Not a Gate 5 claim.
- Post-merge documentation refresh: scorecard re-score ~7.4 @ `cd1bbef`, roadmap/SESSION/PILOT tip updates, [session evaluation](docs/SESSION_EVAL_2026-12-07.md) (overall 8/10). Not a Gate 5 claim.
- B-2 follow-ups on `main` [`cd1bbef`](https://github.com/FahadIbrahim93/Shonchoy/commit/cd1bbef) ([#42](https://github.com/FahadIbrahim93/Shonchoy/pull/42), 2026-12-07): all-time collections split into collected / refunded / net; Bangla cash label ক্যাশ (নগদ = Nagad); inventory import via server `ledgerApi.createItem` with per-row skip reasons. Offline backup `--file` checker not ported (invariants shape differs). Post-merge CI [47876190223](https://github.com/FahadIbrahim93/Shonchoy/actions/runs/47876190223).
- Ledger stack on `main` [`0da96a2`](https://github.com/FahadIbrahim93/Shonchoy/commit/0da96a2) (2026-12-07): docs roadmap [#33](https://github.com/FahadIbrahim93/Shonchoy/pull/33); ledger B-1 [#34](https://github.com/FahadIbrahim93/Shonchoy/pull/34); B-2 cutover + B5 + N2 [#37](https://github.com/FahadIbrahim93/Shonchoy/pull/37); scorecard polish N1/N3/B10 [#41](https://github.com/FahadIbrahim93/Shonchoy/pull/41). Post-merge CI [47873112250](https://github.com/FahadIbrahim93/Shonchoy/actions/runs/47873112250). Hosted Gate 5 and deploys still unverified.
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
- `smoke:staging` no longer false-fails on SPA security headers: Express owns `/api/*` (`serveSpa:false`); headers asserted on `/api/health`. `vercel.json` also mirrors report-only SPA headers for static HTML.
- Override `jose@4.15.9` so `jwks-rsa` (via `firebase-admin`) can `require()` it on Vercel Node 24 (`ERR_REQUIRE_ESM` crashed `/api/health` after the API bundle landed).
- Commit bundled `api/index.js` so Vercel `functions` pattern matches (CLI deploy of #50 tip failed with `unused_function` when the file was gitignored).
- Vercel staging `/api/health` packaging: bundle `api/entry.ts` → `api/index.js` during build so `server/` is not left as a bare `.ts` import (`ERR_MODULE_NOT_FOUND` / `FUNCTION_INVOCATION_FAILED`). Normalize escaped PEM newlines in staging Admin JSON. (PR #50)
- Firestore's transitive gRPC dependency patched via a scoped override ([#24](https://github.com/FahadIbrahim93/Shonchoy/pull/24), 2026-12-05).
- Invoices CSV rows and file name use the local day, matching the date filter ([#14](https://github.com/FahadIbrahim93/Shonchoy/pull/14), 2026-12-04).

### Notes
- Draft [#15](https://github.com/FahadIbrahim93/Shonchoy/pull/15) (Workspace consent narrowed to Drive and Sheets files) is unmerged and unused; the Docs, Gmail, Calendar and Tasks Workspace screens remain in the app.
