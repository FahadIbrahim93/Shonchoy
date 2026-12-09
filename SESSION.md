# Shonchoy session history

Start with the [current pilot readiness](docs/PILOT_READINESS.md) and [hosted release checklist](docs/HOSTED_RELEASE.md). The notes below preserve older work and may describe features as pending that are now on main. Historical machine paths and commands are not current setup instructions.

## Merged on main (7 Dec 2026)

`main` tip: [`cd1bbef`](https://github.com/FahadIbrahim93/Shonchoy/commit/cd1bbef) ([#42](https://github.com/FahadIbrahim93/Shonchoy/pull/42) follow-ups). Stack beneath: **#33** docs, **#34 → #37 → #41** (stack merge [`0da96a2`](https://github.com/FahadIbrahim93/Shonchoy/commit/0da96a2)). Post-merge CI: [47873112250](https://github.com/FahadIbrahim93/Shonchoy/actions/runs/47873112250) on `0da96a2`; [47876190223](https://github.com/FahadIbrahim93/Shonchoy/actions/runs/47876190223) on `cd1bbef`. Local `npm test` **76/76**. Superseded parallel PRs **#35 / #36 / #39 / #40** closed. Session ratings: [docs/SESSION_EVAL_2026-12-07.md](docs/SESSION_EVAL_2026-12-07.md) (overall **8/10**). Engineering scorecard re-score ~**7.4/10** in [docs/SCORECARD_TO_NINE.md](docs/SCORECARD_TO_NINE.md). **Not done:** Gate 5, staging/prod rules/index deploy, Vercel env — Fahad-only. Do not deploy from this note.

#42 on `main`: net all-time collections, Bangla ক্যাশ wording, inventory import via `ledgerApi.createItem` with skip reasons (fixes client `writeBatch` under item-create deny). Offline `--file` backup checker from #40 skipped (different invariants shape on main).

## Scorecard polish (N1/N3/B10) — landed via #41

Was branch `cursor/scorecard-polish-3706`. Modals and WorkspaceView split under ~800 lines (N1); live invoice/payment/credit-note listeners limited to 400 with unpaid open merge (N3) + indexes; operator guide cancel/server-down/rollback/TTL. Indexes still need hosted deploy with Fahad OK.

## Ledger B-2 cutover — landed via #37

Was branch `cursor/ledger-b2-cutover-3706`. Client routes sales/payments/cancel/item create/stock/archives through `ledgerApi` when signed in. Cancel replaces Delete; A9 day-end credit notes; export/restore v2. Full rules lockdown in repo. B5 production Admin fail-closed loader; N2 lazy routes. Rules/indexes deploy remains Fahad OK.

## Ledger B-1 server path — landed via #34

Was branch `cursor/ledger-b1-server-3706`. Additive Admin ledger, `createApp`, Vercel entry, Auth-emulator CI, rate-limit policy.

---

## Invoice payments and concurrent stock sales

Local branch `fix/payment-and-stock` uses the isolated checkout of `https://github.com/FahadIbrahim93/Shonchoy.git`. Base main SHA is `fab9384931a14947c861bcd6dd123472209a3ea9`. Final tested code SHA is `740b2eb758c923cb783ffff8e73e4ba8aef12685`. This session note follows the code commit.

## Starting state

Checked `git remote -v`, `git branch -av`, `git worktree list`, `git status --short`, `git log --all --oneline` and the public open PR list. Main was clean. The historical cursor branches predate the Firebase persistence code. The only open PR was #3, a documentation change. Neither AGENTS.md nor SESSION.md was present.

## Regression evidence

Ran `node --test tests/store.test.mjs` against disposable synthetic records before each fix.

- The payment test first failed at the invoice status assertion with `true !== false` after submitting BDT 400 against BDT 1,000. Payment commit `2fd749019db66660d0a5546ecd3a2eea77ece5c2` passed that regression. The test submits concurrent copies of the first payment and repeats it again after settlement.
- After adding the stock test, two sales fulfilled where one was expected (`2 !== 1`). With stock commit `d5bd2cbb12fbd9e39081da83890380a7b9c744c4`, both tests passed. The stock fixture includes immediate payment so the losing sale also exercises customer and receipt rollback.
- Final code binds each owner-scoped retry key to the new receipt and uses installment balances in the reporting paths. No migration ran. Legacy invoices retain their recorded status and existing receipts. The existing form permits an amount above the balance. No new overpayment restriction or historical correction was introduced.

## Browser and Firestore

Tested the real App, modals, Firestore SDK, snapshot listeners and repository rules in Chromium with two independent browser contexts. A test-only build substituted a synthetic signed-in user and the loopback Firestore connection. Used Firestore emulator v1.19.8, synthetic merchant and a five-unit item at BDT 250. No hosted services or live records were needed.

- Two New Invoice forms each submitted four units. One saved. The other displayed “Insufficient stock for Fixture widget (available: 1).”
- On the saved invoice, Record Payment submitted FIRST for BDT 400, replayed FIRST for BDT 400, then submitted SECOND for BDT 600. Invoice detail showed BDT 600, 600 and 0 due. Overview showed BDT 400, 400 and 1,000 collected. Customer unpaid balance matched invoice detail at each stage. Payments contained one, one and two rows respectively.
- A final loopback REST read found one inventory record at quantity one, one customer, one paid invoice with amountPaid 1000, and exactly two payment rows with amounts 400 and 600.

That historical browser run used a disposable harness outside the repository. Reproduce supported checks using the current [development guide](docs/DEVELOPMENT.md), not the old harness.

## Build and remaining checks

`npm ci --cache <temporary-npm-cache>` failed because main's npm lockfile lacks declared dependencies. Used `npm install --package-lock=false --cache <temporary-npm-cache> --no-audit --no-fund` without changing either lockfile. `npm run build`, `npm run lint:rules`, `node --test tests/store.test.mjs` and `git diff --check` passed. `npm run lint` still reports the same six TypeScript diagnostics seen in a detached checkout of base main with the same dependencies: three in WorkspaceView and three in workspaceApi. Hosted auth, hosted integrations and deployment were outside this local verification. Existing discrepant historical receipts would need a separate decision before repair.

## Google Workspace connection follow-up

On local branch `fix/google-workspace-connection`, ordinary Google login now requests identity access and Workspace Connect requests the configured scopes for the current Firebase user. Switching accounts invalidates cached access, including a switch during the consent popup. README documents the matching Firebase and Google Cloud settings. Ran `node --test tests/*.test.mjs` with a disposable Google provider and `npm run build`. Hosted console state and real Google consent/API calls remain unverified under the local-only scope.

## Engineering and pilot checklist, 3 December 2026

Checked the GitHub issue and PR lists. Only the documentation PR #3 was open, the current main had no Actions workflows, and the two prior PRs were merged on older revisions. Branch `fix/engineering-readiness` contains the payment, stock and Google connection changes above. Verified code commit `c00d81e` in an independent detached worktree against the original base `fab9384931a14947c861bcd6dd123472209a3ea9`.

| Check | Actual result |
| --- | --- |
| Clean install | `npm ci --cache <temporary-npm-cache> --no-audit --no-fund` installed 515 packages in the clean checkout. |
| Types and runtime | `npm run verify` passed TypeScript with zero errors, rules lint, all three regression tests, Vite production build and Node production smoke test. Home and a deep link returned the SPA. Unauthenticated restore returned HTTP 401. Previously production startup threw a wildcard route error. |
| CI | Local workflow file runs the checks on push and PR, plus a checksum-verified loopback Firestore emulator and integration test. Hosted Actions has not run this local branch. |
| First shop | The emulator test created an owner profile with onboarding pending and zero items, customers, invoices and payments. Existing merchant data was not migrated. |
| Shop isolation | Two test users used the production rules on a disposable Firestore emulator. Owner B saw zero rows and got permission-denied on reads and writes targeting A's items, customers, invoices and receipts. In Chromium switching directly from A's open invoice to a fresh B removed the invoice and customer, showed setup and zero revenue. |
| Recovery | `FIRESTORE_EMULATOR_HOST=127.0.0.1:8713 npm run test:emulator` passed. A synthetic partial invoice, customer, stock and receipt restored into the original owner's empty ledger. Repeat restore made no duplicate. A different owner and a conflicting nonempty restore were rejected. One unit, BDT 400 paid and BDT 600 due reconciled. Retrying the restored payment and then paying BDT 600 produced two receipts and a paid invoice. |
| Payment and stock | Prior two-session UI/emulator evidence above; both persistence regressions passed again at the verified code commit. |

Restore accepts exported ledger JSON up to 4 MB, preserves original record IDs and invoice/payment dates, and commits atomically. Product exports contain an updated date only, so restore uses that date for item creation. Recovery is scoped to the original owner's ledger and leaves business settings alone. Live OAuth grants, hosted Firestore rules, deployed server credentials, a Google Drive-to-production restore and hosted CI remain unverified. No remote write, merge or deployment was performed.

## Local emulator default, 3 December 2026

Branch `cursor/untrack-data-emulator-default-931e` from main `c7be76c7b64bda9102617a85fed82a2b05a88d50`. No other open pull requests were listed. `docs/PILOT_READINESS.md` was left unchanged.

`data/shonchoy-db.json` was tracked even though `.gitignore` already lists `data/*.json`. Nothing in the app or tests reads it. `git rm --cached` untracks it. No example seed was added. A development server start with that file moved aside still reached `Shonchoy server running`.

Outside `NODE_ENV=production`, the browser client and Express Admin SDK now select project `demo-shonchoy` and the Auth and Firestore emulators. The hosted project is used from a non-production process only when `SHONCHOY_ALLOW_HOSTED_FIREBASE` is exactly `1` and the emulator host variables are unset. Production still reads `firebase-applet-config.json`, including its named Firestore database.

Local checks used Node `v24.23.0` and Java `21.0.13`. They are local results, not a CI claim.

| Check | Result |
| --- | --- |
| `npm run verify` | Pass. Typecheck, rules lint, 13 tests, production build, and `node scripts/smoke-production.mjs` passed. The smoke log did not mention the emulator project. |
| `FIRESTORE_EMULATOR_HOST=127.0.0.1:8713 npm run test:emulator` | Pass against Firestore emulator `cloud-firestore-emulator-v1.19.8` on `127.0.0.1:8713`, rules file `firestore.rules`, project `demo-shonchoy`. The run printed the expected permission-denied rule failures and an Admin SDK metadata lookup timeout. The test still passed. |

Hosted CI for this revision had not been recorded when this note was written.

## Firebase payment retry verification, 4 December 2026 (Asia/Dhaka)

- Task: retain Firebase for development and fix the error on simultaneous retries of a recorded invoice payment. Base: main `1320a9327bd8460625802307ed99ed2aa5a9dcdd`. No Supabase, deployment or hosting changes.
- Baseline: with a new regression through the payment store and the unchanged Firestore rules, two simultaneous copies of a BDT 400 payment resulted in a `permission-denied` error for one caller. The in-memory store test alone did not catch this behavior.
- Fix: after a transaction permission denial, confirm the owner-scoped retry marker with a fresh server read. Only an exact invoice, amount and method match is accepted as a successful replay. A missing or unreadable marker preserves the original error. No rules changes.
- Local checks: clean `npm ci`; `npm run verify` (type check, rules lint, 13 tests, build and production-entry smoke); three passes of `npm run test:emulator` on Firestore emulator v1.19.8 using synthetic records. Both initial retries succeeded with one BDT 400 receipt and BDT 600 due. Reusing the key for BDT 450 was rejected. Both retries on the separate BDT 600 payment succeeded with only one new receipt and the invoice settled.
- Remaining: review this patch and verify CI on the exact PR head, then check the payment dialog in two browser sessions. Hosted Google sign-in and protected staging remain unverified. Do not use real shop records yet.

## Invoice form request-id rotation, 4 December 2026 (Asia/Dhaka)

Follow-up on branch `fix/invoice-number-and-inventory-render` (PR #9) after `d0b19eb`.

- Risk, not a live defect: the invoice form created one request id per mount, and the store answers a repeated id with the invoice it already holds. `CreateInvoiceModal` is mounted only while `showCreateInvoice` is true and `onClose()` runs as soon as a create succeeds, so the default flow could not actually reuse the id; the note here records the risk the change removes rather than a reachable path.
- Fix: `services/invoiceRequestId.ts` owns the id. `openInvoiceForm()` starts a session with a fresh UUID, the form rotates it with `invoiceFormAfterCreate()` immediately after a create succeeds and before it closes, and a reopened form mounts a new session. A retry of one submission still reuses that submission's id. The rotation makes the idempotency boundary explicit and holds if the form is ever kept open after a save.
- Regression: `tests/invoice-form-sequence.integration.mjs`, part of `npm run test:emulator`, drives two sequential sales through one form session against the loopback Firestore emulator under `firestore.rules` and asserts two invoices with consecutive numbers, a retry that replays only the second invoice, and a counter left at 2.
- Local checks: `npm run verify` passed (TypeScript, rules lint, 13 regression tests, Vite build, production-entry smoke). `FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 npm run test:emulator` passed 3/3 on Firestore emulator v1.22.0. These are local results, not a CI claim; hosted CI is reported on the PR head.
- Remaining: the form was not re-driven in a browser for this follow-up, so the rotation rests on the form-session test and the service-level retry test. Gate 5 (hosted instance) is still open.

## Invoice counter seeding and restore follow-up, 4 December 2026

Branch `fix/invoice-counter-seed-restore` from `main` `f45601f`, answering the PM post-merge review of PR #9. Code commit `2c2f6de`.

- A missing or zero `users/{uid}/counters/invoice` is seeded from a server read of the shop's invoices inside the invoice transaction callback, not from the caller's snapshot. The minted number is checked against stored invoices; if taken, the counter jumps past the highest stored number. Concurrent sellers still serialize on the counter read.
- Counter update rule now requires a strict increase (was exactly +1) so a lagging counter can catch up. The create rule is unchanged: rules cannot query the ledger to verify a seed, so tightening it would need a schema change.
- `restoreLedger` reuses a leftover counter and never lowers it; the fingerprint still covers the backup-derived counter value. Invoice retry keys are not restored (exports carry no request ids).
- `tests/invoice-counter-recovery.integration.mjs`: 4 of 6 failed on `f45601f`, 6 of 6 pass on `2c2f6de`. Local checks: lint, rules lint, 13 unit tests, build, production smoke, 9 emulator tests. Emulator v1.19.8 on `127.0.0.1:8713`, project `demo-shonchoy`, synthetic data only.


## Quick Sale (isolated review candidate)

- Base: `1ce71146f89cfd59fd588ecb1b73b90d088980a7`. No existing Quick Sale branch or open PR was visible; this branch does not overwrite other work.
- Overview action opens a cash-only, product-first dialog. Existing detailed invoice flow stays available. No customer contact details or payment reference entry required. The quote travels through the existing atomic invoice, stock and completed cash receipt path, which rejects a changed total instead of substituting a new amount.
- Browser acceptance pending: synthetic onboarded owner only; add/search products, check VAT quote, confirm cash, open the saved receipt, and assert no duplicate after retry. Check keyboard and 390 px footer. Do not treat review status as production approval.

## Pilot gates 1–4 on `b563054`, 5 December 2026 (Asia/Dhaka)

Branch `test/pilot-gates-b563054` from `main` `b563054`. Tests and evidence only; no app or rules change.

- Added `tests/pilot-gates.integration.mjs` to `npm run test:emulator`. Each session imports its own copy of `services/firestoreStore.ts` bound to its own Firebase app, so two sessions really run concurrently. With `FIREBASE_AUTH_EMULATOR_HOST` set, sessions sign in with email and password on the Auth emulator; otherwise they use emulator mock tokens (CI). `PILOT_GATES_EVIDENCE` writes the per-attempt JSON; `PILOT_GATE1_ATTEMPTS` overrides the 5 attempts.
- Results: gate 1 pass 5/5 (and 60/60 in soaks), gate 2 partial (payment totals hold; no day-end report, CSV dates use UTC), gate 3 pass, gate 4 emulator pass and hosted blocked. Details are in `docs/PILOT_READINESS.md`.
- Local checks: `npm run verify` (14 tests) and `FIRESTORE_EMULATOR_HOST=127.0.0.1:8713 npm run test:emulator` (13 tests) passed. Local results, not a CI claim.
- Next: fix the Invoices CSV date column to the local day in a separate PR; decide whether a day-end report is in pilot scope; deploy a protected staging build and sign in a test Google account for the hosted gate.

## PR #13 refresh on `main` `5b989c6`, 5 December 2026 (Asia/Dhaka)

- Merged `origin/main` (`5b989c6`, which includes PR #14's CSV local-date fix) into `test/pilot-gates-b563054` as `e9e111d`. No rebase and no force-push. The `b563054` notes above are historical.
- On `e9e111d`: `npm run verify` passed. `test:emulator` with the Auth emulator passed 4 of 4 runs, and with mock tokens failed 1 of 1 runs because of an intermittent emulator Listen-stream failure in `owner-ledger` (`RESOURCE_EXHAUSTED` 554 MB frame, then SDK assertion 2d51, then the process hung). `owner-ledger` then passed 20 of 20 alone. Gate 1 passed 265 of 265 attempts. Gates 2–4 passed 13 of 13 runs locally. Details are in `docs/PILOT_READINESS.md`.
- CI on `e9e111d`: push run 47423711322 passed. Pull_request run 47423721487 failed gate 1 attempt 1 with the same Listen-stream `RESOURCE_EXHAUSTED` (session B read no items), but the ledger stayed correct.
- Still open: no day-end report on this SHA (a separate draft PR). Hosted sign-in and restore are blocked: no staging deployment, no Firebase sign-in, no test Google account. The owner-ledger emulator failure is not diagnosed.

## Server day-end report on `b5aa79c`, 8 December 2026 (Asia/Dhaka)

Branch `chore/phase0-verify-gate`. Code commit `b5aa79c`, no push, no PR.

- The Payments screen built day-end totals from the last 400 invoices/payments/credit notes of a live listener, so a busy day silently under-reported money. New `GET /api/v1/ledger/reports/day-end?day=YYYY-MM-DD` reads the complete Dhaka day with `Timestamp` lower/upper bounds and returns the existing `buildDayEndReport` shape; the screen now renders that response with loading, error + retry, and CSV-disabled-until-ready states.
- Record mappers moved to `services/ledgerRecords.ts` so the client store (`services/firestoreStore.ts`) and the Admin store (`server/ledger/adminStore.ts`) map invoices, payments and credit notes identically; the server query is covered by `tests/day-end-server.integration.mjs` (450 invoices, 405 payments, 3 credit notes beyond the 400-doc window, plus previous/next-day and other-owner rows) and `tests/auth-token.integration.mjs` gained anonymous 401, impossible-date 400, and cross-owner empty-day cases.
- On `b5aa79c`: `npm run verify` passed (tsc, rules lint, 90 unit tests, Vite build, Vercel bundle drift, production smoke); `scripts/test-firestore-ci.sh` passed all 11 files on fresh pinned emulators (exit 0); Auth-token suite passed with the Auth emulator; Playwright e2e passed 3 of 3. Synthetic fixtures and loopback emulators only.
- Known residual: the all-time collected/by-method cards in `PaymentsView` still derive from the capped listener, so they can under-report on very long histories; a correct fix needs maintained aggregates. One intermediate full-suite run hit the documented Windows emulator-internal `INVALID_ARGUMENT: Transaction is invalid or closed` in `owner-ledger` and `server-ledger`; both passed alone and in the final full run (ubuntu CI is authoritative).
- An untracked `.vercel/` (local CLI link metadata, staging project id) was gitignored, not committed.

## Server all-time collections on `de2871d`, 8 December 2026 (Asia/Dhaka)

Branch `chore/phase0-verify-gate`. Code commit `de2871d`, no push, no PR.

- The Payments all-time cards (collected / refunded / net, per method) summed the newest 400 listener rows, so a longer history under-reported money. New `GET /api/v1/ledger/reports/collections` walks the owner's full `payments` and `creditNotes` history in 1,000-doc pages and returns the existing `CollectionSummary`; the refund rule stays in `services/paymentCollections.ts` and the server assembles totals with the same cent math through `collectionSummaryFromCents`.
- `PaymentsView` now fetches that summary with loading, error + retry states and no longer receives `creditNotes`; the visible history list keeps its documented 400-row window.
- Tests: `tests/collections-server.integration.mjs` seeds 1,208 payments across two Dhaka days (above the 400-row window and beyond one server page) plus pending/failed/needs-review/other-owner noise and 3 credit notes, asserting exact per-method totals and an empty shop; `tests/auth-token.integration.mjs` covers the anonymous 401 and an owner's zero summary; `tests/payment-collections.test.mjs` pins cents-assembler parity and the screen's server-driven render; `e2e/auth.spec.ts` adds a browser test that signs in, skips onboarding, opens Payments, and sees the server totals and day-end report.
- On `de2871d`: `npm run verify` passed (tsc, rules lint, 91 unit tests, Vite build, Vercel bundle drift, production smoke); the 12-file `scripts/test-firestore-ci.sh` run passed 11 files first time, `server-ledger` hit the documented Windows emulator-internal `INVALID_ARGUMENT: Transaction is invalid or closed` and passed alone afterwards (104 s); Auth-token suite passed 1 of 1; Playwright e2e passed 4 of 4. Synthetic fixtures and loopback emulators only.

## TypeScript strict mode on `5f09fb0`, 8 December 2026 (Asia/Dhaka)

Branch `chore/phase0-verify-gate`. Code commit `5f09fb0`, no push, no PR.

- `tsconfig.json` gained `"strict": true`; it had never been enabled. The compiler surfaced 11 errors in 5 files: three recharts tooltip formatters declared a narrower value union than `Formatter`, the e2e error collector had an implicit `any[]`, two Admin-store mapper reads passed a possibly-missing snapshot, one customer-conflict path passed a possibly-missing message, and three client update payloads were `Record<string, unknown>` instead of `UpdateData<DocumentData>`.
- Fixes keep behavior identical except two Admin reads now default a missing snapshot to `{}` (previously a runtime crash on a deleted-mid-query doc) and a conflict with no message gets the text "Customer conflict.".
- On `5f09fb0`: `npm run verify` passed (strict tsc, rules lint, 91 unit tests, Vite build, Vercel bundle drift, production smoke) and Playwright e2e passed 4 of 4. Synthetic fixtures and loopback emulators only.

## Secret scanning and chunk budget, 8 December 2026 (Asia/Dhaka)

Branch `chore/phase0-verify-gate`. Code commits `ace435d` (secret scan) and `b2dd1f2` (chunk split), no push, no PR.

- New `secret-scan` CI job checks out full history (`fetch-depth: 0`) and runs gitleaks 8.30.1 from a release archive whose SHA-256 (`551f6fc8…`) is pinned in the workflow, matching the existing emulator-jar pattern. A local run of the same binary scanned all 140 commits and found six historical hits: the public Firebase web key in `firebase-applet-config.json` and the generated `api/index.js`, the PEM header literal in the Admin credential guard, and an empty `GEMINI_API_KEY=` placeholder in `.env.example`. `.gitleaks.toml` allowlists exactly those rule/file pairs with the reason recorded; a re-scan reports no leaks (exit 0). CONTRIBUTING now states findings must be audited before allowlisting.
- `vite.config.ts` names Firestore, Auth, React and recharts vendor chunks and sets an explicit `chunkSizeWarningLimit: 550`. Build output: entry 295 kB (76 kB gzip), react 224 kB, charts 462 kB, firebase-auth 117 kB, firebase 97 kB, firebase-firestore 509 kB (129 kB gzip — the SDK floor). The 500 kB warning is gone; total bytes are unchanged.
- On the working tree carrying both commits: `npm run verify` passed (strict tsc, rules lint, 91 unit tests, Vite build, bundle drift, production smoke) and Playwright e2e passed 4 of 4 against the split bundles, covering Google sign-in, the payments view's listener + server reports, and auth-gated writes. Synthetic fixtures and loopback emulators only.

## ESLint for TypeScript on `f3cd806`, 8 December 2026 (Asia/Dhaka)

Branch `chore/phase0-verify-gate`. Code commit `f3cd806`, no push, no PR.

- The gate linted `firestore.rules` only. ESLint 10 with `@eslint/js`, `typescript-eslint` 8.75, `eslint-plugin-react-hooks` 7 and `globals` now lints the whole repo; `npm run lint:ts` runs it and `scripts/verify.mjs` runs `eslint .` in place of the rules-only step. The flat config scopes `js.configs.recommended` to JS/TS extensions and re-applies the Firebase rules config after typescript-eslint so `*.rules` is parsed by the Firebase parser, not the TS one.
- First full run: 210 problems. 175 were dead import specifiers left behind by the modal split — the four form modals each carried a copied 40–60 specifier preamble. A one-off script that consumes ESLint's own unused-name list removed exactly those specifiers (formatting preserved); `tsc --noEmit` confirms nothing used was dropped. Real fixes: `useServerLedger` renamed to `serverLedgerEnabled` (a non-hook named like a hook produced 10 `rules-of-hooks` errors), a dead initializer in the customer match path, a `let` that is never reassigned in credit-note numbering, `{ cause }` on two build-marker errors, an unnecessary regex escape, and a control-character regex replaced with a code-point check.
- The React Compiler-oriented v7 rules (`set-state-in-effect`, `purity`, `preserve-manual-memoization`) are turned off with a written rationale: the codebase intentionally sets state after await in loading effects and derives dates at render. `rules-of-hooks` and `exhaustive-deps` stay on; the one deliberate exemption (the store subscription must not re-subscribe on a language toggle) carries a targeted disable comment.
- On `f3cd806`: `npm run verify` passed end to end (strict tsc, `eslint .` clean, 91 unit tests, Vite build, Vercel bundle drift after committing the regenerated `api/index.js`, production smoke) and Playwright e2e passed 4 of 4. Synthetic fixtures and loopback emulators only.

## Coverage floors in verify on `a69eb24`, 8 December 2026 (Asia/Dhaka)

Branch `chore/phase0-verify-gate`. Code commit `a69eb24`, no push, no PR.

- `npm run test:coverage` runs the unit suite with Node 24's built-in V8 coverage and fails below 48% lines / 74% branches / 51% functions; `scripts/verify.mjs` now runs that instead of the plain unit step, so `npm run verify` and CI enforce the floor on every push.
- Measured on the committed tree: 51.22% lines, 77.93% branches, 54.52% functions. Floors sit a few points under because the raw line number moved 52.9 → 51.2 between two runs (date-dependent branches in forecast/date helpers). The floor is a regression ratchet, not a quality claim: the server paths that unit tests never load (adminStore 5.9%, routes 16.8%) are covered by the emulator suites, which run without coverage collection.
- A sanity check proved enforcement: `--test-coverage-lines=99` on `tests/money.test.mjs` exits 1 with "96.94% line coverage does not meet threshold of 99%", while the configured floor exits 0.
- On `a69eb24`: `npm run verify` passed end to end (strict tsc, `eslint .`, 91 unit tests under coverage floors, Vite build, bundle drift, production smoke). Synthetic fixtures only.

## WCAG A/AA scans and shell fixes on `8bdbd70`, 8 December 2026 (Asia/Dhaka)

Branch `chore/phase0-verify-gate`. Code commit `8bdbd70`, no push, no PR.

- `@axe-core/playwright` 4.14.1 now runs three scans in `e2e/a11y.spec.ts` against the loopback stack, tagged WCAG 2.0/2.1/2.2 A+AA: the sign-in gate, the onboarding dialog, and the signed-in shell plus Payments view. Failures report rule, impact and targets; any violation fails the e2e job.
- First run found three contrast failures and, once the onboarding race was exposed, two missing labels. Fixes: white on `emerald-600` was 3.65:1, so the emerald primary/nav tokens move to 700 (5.4:1) with 800 hover across the 14 files that use them; the account email moved from `slate-500` (3.74:1 on the navy sidebar) to `slate-400`; the onboarding modal gained `role="dialog"`, `aria-modal`, an `aria-labelledby` heading, and `htmlFor`/`id` pairs for all seven fields.
- The sign-in helper moved to `e2e/session.ts` (shared by `auth.spec.ts`) and now waits up to 10 s for the async profile before deciding the onboarding modal is absent — previously the first navigation could happen before the profile arrived, which is how the modal's unlabeled select/number input reached the scan.
- Residual, stated plainly: scans cover the default emerald accent and only the sign-in, onboarding, shell and Payments screens. The blue/indigo/amber accent nav backgrounds and other views are not scanned yet.
- On `8bdbd70`: `npm run verify` passed (strict tsc, `eslint .`, 91 unit tests under coverage floors, Vite build, bundle drift, production smoke) and Playwright e2e passed 7 of 7 including the three axe scans. Synthetic fixtures and loopback emulators only.

## OwnerSidebar extraction on this tree, 8 December 2026 (Asia/Dhaka)

Branch `chore/phase0-verify-gate`. No push, no PR.

- First god-file split: the 147-line sidebar block in `App.tsx` (backdrop, aside, focus trap, nav, language toggle, owner block) moved verbatim into `components/OwnerSidebar.tsx` behind explicit props; the mobile focus effect keeps the same `menuClose` ref via `closeButtonRef`. `App.tsx` 1035 → 905 lines; unused `Globe`/`LogOut`/`X` imports dropped.
- On this tree: `npm run verify` passed (tsc, `eslint .`, 91 tests under coverage floors, Vite build, bundle drift, production smoke) and Playwright e2e passed 7 of 7, covering sign-in, onboarding dialog, shell + Payments scans, navigation, and the auth-gated write. Synthetic fixtures and loopback emulators only.

## Server record-helper split on `4bc4f5b`, 8 December 2026 (Asia/Dhaka)

Branch `chore/phase0-verify-gate`. Code commit `4bc4f5b`, no push, no PR.

- Second god-file split: the pure helpers at the top of `server/ledger/adminStore.ts` (id generation, fingerprinting, invoice-prefix sanitizing, integer clamping, invoice/credit-note sequence scanning, customer snapshot mapping, customer-error remapping, stock-reason mapping, sequence bases) moved to `server/ledger/recordHelpers.ts`; `adminStore.ts` 1323 → 1230 lines. Imports are the only call-site change.
- New `tests/ledger-record-helpers.test.mjs` covers the moved logic (9 tests): prefix trim/dash/cap/default, clamping and NaN, trailing-digit and CN- sequence scans with the length fallback, customer mapping incl. blank email and default history, id uniqueness, fingerprint stability vs sensitivity, stock-reason exhaustiveness, and customer-conflict remapping vs transparent rethrow. Unit suite 91 → 100 tests; measured coverage 52.78 / 78.95 / 58.26, so the floors rose from 48/74/51 to 49/76/56.
- On `4bc4f5b`: `npm run verify` passed (tsc, `eslint .`, 100 tests under the raised floors, Vite build, committed bundle drift, production smoke) and Playwright e2e passed 7 of 7.
- Emulator evidence: `tests/server-ledger.integration.mjs` passed on a fresh pinned emulator (127.0.0.1:8713, `--project_id demo-shonchoy`) in 97.0 s. The first attempt produced no evidence: `java` was absent from the shell PATH, the emulator log read `java: command not found`, and the test pipeline's `tail` masked the status. The rerun used the portable `.tools/jdk21`. Synthetic fixtures only.

## Client store-profile split on `1e76d23`, 8 December 2026 (Asia/Dhaka)

Branch `chore/phase0-verify-gate`. No push, no PR.

- Third god-file split: the pure profile/normalization helpers in `services/firestoreStore.ts` (`customerFromRecord`, `safeInt`, `safeMoney`, business-type/accent/template normalizers with their VALID_* lists, `sanitizeInvoicePrefix`, `safeVatRate`, `sanitizeTaxLabel`, `sanitizeGoogleResourceId`, `normalizeCustomerEmail`, `defaultUserProfileFields`, `mapUserProfileDoc`) moved verbatim into `services/storeProfile.ts`. `firestoreStore.ts` 1707 → 1535 lines; the db-bound helpers (`storedInvoiceSequence`, `invoiceNumberTaken`, `sha256Hex`, sequence constants) stay. Imports are the only call-site change.
- New `tests/store-profile.test.mjs` covers the moved logic (9 tests): Firestore-timestamp duck-typing and blank-field defaults in customer mapping, money/int/vat clamping, business-type/accent/template fallbacks, label and Drive-id sanitizing, strict vs lenient customer email, launch-safe profile defaults, and mapping of missing/malformed stored profiles (including strict-true-only workspace flag). Unit suite 100 → 109 tests; measured coverage 54.44 / 80.80 / 61.26, so the floors rose from 49/76/56 to 52/78/58.
- On `1e76d23`: `npm run verify` passed (tsc, `eslint .`, 109 tests under the raised floors, Vite build, no bundle drift, production smoke). Playwright e2e was not re-run: this is a non-UI extraction whose only runtime change is module boundaries, and the production smoke plus build cover it; the last e2e pass (7 of 7) remains on `4bc4f5b`'s tree. Synthetic fixtures only.

## InvoiceSheet extraction on `dd0bab6`, 8 December 2026 (Asia/Dhaka)

Branch `chore/phase0-verify-gate`. No push, no PR.

- Fourth god-file split: the printable invoice sheet in `components/modals/InvoiceDetailModal.tsx` (company header, customer block, line-item table, totals, payment/footer notes) moved verbatim to `components/invoices/InvoiceSheet.tsx` behind `locale`, `invoice`, `customerEmail`, `businessProfile` props; derived values (company name, tax label, terms, template style, address toggle) are computed inside the sheet. The modal keeps workspace actions, the email drawer and the confirm dialog; `InvoiceDetailModal.tsx` 817 → 636 lines. Handlers still derive `termsDays` for the due-date reminder.
- On `dd0bab6`: `npm run verify` passed (tsc, `eslint .`, 109 tests under the raised floors, Vite build, no bundle drift, production smoke) and Playwright e2e passed 7 of 7. The extracted sheet has no dedicated e2e yet: reaching it needs a seeded inventory + invoice, which no spec builds today; the modal still renders through the app build and the a11y scans cover the surrounding shell. Synthetic fixtures and loopback emulators only.

## All-accent WCAG sweep on `7d725b9`, 8 December 2026 (Asia/Dhaka)

Branch `chore/phase0-verify-gate`. No push, no PR.

- `e2e/a11y.spec.ts` gained a fifth scan: it signs in, opens Business & Account, then for each of the five brand accents selects it, saves the customization form, waits for the sidebar active item to carry that accent's class, and runs the WCAG A/AA scan on the Account view; the profile is restored to emerald at the end so later specs keep the default. This closes the "only the default emerald accent is scanned" gap from `8bdbd70`.
- The sweep found two real failures and one latent contrast issue. Latent: white on `amber-600` is 3.19:1, so the Amber Gold primary and nav tokens move to 700/800 like emerald. Found live on the Account view under every accent: `label` (three inputs: default VAT, payment terms, owner display name) and `select-name` (business type). All five controls now have `htmlFor`/`id` pairs (`account-business-name`, `account-business-type`, `account-owner-name`, `account-vat-rate`, `account-payment-terms`).
- On `7d725b9`: `npm run verify` passed (tsc, `eslint .`, 109 tests under coverage floors, Vite build, no bundle drift, production smoke) and Playwright e2e passed 8 of 8 including the new sweep. Residual: scans still cover only sign-in, onboarding, shell, Payments, and Account — Overview/Customers/Inventory/Analytics/Workspace and the invoice detail sheet are unscanned. Synthetic fixtures and loopback emulators only.

## Remaining-view WCAG scans on `1437eb7`, 8 December 2026 (Asia/Dhaka)

Branch `chore/phase0-verify-gate`. No push, no PR.

- The sweep now also scans Invoices, Customers, Inventory and Analytics & AI after sign-in; all four empty-state screens are clean on the first run, so no source fixes were needed. e2e is 9 tests / 9 passed. Residual: these scans see empty-state markup only — populated tables, the create/quick-sale forms, and the invoice detail sheet remain unscanned. Synthetic fixtures and loopback emulators only.

## Concurrent double-payment race on `36ac334`, 8 December 2026 (Asia/Dhaka)

Branch `chore/phase0-verify-gate`. No push, no PR.

- `tests/server-ledger.integration.mjs` now races two full `recordPayment` calls (distinct transaction ids, both equal to the invoice total) at the Admin store: exactly one must commit, the loser must surface a ledger conflict, and the shop must end with one payment, `paid: true`, `amountPaid` equal to the total, and clean invariants. This complements the existing stock race and sequential payment-retry coverage.
- Emulator evidence: with the pinned jar on 127.0.0.1:8713 (`--project_id demo-shonchoy --rules firestore.rules`), the suite passed in 134.5 s. The first run failed an assertion I wrote too narrowly — the loser returns `shonchoy/invoice-settled`, not `shonchoy/payment-exceeds-due`, because the invoice is fully paid by the winner; the test now asserts the settled code. No production code changed.
- On `36ac334`: `npm run verify` passed (tsc, `eslint .`, 109 unit tests under coverage floors, Vite build, no bundle drift, production smoke). Synthetic fixtures and loopback emulator only.

## Money property tests on `fbf572d`, 8 December 2026 (Asia/Dhaka)

Branch `chore/phase0-verify-gate`. No push, no PR.

- New `tests/money-properties.test.mjs` (8 tests, 1000 seeded samples each via an inline mulberry32 PRNG — no new dependency) asserts the canonical domain rules the client and Admin ledger share: exact poisha round-trip for whole-poisha taka, `roundTaka` idempotence and half-paisha bound, order-independent truncating `addPoisha`, subtotal as the sum of per-line poisha with `total = subtotal + vat`, VAT drift of at most one paisha after the two rounding steps, `normalizeVatRate` range/two-decimal/idempotence, clamped monotone `duePoisha`, zero line totals for non-positive or non-finite quantities, and `collectedTaka`'s amountPaid-then-legacy fallback. Unit suite 109 → 117 tests; measured coverage 54.46 / 81.28 / 61.26, so the branch floor rose 78 → 79.
- On `fbf572d`: `npm run verify` passed (tsc, `eslint .`, 117 tests under the raised floors, Vite build, no bundle drift, production smoke). Synthetic fixtures only.

## Browser write crash, quick-sale VAT conflict, and populated-flow e2e on `9bd82d3`, 8 December 2026 (Asia/Dhaka)

Branch `chore/phase0-verify-gate`. No push, no PR.

- New `e2e/invoice-detail.spec.ts` drives the real UI: sign in, add an inventory item, open Quick sale, add the item, confirm cash, save, then axe-scan the item form, the populated quick-sale dialog, and the invoice detail sheet. The shared scan moved to `e2e/axe.ts`; `a11y.spec.ts` imports it. e2e is 10 tests / 10 passed.
- The flow found two shipping bugs no prior test touched. (1) `serverLedgerEnabled()` in `services/firestoreStore.ts` read `process.env` directly; browsers have no `process`, so every flagged write — inventory create/archive among them — threw `ReferenceError: process is not defined` and the item modal surfaced it verbatim. It now treats a missing `process` as the server path, leaving the Node-only `SHONCHOY_CLIENT_LEDGER=1` branch unchanged. (2) The quick-sale dialog charged the profile VAT (5% of ৳500 = ৳525) as its `expectedTotal`, but `createSale` stores VAT 0 at launch and ignores the body rate, so the server rejected every quick sale with `shonchoy/quick-sale-total-changed`. `App.tsx` now passes `vatRate={0}` with a pointer to the server policy; the dialog shows VAT ৳0 and the sale lands.
- Two a11y fixes: the quick-sale result row's `aria-label` failed `label-content-name-mismatch` (visible SKU/stock text was not part of the name), so the button now prefixes an `sr-only` "Add" to its content name; the item form's six controls gained `htmlFor`/`id` pairs.
- On `9bd82d3`: `npm run verify` passed (tsc, `eslint .`, 117 tests under coverage floors, Vite build, no bundle drift, production smoke) and Playwright e2e passed 10 of 10. Residual: the flow leaves one paid ৳500 cash sale in the synthetic shop, which is why it runs after the Payments spec in file order; Workspace screens remain default-off and unscanned. Synthetic fixtures and loopback emulators only.

## Populated-view and Workspace WCAG scans on `396c58b`, 8 December 2026 (Asia/Dhaka)

Branch `chore/phase0-verify-gate`. No push, no PR.

- `e2e/invoice-detail.spec.ts` now re-scans the screens the flow populates: Invoices, Inventory, Payments (waiting for the all-time collections tile to show the ৳500 cash sale), Analytics & AI and Overview. New `e2e/workspace.spec.ts` signs in, enables the default-off Workspace hub from the Business & Account launch checkbox, waits for the sidebar entry, opens it, and scans all three tabs — Sheets & Drive, Docs & Reports, Gmail/Calendar/Tasks. e2e is 11 tests / 11 passed.
- The scans found label gaps on the disconnected Workspace panels, all `label`/`select-name` critical: the Docs invoice select, the Comms invoice pre-fill select plus the calendar date/time inputs and the task due date, and — pre-emptively, since these only render when connected — the Sheets link-ID input and worksheet select. Fixes are `htmlFor`/`id` pairs (`ws-doc-invoice`, `ws-email-invoice`, `ws-event-date`, `ws-event-time`, `ws-sheet-id`) and `aria-label` for the two selects that have no visible label ("Task list", "Worksheet").
- On `396c58b`: `npm run verify` passed (tsc, `eslint .`, 117 tests under coverage floors, Vite build, no bundle drift, production smoke) and Playwright e2e passed 11 of 11. Residuals: Workspace tabs are scanned only in the disconnected state — connected Sheets/Docs/Gmail/Calendar/Tasks flows and the Drive backup-inspector modal are unscanned; live Google APIs are out of scope for loopback evidence. Synthetic fixtures and loopback emulators only.

## Sheet-import split on `e2807aa` and populated Customers scan on `2a03950`, 9 December 2026 (Asia/Dhaka)

Branch `chore/phase0-verify-gate`. No push, no PR.

- Fifth god-file split: `importInventoryItemsBatch`/`importCustomersBatch` moved verbatim to `services/importBatches.ts` and `serverLedgerEnabled` to `services/ledgerMode.ts`; `App.tsx` imports the batches from the new module. `services/firestoreStore.ts` 1540 → 1317 lines. First `npm run verify` attempt failed with one unreproduced unit assertion (expected `undefined`); four consecutive re-runs passed — the timestamp lines up with the system date rolling from 08 to 09 December, and several suites have date-dependent branches, so it is recorded as a one-off, not a green run replaced by a rerun: the gate passed again afterwards on the same tree.
- The populated-scan sweep now also drives Customers: the quick-sale flow opens Add Customer, fills name/phone, scans the form, saves, and scans the populated table. The scan caught a real populated-only defect: zero balances in `components/CustomersView.tsx` rendered with `text-slate-400` (~2.8:1 on white); both zero-value ternaries now use `text-slate-500`. The customer form fields also gained `htmlFor`/`id` pairs (`cust-name`, `cust-phone`, `cust-email`, `cust-address`, `cust-address-note`).
- On `e2807aa` + `2a03950`: `npm run verify` passed (tsc, `eslint .`, 117 tests under coverage floors — measured 55.68/81.28/62.58, Vite build, no bundle drift, production smoke) and Playwright e2e passed 11 of 11. Residuals unchanged: Workspace tabs scanned disconnected only; connected Google flows and the backup-inspector modal remain unscanned; the unit-suite one-off above is not explained by a failing test name because the reporter output was truncated before capture. Synthetic fixtures and loopback emulators only.

## Bengali-locale WCAG sweep on `315b061`, 9 December 2026 (Asia/Dhaka)

Branch `chore/phase0-verify-gate`. No push, no PR.

- `e2e/a11y.spec.ts` gained a sixth scan: sign in, skip onboarding, switch the sidebar language to বাংলা, then axe-scan Overview plus the Invoices, Customers, Inventory and Analytics & AI views with Bengali navigation labels. Locale lives in `localStorage`, which Playwright scopes per test context, so no restore step is needed and later English specs are unaffected.
- All scans were clean on the first run — no source fixes needed, but the second locale is now covered. e2e is 12 tests / 12 passed; `npm run verify` passed (117 unit tests under coverage floors, Vite build, no bundle drift, production smoke). The auth emulator logs a nonzero exit during teardown after the suite passes, which is the documented Windows shutdown behavior, not a test failure. Residuals unchanged: connected Workspace panels and the Drive backup-inspector modal remain unscanned (need live Google tokens); no manual screen-reader pass exists for either locale. Synthetic fixtures and loopback emulators only.

## Store and ledger splits on `874ea77`, `0fa0df0`, `66a1cb9`, 9 December 2026 (Asia/Dhaka)

Branch `chore/phase0-verify-gate`. No push, no PR.

- `874ea77` — inventory and customer create/update/delete moved verbatim to `services/entityWrites.ts`; App imports them there. `firestoreStore.ts` 1540 → 1025 at that point.
- `0fa0df0` — invoice writes (`createInvoiceAtomic`, `cancelInvoiceAtomic`, `deleteInvoiceWithoutPayments`, `recordPaymentAtomic`) plus the invoice-numbering helpers moved to `services/invoiceWrites.ts`; `firestoreStore.ts` is now 439 lines (profile bootstrap, live subscription, profile updates). Tests import the new module (`store.test.mjs`, `day-end-report.test.mjs`) and the money-guards hook now stubs `./firebase` for both store modules.
- `66a1cb9` — `createSale` moved to `server/ledger/sale.ts` and the shared transaction helpers (`writeMovement`, `seedOpeningIfNeeded`, `itemHasMovement`, `writeAudit`, `requireOwnerDoc`, `checkKeyReplay`) to `server/ledger/txHelpers.ts`; `createAdminLedgerStore` delegates. `INVOICE_SEQUENCE_MAX` joined the base constant in `recordHelpers.ts`. `adminStore.ts` 1230 → 737 lines. The committed `api/index.js` bundle was regenerated; the drift check passes on the committed tree.
- One defect found and fixed during the split: the new modules first imported `./firebase.ts` with an extension, which bypassed the unit tests' `./firebase` stub hook and loaded the real module (TypeScript enum is unsupported in Node strip-only mode). Both modules now import `./firebase` like the store did.
- Evidence on the final tree: `npm run verify` passed (tsc, `eslint .`, 117/117 unit tests under coverage floors, Vite build, regenerated API bundle with no drift, production smoke); Playwright e2e 12/12; each of nine emulator suites ran on a fresh pinned emulator at 127.0.0.1:8713 with `--project_id demo-shonchoy --rules firestore.rules` and exited 0 — invoice-numbering, server-ledger, money-guards, collections-server, day-end-server, invoice-counter-recovery, invoice-form-sequence, pilot-gates, day-end-report. Not re-run here: owner-ledger, rate-limit, rules-deny, auth-token (no code in their paths changed; recorded as residual). Synthetic fixtures and loopback emulators only.

## Remaining adminStore split and full emulator rerun on `82d4c49`, 9 December 2026 (Asia/Dhaka)

Branch `chore/phase0-verify-gate`. No push, no PR.

- `82d4c49` — `recordPayment`, `cancelInvoice` and `adjustStock` moved verbatim to `server/ledger/payment.ts`, `server/ledger/cancel.ts` and `server/ledger/stock.ts` (the `sale.ts` pattern); `createAdminLedgerStore` delegates to them. `adminStore.ts` 737 → 293 lines (createItem, archiveItem, archiveCustomer, dayEnd, collections, archiveEntity, page walker). `api/index.js` was regenerated and committed in the same commit.
- On `82d4c49` (committed tree): `npm run verify` passed — tsc, `eslint .`, 117/117 unit tests under coverage floors, Vite build, API bundle drift check with no drift, production smoke. Playwright e2e passed 12 of 12.
- All 13 emulator integration files were re-run, each against a freshly started pinned jar (`cloud-firestore-emulator-v1.19.8.jar`, sha256 `9d43599e…3382d`, portable `.tools/jdk21`) at 127.0.0.1:8713 with `--project_id demo-shonchoy --rules firestore.rules`; the auth-token suite also used the Auth emulator on 9099 with a warm-up sign-up. 12 passed: owner-ledger 14.7 s, invoice-numbering 9.6 s, invoice-form-sequence 6.8 s, invoice-counter-recovery 10.6 s, day-end-report 6.2 s, day-end-server 7.1 s, collections-server 7.5 s, pilot-gates 36.1 s, money-guards 7.1 s, rate-limit 5.5 s, rules-deny 6.5 s, auth-token 15.6 s. This closes the four suites recorded as not re-run on `66a1cb9`.
- `server-ledger` failed on the first two fresh-jar attempts (43.4 s, 48.4 s) with the documented Windows emulator-internal `INVALID_ARGUMENT: Transaction is invalid or closed` from a query read at `server/ledger/sale.ts:146` after a "Transaction lock timeout" storm (42 warnings in the emulator log), then passed on the third fresh-jar attempt in 97.7 s with 136 lock-timeout warnings and no product assertion failing. The failing path was byte-identical: `sale.ts`/`txHelpers.ts` have no diff since `66a1cb9` (where the same suite passed) and the test file is unchanged since `36ac334`. No test, harness or retry change was made; ubuntu CI remains the authoritative run for this suite.
- Housekeeping: a leftover pinned emulator from an earlier run (PID 22024, same jar/port/project) was stopped before the matrix. Synthetic fixtures and loopback emulators only.

## Enforced bundle budget on `6d074f6`, 9 December 2026 (Asia/Dhaka)

Branch `chore/phase0-verify-gate`. No push, no PR.

- The 550 kB per-chunk limit existed only as Vite's `chunkSizeWarningLimit`, a warning that never failed the build. New `scripts/check-bundle-budget.mjs` reads the built `dist/assets/*.js`, prints every chunk size, and exits 1 if any chunk exceeds 550,000 bytes (and if the directory or its JS chunks are missing). `scripts/verify.mjs` runs it immediately after the Vite build.
- Recheck on HEAD: 10 JS chunks — firebase-firestore 509.47 kB, charts 462.45, entry 297.24, react 223.67, firebase-auth 116.83, firebase 97.23, lazy WorkspaceView 63.63, AccountView 23.85, AnalyticsView 9.13, file-spreadsheet 0.60. All within budget; WorkspaceView stays a separate lazy chunk, and the entry grew only 295 → 297 kB after the store/ledger splits.
- On `6d074f6`: `npm run verify` passed (tsc, `eslint .`, 117/117 unit tests under coverage floors, Vite build, new bundle-budget step, API bundle with no drift, production smoke). No product code changed, so Playwright e2e was not re-run for this commit — it last passed 12/12 on `82d4c49`, whose client bundle is unchanged by this commit. Synthetic fixtures and loopback emulators only.

## Connected Workspace WCAG scans on `317b502`, 9 December 2026 (Asia/Dhaka)

Branch `chore/phase0-verify-gate`. No push, no PR.

- New `e2e/workspace-connected.spec.ts` closes the parked connected-state gap without live Google credentials. The Auth emulator's reauth popup yields a fake OAuth access token, so the panels enter the connected state; Playwright routes intercept `www.googleapis.com` (Drive list, backup media download, Calendar events), `sheets.googleapis.com` (metadata and tab values), `tasks.googleapis.com` (lists and tasks), and stub `docs`/`gmail` with synthetic JSON. No live account, token or merchant data is involved.
- The spec links a synthetic spreadsheet (`LEDGERSHEET01`), previews one inventory row from synthetic tab values, opens the Drive backup inspector for a synthetic backup JSON, and scans five surfaces: connected sheets & drive, sheets with preview rows, the backup inspector modal, connected docs, and connected comms (synthetic calendar event and follow-up task). All five scans were clean on the first run — no product or markup changes were needed.
- On `317b502`: Playwright e2e passed 13 of 13 (the new spec 19.0 s) and `npm run verify` passed (tsc, `eslint .` covering the new spec, 117/117 unit tests under coverage floors, Vite build, bundle budget, API bundle with no drift, production smoke). Residual narrowed: connected Workspace flows are scanned against mocked API payloads only — a live-Google smoke and the manual screen-reader pass remain open. Synthetic fixtures and loopback emulators only.

## Report rate limit fix on `b40d66c`, 9 December 2026 (Asia/Dhaka)

Branch `fix/report-rate-limit` (base `stack/11-budget-connected` at `220d92a`). No push at write time.

- Security audit of the whole stack diff found one medium: `/api/v1/ledger/reports/day-end` and `/api/v1/ledger/reports/collections` were the only mounted ledger routes without a per-owner limiter, yet both walk the owner's full invoice/payment history. A single authenticated session could drive repeated full scans.
- `b40d66c` adds `report: perOwner(60_000, 60, 'report', 'fail-open')` in `server/app.ts` and mounts `...gate(limiters.report)` on both GETs in `server/ledger/routes.ts`, so they share one bucket (60/min, fail-open like the write routes). `api/index.js` was regenerated and committed; the drift check passes.
- `tests/auth-token.integration.mjs` gained "report endpoints share a per-owner rate limit": 60 allowed collections calls, then day-end is refused with 429 `shonchoy/rate-limited` and a `Retry-After` header.
- Evidence on `b40d66c`: `npm run verify` passed (tsc, `eslint .`, 117/117 unit tests under coverage floors, Vite build, bundle budget 509.47 kB, API bundle with no drift, production smoke). Auth-token suite ran on a freshly started pinned jar at 127.0.0.1:8713 (`--project_id demo-shonchoy --rules firestore.rules`) plus the firebase-tools 15.38.1 Auth emulator on 9099: 2/2 tests passed in 9.3 s, including the new limiter test.
- Recorded but not fixed (low): the client's 10 s timeout copy says "Not recorded yet. Nothing was saved" while a committed write may surface as 409 on retry (`services/ledgerApi.ts`, cancel in `services/invoiceWrites.ts:439` / `App.tsx:373`); sale/cancel transactions read owner invoice prefixes without bounds (`server/ledger/sale.ts`, `server/ledger/cancel.ts`). Synthetic fixtures and loopback emulators only.

## Cancel retry and honest timeout copy on `7303b16`, 9 December 2026 (Asia/Dhaka)

Branch `fix/cancel-retry` (base `fix/report-rate-limit` at `381402d`, PR #70). No push at write time.

- Second LOW finding from the stack audit: the 10 s timeout path said "Not recorded yet. Nothing was saved" even though the request may have committed, and retrying a cancel minted a fresh request id, so the retry hit the server's `shonchoy/invoice-cancelled` 409. The user saw a failure message for a cancel that had actually succeeded, and a stale banner after any later success.
- `7303b16`: the `shonchoy/server-unavailable` copy (EN + BN, `services/ledgerErrors.ts` and the `ledgerApi.ts` fallback) now says the request could not be confirmed and that retrying is safe. `isCancelEndState` classifies `shonchoy/invoice-cancelled`; `handleCancelInvoice` treats it as the reached end state (clears the banner instead of showing an error) and clears stale banners on success. The server already dedupes cancels by request id and payload hash; the retry path relies on the already-cancelled end state rather than replay because the client still mints a new id per attempt (recorded residual).
- Tests: new `tests/ledger-errors.test.mjs` (honest copy both locales, end-state classification); `quick-sale-phone.test.mjs` and its 390px fixture updated to the new copy; new `e2e/invoice-cancel.spec.ts` — paid quick sale at a unique price, cancel from the Invoices row, row moves to cancelled with no action and no alert, Payments shows refunded `−৳321` and net `৳0`.
- Evidence on `7303b16`: `tsc --noEmit` and `eslint .` clean; targeted unit files 4/4; full `npm run verify` passed (117 unit tests under coverage floors, build, bundle budget, no drift, smoke); full Playwright suite 14/14 including the new spec (16.1 s). Windows 10.0.26300, Node 24.22.1, Asia/Dhaka.
- Still open (low): unbounded owner reads inside sale/cancel transactions; cancellation request ids are per attempt, so replay protection is not exercised on retry. Synthetic fixtures and loopback emulators only.

## Unbounded-read finding disposition, 9 December 2026 (Asia/Dhaka)

Branch `fix/cancel-retry`. No product code change in this entry.

- Investigated the last LOW audit finding (owner-wide scans inside sale/cancel transactions at `server/ledger/sale.ts` and `server/ledger/cancel.ts`). The sale scan is deliberate: it picks the next invoice number when the per-shop counter is absent or behind, and `tests/invoice-counter-recovery.integration.mjs` pins that recovery ("a counter behind the ledger skips numbers that already exist": 1001–1003 with counter 1 must yield 1004). Gating the scan on the counter path would regress it.
- Quota check (Cloud Firestore Native, "Writes and transactions"): standard-edition transactions are bounded by a 10 MiB request size, a 270 s time limit, a 60 s idle expiry and a 20 s lock deadline; no 500-document read cap is documented. The scan is therefore a latency/cost issue for large histories, not a correctness cliff.
- A bounded redesign needs a schema/product decision (index documents per number, zero-padded numbers for range queries, or a candidate lookup with a lag loop). Recorded as open/low instead of changing money-critical numbering ad hoc.

## CI emulator flake on ubuntu, 9 December 2026 (Asia/Dhaka)

Branch `fix/cancel-retry`, head `481a78e` (docs only).

- Run `48193473894` (emulator job): `pilot-gates` ("shop isolation, ledger recovery and concurrent payment retries") and `invoice-counter-recovery` ("concurrent first sales on a ledger that predates the counter do not collide") both aborted with emulator-internal `3 INVALID_ARGUMENT: Transaction is invalid or closed`. The parallel run on the same commit (`48193467265`) passed the same job, and the failing job passed on `gh run rerun --failed` (3m22s). This is the transaction-flake previously seen only on Windows, now observed on ubuntu; no product assertion failed and no test, harness or retry was changed.
