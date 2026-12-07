# Shonchoy pilot readiness

**Decision: synthetic records only.** One owner, one shop, one stock pool. Verified source and test results are not deployment approval.

## Evidence snapshot

8 December 2026, Asia/Dhaka (early morning) / 7 December 2026 UTC evening.

**B9 tip:** [`f4d08484a10bcc3e132153bbc9bf9fc74df6818b`](https://github.com/FahadIbrahim93/Shonchoy/commit/f4d08484a10bcc3e132153bbc9bf9fc74df6818b) — docs tip `#43` on ledger product [`cd1bbef`](https://github.com/FahadIbrahim93/Shonchoy/commit/cd1bbef) (server ledger B-1/B-2, rules lockdown in repo, credit-note cancel, N1/N2/N3/B5/B10, follow-ups #42). Tip Actions CI [47883459859](https://github.com/FahadIbrahim93/Shonchoy/actions/runs/47883459859) **success**. Local Node **v24.23.0**, Java **21**, loopback Firestore emulator **v1.19.8** (SHA-256 `9d43599ed6151199e8d604dc87fac51218e49e5f3a48519b1ae560bbe5e3382d`), synthetic fixtures / `demo-shonchoy` only. Engineering scorecard re-score ~**7.4/10** ([SCORECARD_TO_NINE.md](SCORECARD_TO_NINE.md)); session critique [SESSION_EVAL_2026-12-07.md](SESSION_EVAL_2026-12-07.md). **Gate 5 (hosted rehearsal) is still unverified. Repo rules are not a hosted rules deploy.**

| Gate | Evidence | Still open |
| --- | --- | --- |
| Install, build, runtime | Exact tip `npm ci` + `npm run verify` **pass** (typecheck, rules lint, **76/76** unit tests, Vite build, production smoke). Tip CI green. Entry JS gzip ≈133 kB after N2. | No hosted runtime or authenticated end-to-end proof (C0/C3). |
| Stock and payments | Fresh-emulator CI **19/19** across 10 files (includes pilot gate 1–2, money-guards, server-ledger, rate-limit, rules-deny). Auth-emulator script **1/1**. Cancel = credit note + restock on `main`. | Hosted rules still pre-deploy. |
| Fresh shop and data ownership | Synthetic owner fixtures; Admin-repointed emulator harness; pilot gate 3 + owner isolation in emulator CI on this tip. | Real Google identity and file boundaries with two authorized staging accounts are unverified. |
| Recovery and day-end | Pilot gate 4 export/restore + day-end / counter-recovery suites green on this tip; operator guide cancel/server-down/TTL (B10). | No hosted Drive-to-Firestore restore. No Safari, full accessibility, or real-device performance sign-off. |
| Hosted pilot | **C0 FAIL** on READY deploys of PR #50: `/api/health` 500 `FUNCTION_INVOCATION_FAILED`. Runtime logs: missing `/var/task/server/app.ts` (API packaging). Separately, first deploy built production marker when staging Preview env was incomplete. B5 prod Admin loader remains **code-only**. [Workspace #15](https://github.com/FahadIbrahim93/Shonchoy/pull/15) unused draft. | Land API bundle fix + keep staging Preview env; Fahad C1 + two test Google owners; C3–C5. |

### Gate 5 prep — checklist / smoke template (not a hosted pass)

Checklist: [GATE5_CHECKLIST.md](GATE5_CHECKLIST.md). Evidence blank: [archive/GATE5_EVIDENCE_TEMPLATE.md](archive/GATE5_EVIDENCE_TEMPLATE.md). Unauthenticated preview smoke: `STAGING_BASE_URL=… npm run smoke:staging`.

### Gate 5 / C0 unauthenticated smoke — 7 Dec 2026 UTC · SHA `920621a` · **FAIL (not Gate 5 pass)**

| Field | Value |
| --- | --- |
| Candidate SHA | [`920621a6c46c7eff5a314e89a0530aaeb7c06319`](https://github.com/FahadIbrahim93/Shonchoy/commit/920621a6c46c7eff5a314e89a0530aaeb7c06319) (PR [#50](https://github.com/FahadIbrahim93/Shonchoy/pull/50)) |
| Deployment | `dpl_mX4s7R5ZaGdW3oWfqznTk1pdpznx` · state **READY** · project `shonchoy-staging` · Vercel target labeled **production** on that project · git source |
| Preview URL | `https://shonchoy-staging-git-cursor-878570-hopetheorybd-2156s-projects.vercel.app` |
| Alias | `https://shonchoy-staging.vercel.app` |
| Command | `STAGING_BASE_URL=<preview> npm run smoke:staging` |
| Outcome | **FAIL** — `/api/health` → **500** `FUNCTION_INVOCATION_FAILED` (same on project alias). Direct `*.vercel.app` deployment host → **302** Vercel Authentication (smoke treats as BLOCKED when anonymous). |
| Root cause (logs) | `ERR_MODULE_NOT_FOUND: Cannot find module '/var/task/server/app.ts' imported from /var/task/api/index.js` on `nodejs26.x`. Packaging, not only Firebase env. |
| Build observation | First READY deploy emitted **production** marker (staging env incomplete). A later READY deploy can emit the **staging** marker once Preview env is set and still 500 until the API bundle fix ships. |
| Not claimed | Google sign-in, owner A→B, Quick Sale, restore, server-down, C1 rules deploy, Gate 5 PASS |

| Waiting on | Exact blocker |
| --- | --- |
| Antigravity / A4 | Staging Firebase console finish (Google sign-in, authorized domain, public web config out-of-band) |
| Antigravity / C0 | Keep Preview env: `SHONCHOY_FIREBASE_TARGET=staging`, staging project/database/client config, `SHONCHOY_STAGING_ADMIN_CREDENTIALS_JSON` (runtime Sensitive). Redeploy after API bundle fix lands; confirm Node **24.x**. Confirm whether Git deploy to this project’s Production target is intentional vs Preview-only policy. |
| Antigravity / C2 | Protected preview that serves Express JSON health after packaging + env |
| Fahad / C1 | Deploy `firestore.rules` + `firestore.indexes.json` to **staging only** + TTL; never production |
| Fahad / C3–C5 | Two synthetic Google owners; Quick Sale / restore / server-down; sign-off |

No Gate 5 PASS row until the template is filled for a green hosted SHA and Fahad signs. Do not infer hosted Google or restore from B9 loopback results.

### B9 — Gates 2–4 evidence on tip `f4d0848` (8 December 2026 Asia/Dhaka)

Retest lines: date · SHA · environment · command · pass/fail · remaining gap. Synthetic owners / loopback Firebase only. No hosted claim.

**Environment.** Node v24.23.0, OpenJDK 21.0.13, Firestore emulator jar `cloud-firestore-emulator-v1.19.8` (checksum verified), `FIRESTORE_EMULATOR_HOST=127.0.0.1:8713`, Auth emulator `127.0.0.1:9099` for the Auth script, project `demo-shonchoy`. No cloud credential set for these runs. Metadata GCE lookups timed out without connecting to hosted Firestore.

| Check | Command / link | Outcome |
| --- | --- | --- |
| Install | `npm ci` | **pass** (515 packages; 0 vulnerabilities via `npm audit --omit=dev`) |
| Verify (gate 1 machine path) | `npm run verify` | **pass** — `tsc`, rules lint, **76/76** unit tests, Vite build, production smoke (`/`, deep link, `/api/health`, restore/ledger auth reject) |
| Fresh-emulator CI (gates 1–4 + money/server/rules) | `FIRESTORE_EMULATOR_HOST=127.0.0.1:8713 bash scripts/test-firestore-ci.sh "$jar" "$logs"` | **pass** — **19/19** tests, **10** files, fresh emulator per file |
| Auth-emulator ledger tokens | `FIRESTORE_EMULATOR_HOST=127.0.0.1:8713 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 bash scripts/test-auth-ci.sh "$jar" "$auth_logs"` | **pass** — **1/1** (valid sale; missing/forged/wrong-project → 401/403; cross-owner not-found) |
| Tip Actions CI | [47883459859](https://github.com/FahadIbrahim93/Shonchoy/actions/runs/47883459859) on `f4d0848` | **success** |

**Pilot gate outcomes inside the fresh-emulator run** (`tests/pilot-gates.integration.mjs`):

1. **Gate 1 (stock race)** · **pass** · two sessions selling 4 of 5 units commit exactly one sale.
2. **Gate 2 (payments / reports)** · **pass** · BDT 1,000 invoice, 400 + retry + 600; existing reports agree.
3. **Gate 3 (fresh shop / isolation)** · **pass** · fresh shops start empty and cannot reach each other.
4. **Gate 4 (export / restore)** · **pass (loopback only)** · export, restore into a separate empty shop, reconcile, then sell again. **Not** hosted Drive-to-Firestore.

**Also green in the same CI launcher:** owner-ledger, invoice-numbering, invoice-form-sequence, invoice-counter-recovery (6), day-end-report, money-guards, server-ledger, rate-limit, rules-deny (2).

**Unresolved / not claimed.** Gate 5 hosted rehearsal; staging rules/indexes deploy (C1); Vercel preview (C0); real Google accounts; Safari / a11y / device perf. Expected `PERMISSION_DENIED` lines appear in emulator logs where deny-rule tests exercise client writes — not failures.

### Earlier snapshot (7 December 2026) — historical

Product tip then cited [`cd1bbef`](https://github.com/FahadIbrahim93/Shonchoy/commit/cd1bbef) with post-merge CI [47876190223](https://github.com/FahadIbrahim93/Shonchoy/actions/runs/47876190223) and local `npm test` **76/76**. Prefer the B9 tip above for current exact-SHA claims; ledger product under the tip remains `cd1bbef`.

### Earlier snapshot (5 December 2026) — historical

Product baseline then: [`d4503d1`](https://github.com/FahadIbrahim93/Shonchoy/commit/d4503d198b696b01bcd95393b3567084bc7298dc). [Post-merge CI](https://github.com/FahadIbrahim93/Shonchoy/actions/runs/47523832126) passed. That tip cited **32** unit tests (stale vs later counts). Prefer the B9 tip above for current claims.

## Decision log

- Keep Firebase; a database migration is out of scope. Do not change production rules, indexes, or configuration to make tests pass.
- Google sign-in is already separate from the optional Workspace connection on `main`, but that connection still requests six scopes. The narrower Drive/Sheets-only change in draft #15 is **not** part of `main`, is currently unused, and stays unmerged. The isolated hosted-staging guard that used to be bundled with it landed separately as #25.
- Keep Workspace connections and the AI advisor unused for the initial synthetic session unless separately authorized and verified. Do not promise live recovery until the hosted test passes.
- The older [invoice browser PR #11](https://github.com/FahadIbrahim93/Shonchoy/pull/11) is historical evidence on `f45601f`: two form submissions got consecutive invoice numbers; a duplicate submission produced one invoice. Current repeatable coverage is `tests/invoice-form-sequence.integration.mjs` and the exact current CI above. No historical browser result is used as hosted sign-off.

[Historical evidence through 5 Dec](archive/PILOT_EVIDENCE_2026-12-05.md) preserves old revisions and observations, including the pre-day-end failures. For the next run, use the [hosted release runbook](HOSTED_RELEASE.md). Record local, CI, and hosted results separately, each with an exact SHA and links.
