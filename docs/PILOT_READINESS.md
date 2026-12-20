# Shonchoy pilot readiness

**Decision: synthetic records only.** One owner, one shop, one stock pool. Verified source and test results are not deployment approval.

## Current environment audit — 11 December 2026

**Candidate repository SHA:** `a448e3d548de082b2922cb5844a41ccafcb958d1` (main after PRs #75, #77, and #76). This is not a hosted deployment SHA.

**Vercel staging project inspection (read-only):**

- Project: `shonchoy-staging`; project is not marked live; Vercel Authentication / SSO protection is enabled for preview and production targets of this staging project.
- Project Node.js version: **26.x**. Repository `package.json` engine: **24.x**. This mismatch must be resolved before a reproducible staging rehearsal; no Vercel setting was changed.
- Latest observed Preview deployment associated with `main`: commit `2d57ec1`, which is behind the current candidate. The staging project's latest production-target deployment is on branch `cursor/gate5-checklist-evidence-16fd` at `920621a`; “production” here is the target inside the separate `shonchoy-staging` project, not the Shonchoy production project.
- Environment variable records exist for `SHONCHOY_FIREBASE_TARGET`, `SHONCHOY_STAGING_PROJECT_ID`, `SHONCHOY_STAGING_DATABASE_ID`, `SHONCHOY_STAGING_CLIENT_CONFIG`, and `SHONCHOY_STAGING_ADMIN_CREDENTIALS_JSON` on the staging project's Preview/Production targets. Secret values were not decrypted or inspected; record presence does not prove values are correct.
- The smoke script requires `STAGING_BASE_URL` and, because SSO is enabled, an authorized Vercel session, share token, or approved bypass header/value. No share token or bypass was available in this run, so **no current staging smoke was attempted**. No deployment, environment variable, secret, Firebase rule, index, TTL, or hosted data was changed.

**Current Gate 5 status: BLOCKED / owner action.** Before C3, the owner must: (1) align Vercel Node to 24.x or explicitly approve changing the repository engine after compatibility review; (2) create a fresh Preview from the exact approved candidate SHA; (3) arrange protected-preview access without putting tokens in git/chat; (4) deploy rules/indexes/TTL to the isolated staging Firebase project only; and (5) run the two-owner, Quick Sale, installment, cancellation, restore, and server-down rehearsal with synthetic accounts. Production remains untouched.

Do not reuse the 7 December C0 URL or claim its health result validates the current candidate. The dated evidence below is retained as historical evidence only.

---

## Evidence snapshot

8 December 2026, Asia/Dhaka (early morning) / 7 December 2026 UTC evening.

**B9 tip:** [`f4d08484a10bcc3e132153bbc9bf9fc74df6818b`](https://github.com/FahadIbrahim93/Shonchoy/commit/f4d08484a10bcc3e132153bbc9bf9fc74df6818b) — docs tip `#43` on ledger product [`cd1bbef`](https://github.com/FahadIbrahim93/Shonchoy/commit/cd1bbef) (server ledger B-1/B-2, rules lockdown in repo, credit-note cancel, N1/N2/N3/B5/B10, follow-ups #42). Tip Actions CI [47883459859](https://github.com/FahadIbrahim93/Shonchoy/actions/runs/47883459859) **success**. Local Node **v24.23.0**, Java **21**, loopback Firestore emulator **v1.19.8** (SHA-256 `9d43599ed6151199e8d604dc87fac51218e49e5f3a48519b1ae560bbe5e3382d`), synthetic fixtures / `demo-shonchoy` only. Engineering scorecard re-score ~**7.4/10** ([SCORECARD_TO_NINE.md](SCORECARD_TO_NINE.md)); session critique [SESSION_EVAL_2026-12-07.md](SESSION_EVAL_2026-12-07.md). **Gate 5 (hosted rehearsal) is still unverified overall** — C0 `/api/health` is green on tip `c7cda17` / `dpl_44giZSih…` (see below); C1–C5 remain open. Repo rules are not a hosted rules deploy.

| Gate | Evidence | Still open |
| --- | --- | --- |
| Install, build, runtime | Exact tip `npm ci` + `npm run verify` **pass** (typecheck, rules lint, **76/76** unit tests, Vite build, production smoke). Tip CI green. Entry JS gzip ≈133 kB after N2. | No hosted runtime or authenticated end-to-end proof (C0/C3). |
| Stock and payments | Fresh-emulator CI **19/19** across 10 files (includes pilot gate 1–2, money-guards, server-ledger, rate-limit, rules-deny). Auth-emulator script **1/1**. Cancel = credit note + restock on `main`. | Hosted rules still pre-deploy. |
| Fresh shop and data ownership | Synthetic owner fixtures; Admin-repointed emulator harness; pilot gate 3 + owner isolation in emulator CI on this tip. | Real Google identity and file boundaries with two authorized staging accounts are unverified. |
| Recovery and day-end | Pilot gate 4 export/restore + day-end / counter-recovery suites green on this tip; operator guide cancel/server-down/TTL (B10). | No hosted Drive-to-Firestore restore. No Safari, full accessibility, or real-device performance sign-off. |
| Hosted pilot | **C0 health green** on tip [`c7cda17`](https://github.com/FahadIbrahim93/Shonchoy/commit/c7cda173e3758f359c9c9f9cbc8f681efabec1b2) deploy `dpl_44giZSihbS8Z82Cw49swGTUpksiL` (preview, not prod): `/api/health` **200** `{ok:true}`; unauth restore/ledger **401**. Packaging trail #50+#52+#53. B5 prod Admin loader remains **code-only**. [Workspace #15](https://github.com/FahadIbrahim93/Shonchoy/pull/15) unused draft. | **Not** Gate 5 PASS. Fahad C1 rules/indexes+TTL; C3 Google/Quick Sale/restore/server-down; C5 sign-off. |

### Gate 5 prep — checklist / smoke template (not a hosted pass)

Checklist: [GATE5_CHECKLIST.md](GATE5_CHECKLIST.md). Evidence blank: [archive/GATE5_EVIDENCE_TEMPLATE.md](archive/GATE5_EVIDENCE_TEMPLATE.md). Unauthenticated preview smoke: `STAGING_BASE_URL=… npm run smoke:staging`.

### Gate 5 / C0 unauthenticated smoke — 7 Dec 2026 UTC · SHA `c7cda17` · **PASS (C0 only; not Gate 5 pass)**

| Field | Value |
| --- | --- |
| Candidate SHA | [`c7cda173e3758f359c9c9f9cbc8f681efabec1b2`](https://github.com/FahadIbrahim93/Shonchoy/commit/c7cda173e3758f359c9c9f9cbc8f681efabec1b2) (`main` after [#50](https://github.com/FahadIbrahim93/Shonchoy/pull/50)+[#52](https://github.com/FahadIbrahim93/Shonchoy/pull/52)+[#53](https://github.com/FahadIbrahim93/Shonchoy/pull/53)) |
| Deployment | `dpl_44giZSihbS8Z82Cw49swGTUpksiL` · state **READY** · project `shonchoy-staging` · Vercel target **preview** (`null`, **no prod**) |
| Preview URL | `https://shonchoy-staging-3d9dfyfqm-hopetheorybd-2156s-projects.vercel.app` |
| Alias | `https://shonchoy-staging.vercel.app` (may lag tip; use deployment URL for evidence) |
| Environment | Manual Preview deploy; same staging Firebase Preview env as prior; Vercel Authentication on host |
| Outcome | **PASS (C0)** — `/api/health` **200** `{"ok":true}`; Express `X-Frame-Options: DENY` + CSP report-only on health; SPA `/` + `/invoices` **200** + `#root`; unauthenticated restore + ledger sale → **401** |
| Packaging trail | #50 bundle `api/entry.ts`→`api/index.js`; #52 commit bundle for `functions` match; #53 `jose@4.15.9` override (fixed `ERR_REQUIRE_ESM` from `jwks-rsa`) |
| Not claimed | Google sign-in, owner A→B, Quick Sale, restore, server-down, C1 rules deploy, Gate 5 PASS |

#### Gate 5 evidence rows (filled for agentable C0; Fahad rows remain open)

| # | Check | Result | Notes / remaining gap |
| --- | --- | --- | --- |
| 0a | A4 staging Firebase configured | BLOCKED / confirm | Env present enough for health (Admin loads); Fahad/Antigravity still confirm Google sign-in + authorized domain out-of-band |
| 0b | C0 Preview env + `/api/health` + unauth 401 | **PASS** | Tip deploy above |
| 0c | C1 staging rules + indexes + TTL | BLOCKED | Fahad only; production untouched |
| 0d | C2 protected preview of candidate SHA | **PASS** | Tip URL behind Vercel Authentication; SHA `c7cda17…` |
| 1 | Entrypoint / deep link / health / unauth 401 | **PASS** (agent) | Same as C0 smoke; browser deep-link UX still Fahad for C3 |
| 2 | Google sign-in (identity only) | BLOCKED | Needs two Fahad-authorized synthetic Google accounts |
| 3 | Owner A → sign out → owner B isolation | BLOCKED | Fahad |
| 4 | Quick Sale reconcile | BLOCKED | Fahad |
| 5 | Partial receipt + dues | BLOCKED | Fahad |
| 6 | Credit-note cancel | BLOCKED | Fahad |
| 7 | Full restore | BLOCKED | Fahad |
| 8 | Server-down drill | BLOCKED | Fahad |
| 9 | CSP report-only | **PASS** (agent, API) | Observed on `/api/health`; do not flip to enforce until sign-in verified |
| 10 | Rollback plan written | BLOCKED | Fahad names rollback owner; prior artifact retained |

**Overall Gate 5:** BLOCKED (C0 green; C1/C3–C5 open)  
**Fahad sign-off:** _not signed_  
**Unresolved:** C1 rules/indexes+TTL; C3 rows 2–8; rollback owner; A4 console confirm  
**Not claimed:** production deploy; real shop data; Safari / a11y / device perf

### Fahad-only remaining steps (plain list)

**Full copy-paste checklist:** [GATE5_FAHAD_CHECKLIST.md](GATE5_FAHAD_CHECKLIST.md).

1. **C1 — staging rules/indexes:** Approve and run deploy of `firestore.rules` + `firestore.indexes.json` from tip SHA to the **isolated staging** Firebase project only; set `rateLimits.expiresAt` TTL in console; never touch production.
2. **A4 confirm:** Google sign-in enabled; authorized domain includes the staging Vercel host; keep service-account JSON out of chat/git.
3. **Two synthetic Google owners:** Create/authorize two test Google accounts for staging only (no real merchant shops).
4. **Vercel access:** Decide SSO vs protection-bypass for the rehearsal (bypass value never committed).
5. **C3 browser rehearsal** on tip URL / SHA above (prefer a Preview redeploy of `main` tip `dbc71e3` so Bangla #48 is on the host): identity Google sign-in → A→B isolation → Quick Sale → partial receipt → credit-note cancel → full restore (+ repeat no-op) → server-down drill.
6. **C3 #10:** Name the rollback owner; confirm prior Vercel artifact kept; remember app rollback ≠ rules/data undo ([OPERATOR_GUIDE.md](OPERATOR_GUIDE.md) §6).
7. **C5:** Fill any remaining TBD in this evidence block and add the sign-off line. Agents must not self-declare Gate 5 PASS.

**Ops (not Fahad-only):** `main` tip `dbc71e3` is **ahead** of C0 deploy `c7cda17` / `dpl_44giZSih…`. Packaging is healthy; redeploy Preview only (no `--prod`). Alias `shonchoy-staging.vercel.app` still **500**. Recipe: [GATE5_CHECKLIST.md](GATE5_CHECKLIST.md) § Redeploy tip.

### Historical — Gate 5 / C0 FAIL · 7 Dec 2026 UTC · SHA `920621a` (superseded)

| Field | Value |
| --- | --- |
| Candidate SHA | [`920621a6c46c7eff5a314e89a0530aaeb7c06319`](https://github.com/FahadIbrahim93/Shonchoy/commit/920621a6c46c7eff5a314e89a0530aaeb7c06319) (PR [#50](https://github.com/FahadIbrahim93/Shonchoy/pull/50)) |
| Deployment | `dpl_mX4s7R5ZaGdW3oWfqznTk1pdpznx` · READY |
| Outcome | **FAIL** — `/api/health` **500** `FUNCTION_INVOCATION_FAILED` (`ERR_MODULE_NOT_FOUND: …/server/app.ts`). Superseded by tip `c7cda17` / `dpl_44giZSih…` above. |

No Gate 5 PASS until Fahad signs the filled template. Do not infer hosted Google or restore from B9 loopback results.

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


---

## Current engineering and staging checkpoint — 12 December 2026

**Current repository main:** `82c0ac3b3a85610d932755c1ed4b8cf676900a02` (PR #98). This is the current code candidate, not proof of a matching hosted deployment.

**Verified GitHub evidence:**
- PR #88 post-merge workflow [48882264057](https://github.com/FahadIbrahim93/Shonchoy/actions/runs/48882264057) completed successfully on merge commit `1dc185a119d0a41b1cb16d791da6846346e0c2a1`: secret scan, Ubuntu and Windows verification, E2E, emulator and aggregate CI all passed. Issue #87 closed with evidence.
- Dependency PR #98 updated `@google/genai` to 3.8.0 and `firebase-admin` to 14.6.0. Its CI [48882878922](https://github.com/FahadIbrahim93/Shonchoy/actions/runs/48882878922) passed across Ubuntu, Windows, secret scan, E2E and emulator jobs; merged as `82c0ac3b3a85610d932755c1ed4b8cf676900a02`.
- Neither merge constitutes a production deployment or a hosted staging sign-off.

**Read-only Vercel staging inspection:**
- Project: `shonchoy-staging`; `live=false`; SSO protection enabled for preview and production-target URLs.
- Project Node.js runtime is now **24.x**, aligned with repository `package.json` engine **24.x**. The previously recorded Node 26.x mismatch is no longer present.
- Latest observed deployment associated with `main` is READY at deployment `dpl_6A24t6jKSvhDZJqLsysKEUSCVz38`, but it runs commit `12e735245d05ccd89a97196ebc6d1f22887b93d4`, which is behind current main `82c0ac3...`. It is therefore not evidence for the current candidate.
- Protected deployment smoke performed with a temporary Vercel share session: `GET /api/health` returned HTTP 200 and `{"ok":true}`; `GET /` and `GET /invoices` both returned HTTP 200 with the SPA shell. Health response included `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, HSTS, and CSP report-only with `frame-ancestors 'none'`.
- This was a partial GET-only smoke against the older deployed SHA. The full `scripts/smoke-staging-preview.mjs` was **not** run against current main; unauthenticated POST checks for restore and ledger (expected 401) were not independently exercised in this pass. No authenticated workflows, Firestore operations, rules/indexes/TTL deployments, secrets, environment variables, or production resources were changed.

**Current Gate 5: BLOCKED / incomplete.** Required next steps: obtain a fresh staging preview from exact current main SHA `82c0ac3...`; retain SSO and arrange authorized access without exposing tokens; run the complete staging smoke against that exact SHA; deploy rules/indexes/TTL only to the isolated staging Firebase project after reviewing the deployment diff; complete synthetic two-owner, Quick Sale, installment, cancellation, restore and server-down rehearsal; then record owner sign-off. Issue #30 still requires a real shop-owner pilot for repeat-customer selection and Bangla copy. Production remains untouched.
