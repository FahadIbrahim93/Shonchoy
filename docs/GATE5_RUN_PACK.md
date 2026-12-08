# Gate 5 run pack — one sitting, C1 → C5

**Purpose.** Everything Fahad needs, in one ordered pass, to clear **C1 (staging rules/indexes/TTL)** and **C3–C5 (browser rehearsal + sign-off)**. Budget **60–90 minutes**; a half-run rehearsal is not evidence.

- Acceptance criteria and ownership: [GATE5_CHECKLIST.md](GATE5_CHECKLIST.md)
- Plain-language version: [GATE5_FAHAD_CHECKLIST.md](GATE5_FAHAD_CHECKLIST.md)
- Env var names: [STAGING_FIREBASE.md](STAGING_FIREBASE.md) · Operator behaviour: [OPERATOR_GUIDE.md](OPERATOR_GUIDE.md)
- Paste target for evidence: [PILOT_READINESS.md](PILOT_READINESS.md)

## 0. How to read this pack

Every instruction is one of four kinds, and the kind is stated where it appears:

| Label | Meaning |
| --- | --- |
| **Shell** | Run in a terminal, in a clone at the rehearsal SHA. The commands and scripts below were checked against this repo at `6acf880`. |
| **Console** | Clicked in the Firebase or Vercel dashboard. There is no repo command for it. |
| **Recorded evidence** | A fact from the 7–8 Dec sessions (deploy IDs, alias state). Not re-derivable from the repo; it may have changed. |
| **Not in the product at `6acf880`** | The UI has no control for it. Do not invent a path or mark it PASS — record BLOCKED and attach the emulator evidence instead. |

**Verified against the repo at `6acf880`:**

| Claim in this pack | Where it is true |
| --- | --- |
| `npm run smoke:staging` exists | `package.json` → `scripts["smoke:staging"]` = `node scripts/smoke-staging-preview.mjs` |
| Smoke env vars `STAGING_BASE_URL`, `STAGING_VERCEL_SHARE`, `STAGING_PROTECTION_BYPASS_HEADER/VALUE` | `scripts/smoke-staging-preview.mjs` (read at the top) |
| Smoke success line | printed at `scripts/smoke-staging-preview.mjs:212` |
| `firestore.rules` + `firestore.indexes.json` deployable | both files exist; `firebase.json` maps `firestore.rules` / `firestore.indexes.json` |
| No `.firebaserc` | absent at the repo root, so `--project` is **mandatory** on every `firebase` command |
| `firebase-tools@15.38.1` | pinned in `scripts/test-auth-ci.sh:42`; it is **not** a `package.json` dependency |
| `vercel.json` disables Git deploys | `"git": { "deploymentEnabled": false }` |
| Vercel CLI | **not** in `package.json` and no `.vercel/` link in the repo; `npx --yes vercel …` downloads it |
| Staging env names | `.env.example`, `services/firebaseTarget.ts`, `server/stagingFirebase.ts` |
| Rate-limit collection `rateLimits`, field `expiresAt` | `server/httpGuards.ts` — `db.collection('rateLimits')`, `{ count, expiresAt, scope, uid }` |
| Money writes under `/api/v1/ledger/*` | `server/ledger/routes.ts`: `sales`, `payments`, `invoices/:id/cancel`, `stock-adjustments`, `items`, `items/:id/archive`, `customers/:id/archive` |
| `POST /api/v1/restore` exists, verified owner, 4 MB body | `server/app.ts` — `requireAuth`, `express.json({ limit: '4mb' })`, 409 `RestoreConflict` |
| Item form needs name **and** SKU; price > 0; quantity ≥ 0 | `components/modals/ItemFormModal.tsx` (defaults: qty 20, price 500, threshold 10) |
| Quick Sale has a retry control | `components/QuickSaleDialog.tsx` — label `Retry the same sale`, same `requestId` |
| Record Payment has **no** retry/replay control | `components/modals/RecordPaymentModal.tsx` — no `requestId`, no retry |
| No restore control in the UI | `components/AccountView.tsx` has export only; restore lives behind `POST /api/v1/restore` and the Workspace Drive inspector, which launch keeps off |
| Day-end report on the Payments screen | `components/PaymentsView.tsx` renders `<DayEndReport/>` |
| Node 24 | `package.json` → `"engines": { "node": "24.x" }` |

**Rules of the sitting**

- Synthetic records only. No real merchant, no real customer, no Workspace connection.
- **No `--prod`.** Preview deployments on the recorded Vercel project `shonchoy-staging` only. The production Firebase project must not appear in any command.
- **Do not rehearse on the billing PR.** PR [#56](https://github.com/FahadIbrahim93/Shonchoy/pull/56) is review-only and unmerged; it is not on `main`. Do not write any shop's plan document.
- A miss is **FAIL** or **BLOCKED**, never a silent skip.

---

## 1. Before you sit down (2 min)

Open: Firebase console (staging project), Vercel project `shonchoy-staging`, a terminal logged in to Firebase and Vercel, and two test Google accounts in separate browser profiles.

| Need | Value / where |
| --- | --- |
| Rehearsal SHA | [`6acf880`](https://github.com/FahadIbrahim93/Shonchoy/commit/6acf8809122a3fae998b29592f041eb22c1c8667) — current `main`. Confirm with **Shell** `git rev-parse origin/main`; if it differs, rehearse `main` and say so in the evidence. |
| Staging project ID | `<STAGING_PROJECT_ID>` — **not in the repo by design** (see [STAGING_FIREBASE.md](STAGING_FIREBASE.md)). Read it from the Firebase project URL. Never `gen-lang-client-0316658005` (production). |
| Vercel project / team | `shonchoy-staging` / recorded team `hopetheorybd-2156s-projects` — **recorded evidence**, not in the repo. Confirm in the Vercel dashboard when you link. |
| Currently serving deploy | `dpl_44giZSihbS8Z82Cw49swGTUpksiL` on `c7cda17` — **recorded evidence** from 7 Dec; older than the tip, so step 3 redeploys. |
| Alias `shonchoy-staging.vercel.app` | Returned **500** on 7 Dec and **200** when re-checked from the workspace on 8 Dec. It may lag the candidate: do not use it as the rehearsal URL or as evidence. |
| Prior artifact for rollback | `dpl_44giZSih…` — keep it; do not delete. |

---

## 2. C1 — rules, indexes, TTL on staging only (15 min)

**2a. Deploy rules + indexes from the rehearsal SHA — Shell.**

`firebase-tools` is not a dependency of this repo, so the command pins the version the repo already uses for the Auth-emulator script. `firebase login` must already be done on this machine (**CLI auth**, not a dashboard step).

```sh
git fetch origin main
git checkout 6acf8809122a3fae998b29592f041eb22c1c8667
npm ci                                   # Node 24.x per package.json engines

# There is no .firebaserc in this repo, so --project is required. Replace it with
# the isolated staging project; re-read the command before pressing enter.
npx --yes firebase-tools@15.38.1 deploy \
  --only firestore:rules,firestore:indexes \
  --project <STAGING_PROJECT_ID>
```

Accept only if the CLI summary names **that one staging project** and reports a successful rules release. Record the release timestamp as C1 evidence. The exact summary wording is CLI-version dependent, so judge it by project name + success, not by a quoted phrase.

**2b. TTL policy — Console.** Firestore → **Time-to-live** → Create policy:

- Collection group: `rateLimits` — the server writes a top-level `rateLimits` collection (`server/httpGuards.ts`), so the collection-group policy covers it
- Timestamp field: `expiresAt`
- State: **Enabled**

**2c. Prove it took effect — Console (1 min).** Firestore → **Rules** shows the new publish time for the staging database. If it shows an older ruleset, the deploy hit the wrong project — **STOP**; do not continue to C3 on stale rules.

**Stop conditions**

- `HTTP 403` / "caller does not have permission" → your account lacks `firebaserules.releases.create` on staging; report BLOCKED. Do not retry against another project.
- Any prompt naming the production project → abort; nothing is deployed yet.
- `firestore.indexes.json` unchanged since the last staging deploy is normal; rules still need the deploy.

---

## 3. Put the rehearsal SHA on the host (10 min, ops)

`vercel.json` disables Git deploys, so this manual Preview deploy is the only way to rehearse the tip.

**3a. Link once per clone — Shell.** The repo has no `.vercel/` link, so a bare `vercel deploy` would stop and ask you to choose a project.

```sh
git checkout 6acf8809122a3fae998b29592f041eb22c1c8667
npx --yes vercel link --yes --project shonchoy-staging
# If it asks for a scope, pick the recorded team hopetheorybd-2156s-projects.
# This writes an untracked .vercel/ directory. It is NOT in .gitignore — do not commit it.
```

No Vercel CLI version is pinned anywhere in this repo, so `npx --yes vercel` fetches the current CLI. If the project name is not what the dashboard shows, trust the dashboard and pass its name here.

**3b. Confirm Preview env — Console.** Preview (build + runtime) must still have:

- `SHONCHOY_FIREBASE_TARGET=staging`
- `SHONCHOY_STAGING_PROJECT_ID`, `SHONCHOY_STAGING_DATABASE_ID` (usually `(default)`), `SHONCHOY_STAGING_CLIENT_CONFIG`
- runtime-only secret `SHONCHOY_STAGING_ADMIN_CREDENTIALS_JSON`

The runtime refuses a missing or mismatched staging config, so a misconfigured Preview fails `/api/health` rather than silently using production. Names are documented in `.env.example`.

**3c. Deploy — Shell.**

```sh
# Do NOT pass --prod.
npx --yes vercel deploy --yes
```

When state is **READY**, record the new `dpl_*` and its preview URL.

**3d. Unauthenticated smoke — Shell (2 min).**

```sh
STAGING_BASE_URL='https://<new-preview-host>' npm run smoke:staging

# Host behind Vercel Authentication (anonymous 302/307/401)? Use one of:
STAGING_VERCEL_SHARE='<_vercel_share value>' STAGING_BASE_URL='https://<new-preview-host>' npm run smoke:staging
# STAGING_PROTECTION_BYPASS_HEADER=x-vercel-protection-bypass \
#   STAGING_PROTECTION_BYPASS_VALUE='…' STAGING_BASE_URL='…' npm run smoke:staging
```

Success prints exactly:

```
Staging preview smoke passed for <origin>: /api/health, SPA routes, security headers, restore 401, ledger 401.
```

That script asserts `/api/health` → 200 `{"ok":true}` with `X-Frame-Options: DENY` and report-only CSP containing `frame-ancestors 'none'`; `/` and `/invoices` → 200 with `id="root"`; unauthenticated restore and ledger sale → **401**.

Exit codes: **0** pass, **1** a reachable host failed an assertion (FAIL), **2** missing/unreachable URL or unresolved Vercel protection (**BLOCKED**, not an app failure).

Keep both deploys: the new one is the rehearsal candidate; `dpl_44giZSih…` is the rollback artifact. Do not reassign the `shonchoy-staging.vercel.app` alias during this sitting.

---

## 4. Two synthetic owners — Console (5 min)

1. Firebase console (staging) → Authentication → **Google** enabled; **Authorized domains** includes the new preview host.
2. Two dedicated test Google accounts — **Owner A**, **Owner B**. No Workspace consent, no real shop, no real customers.
3. Access for the window: run the drill on your own device, or issue a protection bypass shared out-of-band. Never commit a bypass value or share token.

---

## 5. C3 — browser drill (30 min)

Browser: ________ · Date (Asia/Dhaka): ________ · SHA: `6acf880…` · Deploy: ________

**Fixed fixture — use these values so the numbers below are checkable.** Both name and SKU are required by the item form.

| Thing | Value |
| --- | --- |
| Name | `Gate5 Rice 1kg` |
| SKU | `G5-RICE` |
| Price | ৳1,000 per unit |
| Opening quantity | **5** |
| Low-stock threshold | 2 |

Expected stock is stated after each step; if it disagrees, that row **FAIL**s and the later numeric rows are unreliable until it is fixed.

| # | Do this | Expected | Pass? |
| --- | --- | --- | --- |
| 1 | Open the new preview URL; home loads. Refresh `/invoices`. | Both load with `#root` content; no console errors | ☐ |
| 2 | **Owner A** → Google sign-in, identity only. | Signs in before any Workspace consent; fresh/empty synthetic shop | ☐ |
| 3 | Complete the shop profile if prompted; leave Workspace off. Add the fixture item (name, SKU `G5-RICE`, ৳1,000, quantity 5, threshold 2). | Inventory shows 5 | ☐ |
| 4 | Sign out → **Owner B** → sign in. | Only B's empty shop; no A invoices, items, customers or dues; no stale A banner | ☐ |
| 5 | Back to **A**. **Quick Sale** 1 × `G5-RICE`, cash. | One invoice, **one** completed cash receipt ৳1,000, stock **4**; Overview and day-end agree | ☐ |
| 6 | **New Invoice** 1 × `G5-RICE` to a synthetic named buyer, ৳1,000. **Record Payment** ৳400 (bKash). | Stock **3**; dues **৳600**; receipt ৳400 completed | ☐ |
| 7 | Settle the remaining ৳600 (Record Payment). | Dues **৳0**; two completed receipts totalling ৳1,000 on that invoice | ☐ |
| 8 | **Cancel** the invoice from row 5 (credit note, not delete). | Numbered credit note ৳1,000; stock **4 → 5**; day-end shows the credit note as a **minus line on today** | ☐ |
| 9 | Open **Payments → Day-end report** for today (Asia/Dhaka). | **net = gross − credit notes**; collected counts only completed receipts minus today's credit-note refunds; the cancelled invoice leaves dues. Record the four numbers. | ☐ |
| 10 | **Account → Export Store Backup (JSON)**. | A JSON backup downloads; no "payments need review" warning | ☐ |
| 11 | **Restore** — see the note below. | **Not in the product at `6acf880`** → record **BLOCKED (no UI path)** | ☐ |
| 12 | **Server-down drill:** DevTools → Network → request blocking → add `*/api/v1/ledger/*`. Quick Sale 1 × `G5-RICE`, confirm. | Sale does not silently succeed; banner matches [OPERATOR_GUIDE.md](OPERATOR_GUIDE.md) §2; cart and the same `requestId` are kept | ☐ |
| 13 | Remove the block. Press **Retry the same sale** once. | Exactly **one** new invoice and receipt — no double-sell | ☐ |
| 14 | Confirm **CSP is still report-only** (DevTools → Network → response headers on `/`). | `content-security-policy-report-only` present; nothing flipped to enforce | ☐ |
| 15 | Name the **rollback owner**; confirm `dpl_44giZSih…` still exists. | Name recorded; app rollback ≠ rules/data undo ([OPERATOR_GUIDE.md](OPERATOR_GUIDE.md) §6) | ☐ |

**Row 12 note.** Blocking `*/api/v1/ledger/*` also blocks the money endpoints only; reads still work, which is the "server unreachable for writes" posture in the operator guide. Do not block `firebaseio.com` / `googleapis.com`.

### Two checks that are not in the product at this SHA

These are real gaps, not steps you skipped. Record them exactly as described — do not fabricate a pass.

Options, effort and risk for both gaps, and the choices they need from you: [GATE5_BLOCKER_SCOPING.md](GATE5_BLOCKER_SCOPING.md).

1. **Restore (row 11).** `components/AccountView.tsx` exposes export only; there is no restore button anywhere in the app at `6acf880`. Restore exists as `POST /api/v1/restore` (authenticated, verified owner, ≤4 MB, empty-shop-only, 409 on conflict) and inside the Workspace Drive "Inspect / Restore" inspector, which launch keeps off. Getting a Firebase ID token means reading browser storage, which this pack will not ask you to do. **Record row 11 as BLOCKED (no UI path)** and attach the emulator evidence the agent provides (`tests/pilot-gates.integration.mjs` gate 4: export → restore into a separate empty shop → reconcile → repeat no-op → refuse other-owner/non-empty). Whether Shonchoy ships a plain restore control before launch is a product decision for you.
2. **Payment replay (idempotency).** `RecordPaymentModal` has no retry or replay control; only Quick Sale has `Retry the same sale`. So "retry the same payment `requestId`" cannot be driven by hand at `6acf880`. Record it as **BLOCKED (not reproducible manually)**; the invariant is asserted by `npm run test:auth-emulator` and `tests/server-ledger.integration.mjs`, and gate 5 of the checklist should be read as "no duplicate receipt on replay", evidenced there until the UI exposes it.

---

## 6. If something fails (5 min per defect)

Capture per failed row: row number · SHA · deploy ID · browser · exact on-screen message · Console error text · Network status + redacted response body. Never screenshot real data, service-account JSON, share tokens or bypass values.

Post it to the agent with the row number and SHA. Agent-side follow-ups that need nothing from you:

```sh
npm run verify                 # typecheck, rules lint, unit tests, build, production smoke
npm run test:auth-emulator     # ledger tokens against the Auth emulator (needs the emulators up)
npm run smoke:staging          # re-run after the next Preview deploy
```

Re-run **only the affected rows** on the new SHA; the final evidence must name one SHA.

---

## 7. C5 — evidence and sign-off (5 min)

Paste this into [PILOT_READINESS.md](PILOT_READINESS.md) under a dated heading, replacing every `TBD`.

```md
### Gate 5 — hosted rehearsal · TBD date (Asia/Dhaka)

Candidate SHA: 6acf8809122a3fae998b29592f041eb22c1c8667 (main tip; not PR #56)
Preview URL / build ID: TBD
Staging Firebase project: <isolated-firebase-project>
Rules/indexes deploy: TBD (command approved by Fahad; production not targeted)
TTL rateLimits.expiresAt: TBD
Rollback owner: TBD · prior artifact dpl_44giZSihbS8Z82Cw49swGTUpksiL retained: yes/no
Runners: TBD · Browser/viewport: TBD · Workspace: unused
Unauthenticated smoke: STAGING_BASE_URL=… npm run smoke:staging → TBD

| # | Check | Result | Notes / remaining gap |
| --- | --- | --- | --- |
| 0a | A4 staging Firebase configured | TBD | |
| 0b | C0 Preview env + /api/health + unauth 401 | TBD | re-smoke the new deploy |
| 0c | C1 staging rules + indexes + TTL | TBD | |
| 0d | C2 protected preview of candidate SHA | TBD | |
| 1 | Entrypoint / deep link / health / unauth 401 | TBD | |
| 2 | Google sign-in (identity only) | TBD | |
| 3 | Owner A → sign out → owner B isolation | TBD | |
| 4 | Quick Sale: one invoice, one cash receipt, one stock decrement | TBD | |
| 5 | Partial receipt + dues settle / no duplicate on replay | TBD | manual replay blocked; emulator evidence |
| 6 | Credit-note cancel + restock + day-end minus line | TBD | |
| 7 | Full restore + repeat no-op + refuse cases | TBD | no UI control at this SHA; emulator evidence |
| 8 | Server-down drill (kept cart / requestId / retry) | TBD | |
| 9 | CSP report-only observed (enforce not flipped early) | TBD | |
| 10 | Rollback plan written | TBD | |

Overall Gate 5: BLOCKED / FAIL / PASS (requires Fahad sign-off)
Fahad sign-off: not signed / signed by ______ on ______
Unresolved failures: TBD
Not claimed: production deploy; real shop data; Safari / a11y / device perf.
```

Sign-off line (Fahad only — agents must not write it):

> Gate 5 hosted rehearsal: **PASS / FAIL / BLOCKED** · SHA `6acf880…` · URL ________ · Date ________ Asia/Dhaka · Signed: ________

---

## 8. What is deliberately not in this sitting

- **Billing/entitlement (PR #56)** is unmerged and not on `main`; no plan banner appears and enforcement is inert. Review it separately.
- **Production**: no production Firebase, no production Vercel, no alias change.
- **Workspace / Drive restore / AI advisor**: off for the launch path.
- **Safari, accessibility, device performance**: separate sign-offs, not Gate 5.

**Time budget:** C1 15 · link/redeploy/smoke 15 · owners 5 · drill 30 · defects buffer 10 · evidence 5.

## 9. Known gaps and ambiguities (stated, not guessed)

- Vercel project name and team slug appear only in the runbooks/checklists and the Vercel dashboard, never in the repo.
- The Vercel CLI version is not pinned anywhere; `npx --yes vercel` uses the current release.
- `vercel link` writes an untracked `.vercel/` directory; `.gitignore` does not list it, so check `git status` before committing anything.
- The staging Firebase project ID and its web config are intentionally absent from the repo; readers must supply them.
- Restore and payment replay have no browser control at `6acf880` (see §5) — blocked, with emulator evidence.
