# Gate 5 run pack — one sitting, C1 → C5

**Purpose.** Everything Fahad needs, in one ordered pass, to clear **C1 (staging rules/indexes/TTL)** and **C3–C5 (browser rehearsal + sign-off)** without hunting through four documents. Budget **60–75 minutes**; do not start unless you can finish in one sitting, because a half-run rehearsal is not evidence.

- Detail, ownership and acceptance: [GATE5_CHECKLIST.md](GATE5_CHECKLIST.md)
- Plain-language version of these steps: [GATE5_FAHAD_CHECKLIST.md](GATE5_FAHAD_CHECKLIST.md)
- Env var names: [STAGING_FIREBASE.md](STAGING_FIREBASE.md) · Operator behaviour: [OPERATOR_GUIDE.md](OPERATOR_GUIDE.md)
- Paste target for evidence: [PILOT_READINESS.md](PILOT_READINESS.md) (§2 of this pack has a pre-filled block)

**Rules of the sitting**

- Synthetic records only. No real merchant, no real customer, no Workspace connection.
- **No `--prod`.** Preview deployments on `shonchoy-staging` only. Production Firebase project must not appear in any command.
- **Do not rehearse on the billing PR.** PR [#56](https://github.com/FahadIbrahim93/Shonchoy/pull/56) is review-only and unmerged; it is not on `main`. Do not write any shop's plan document.
- A miss is **FAIL** or **BLOCKED**, never a silent skip. Fix → new SHA → re-run only the affected rows.

---

## 1. Before you sit down (2 min)

Have open: Firebase console (staging project), Vercel project `shonchoy-staging`, a terminal logged in to Firebase and Vercel as you, and two test Google accounts signed in on different browser profiles.

| Need | Value / where |
| --- | --- |
| Rehearsal SHA | [`6acf880`](https://github.com/FahadIbrahim93/Shonchoy/commit/6acf8809122a3fae998b29592f041eb22c1c8667) — **current `main` tip** (contains #48 Bangla). The other Gate-5 docs defer to this pack for the SHA; if they ever disagree, `git rev-parse origin/main` wins. |
| Staging project ID | `<STAGING_PROJECT_ID>` — the isolated project, never `gen-lang-client-0316658005` |
| Currently serving deploy | `dpl_44giZSihbS8Z82Cw49swGTUpksiL` on `c7cda17` (preview). Older than the tip: expect to redeploy in step 3. |
| Known-bad alias | `shonchoy-staging.vercel.app` → 500. Do not use it. |
| Prior artifact to keep for rollback | `dpl_44giZSih…` — do not delete it |

---

## 2. C1 — rules, indexes, TTL on staging only (15 min)

**2a. Deploy rules + indexes from the rehearsal SHA.**

```sh
git fetch origin main
git checkout 6acf8809122a3fae998b29592f041eb22c1c8667
npm ci

# Replace <STAGING_PROJECT_ID>. Read the command back before pressing enter:
# the project must be the isolated staging project, never gen-lang-client-0316658005.
firebase deploy --only firestore:rules,firestore:indexes --project <STAGING_PROJECT_ID>
```

Accept only if the CLI summary names **that one staging project** and reports rules + indexes compiled and released. Record the release timestamp as C1 evidence.

**2b. TTL policy (console).** Firestore → **Time-to-live** → Create policy:

- Collection group: `rateLimits`
- Timestamp field: `expiresAt`
- State: **Enabled**

**2c. Prove it took effect (1 min).** In the console, Firestore → **Rules** shows the new publish time for the staging database. If the console shows an older ruleset, the deploy targeted the wrong project — **STOP**, do not continue to C3 on stale rules.

**Stop conditions**

- `HTTP 403` / "caller does not have permission" → your account lacks `firebaserules.releases.create` on staging; report BLOCKED, do not retry with another project.
- Any prompt naming the production project → abort immediately, nothing is deployed yet.
- `firestore.indexes.json` unchanged since the last staging deploy is normal; rules still need the deploy.

---

## 3. Put the rehearsal SHA on the host (10 min, ops)

`vercel.json` sets `git.deploymentEnabled: false`, so being on `main` publishes nothing; this manual Preview deploy is the only way to rehearse the tip.

```sh
git checkout 6acf8809122a3fae998b29592f041eb22c1c8667
# Confirm Preview env still has: SHONCHOY_FIREBASE_TARGET=staging,
# SHONCHOY_STAGING_PROJECT_ID / _DATABASE_ID / _CLIENT_CONFIG, and the runtime-only
# SHONCHOY_STAGING_ADMIN_CREDENTIALS_JSON. Prefer Node 24.x.
# Do NOT pass --prod.
npx vercel deploy --yes
```

When state is **READY**, record the new `dpl_*` and its preview URL. Then run the unauthenticated smoke (2 min):

```sh
STAGING_BASE_URL='https://<new-preview-host>' npm run smoke:staging
# If the host is behind Vercel Authentication (anonymous 302/307/401):
STAGING_VERCEL_SHARE='<_vercel_share value>' STAGING_BASE_URL='https://<new-preview-host>' npm run smoke:staging
# or an approved bypass pair:
# STAGING_PROTECTION_BYPASS_HEADER=x-vercel-protection-bypass \
# STAGING_PROTECTION_BYPASS_VALUE='…' STAGING_BASE_URL='…' npm run smoke:staging
```

Green output ends with: `/api/health, SPA routes, security headers, restore 401, ledger 401`. **Exit 2 means BLOCKED (URL/unreachable/protection), not an app failure.** Do not reassign the `shonchoy-staging.vercel.app` alias during this sitting.

Keep `dpl_44giZSih…` and this new deploy both; the new one is the rehearsal candidate, the old one is the rollback artifact.

---

## 4. Two synthetic owners (5 min)

1. Firebase console (staging) → Authentication → **Google** enabled; **Authorized domains** includes the new preview host.
2. Two dedicated test Google accounts — **Owner A**, **Owner B**. No Workspace consent, no real shop, no real customers.
3. Decide access for the rehearsal window: run the whole drill on your own device (you are already on the Vercel team), or issue a protection bypass shared out-of-band. Never commit the bypass value or share token.

---

## 5. C3 — browser drill (30 min)

Browser: ________ · Date (Asia/Dhaka): ________ · SHA: `6acf880…` · Deploy: ________

**Fixed fixture — use these exact values so the numbers below are checkable.**

| Thing | Value |
| --- | --- |
| Item | `G5-RICE` — name "Gate5 Rice 1kg" |
| Price | ৳1,000 per unit |
| Opening stock | **5** |
| Low-stock threshold | 2 |

Expected stock is stated after every step; if it disagrees, that row is **FAIL** and the rest of the numeric rows are unreliable until fixed.

| # | Do this | Expected | Pass? |
| --- | --- | --- | --- |
| 1 | Open the new preview URL. Home loads. Refresh `/invoices`. | Both load with `#root` content; no console errors | ☐ |
| 2 | **Owner A** → Google sign-in, identity only. | Signs in **before** any Workspace consent; fresh/empty synthetic shop | ☐ |
| 3 | Complete the shop profile if prompted; leave Workspace off. Add `G5-RICE` (৳1,000, stock 5, threshold 2). | Inventory shows 5 | ☐ |
| 4 | Sign out → **Owner B** → sign in. | Only B's empty shop; no A invoices, items, customers or dues visible; no stale A banner | ☐ |
| 5 | Back to **A**. **Quick Sale** 1 × `G5-RICE`, cash. | One invoice, **one** completed cash receipt ৳1,000, stock **4**; Overview and day-end agree | ☐ |
| 6 | **New Invoice** 1 × `G5-RICE` to a synthetic named buyer, ৳1,000. **Record Payment** ৳400 (bKash). | Stock **3**; dues **৳600**; receipt ৳400 completed | ☐ |
| 7 | Retry that same ৳400 payment with the same `requestId` (re-submit if the UI offers retry, or repeat the last request from DevTools → Network → Resend). | **No duplicate receipt**; dues still ৳600, not ৳200 | ☐ |
| 8 | Settle the remaining ৳600. | Dues **৳0**; two completed receipts totalling ৳1,000 on that invoice | ☐ |
| 9 | **Cancel** the invoice from row 5 (credit note, not delete). | Numbered credit note ৳1,000; stock **4 → 5**; day-end shows the credit note as a **minus line on today** | ☐ |
| 10 | Open **Payments → Day-end report** for today (Asia/Dhaka). | Relationships hold: **net = gross − credit notes**; collected counts only completed receipts minus today's credit-note refunds; the cancelled invoice leaves dues. Record the four numbers as evidence. | ☐ |
| 11 | **Export Backup** (JSON). Restore it into an **empty same-owner** shop via the supported restore path. | Item, invoice count, invoice numbers, stock and dues match the source (stock 5, dues ৳0) | ☐ |
| 12 | **Repeat the same restore.** | No-op: no duplicates, counts unchanged | ☐ |
| 13 | Try restoring that backup into a **different owner's** shop, and into a **non-empty** shop. | Both refused with a clear message, nothing written | ☐ |
| 14 | **Server-down drill:** DevTools → Network → request blocking → add `*/api/v1/ledger/*`. Quick Sale 1 × `G5-RICE`, confirm. | Sale does not silently succeed; banner matches [OPERATOR_GUIDE.md](OPERATOR_GUIDE.md) §2; cart and the same `requestId` are kept | ☐ |
| 15 | Remove the block. Press **Retry the same sale** once. | Exactly **one** new invoice and one receipt — no double-sell | ☐ |
| 16 | Confirm **CSP is still report-only** (DevTools → Network → response headers on `/`). | `content-security-policy-report-only` present; nothing flipped to enforce | ☐ |
| 17 | Name the **rollback owner** and confirm `dpl_44giZSih…` still exists. | Name recorded; app rollback ≠ rules/data undo ([OPERATOR_GUIDE.md](OPERATOR_GUIDE.md) §6) | ☐ |

**Row 14 note.** Blocking `*/api/v1/ledger/*` also blocks restore and other API calls, which is intended — this is the "server unreachable" posture the operator guide describes. Do not block `firebaseio.com`/`googleapis.com`; Firestore reads are not what this drill tests.

---

## 6. If something fails (5 min per defect)

Capture, for each failed row: row number · SHA · deploy ID · browser · the exact on-screen message · Console error text · Network status + response body (redact anything token-shaped). Do **not** screenshot real data, service-account JSON, share tokens or bypass values.

Post it to the agent with the row number and SHA. Agent-side next steps that do not need you: reproduce the row in the loopback emulator, open a fix PR with CI, and re-run `npm run smoke:staging` after the next Preview deploy. Re-run **only the affected rows** on the new SHA; the rest of the pass stays valid for the old SHA but the final evidence must name one SHA.

---

## 7. C5 — evidence and sign-off (5 min)

Paste this into [PILOT_READINESS.md](PILOT_READINESS.md) under a dated heading, replacing every `TBD`. Agent-verified rows are pre-filled; you own the rest.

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
| 5 | Partial receipt + dues settle / idempotent retry | TBD | |
| 6 | Credit-note cancel + restock + day-end minus line | TBD | |
| 7 | Full restore + repeat no-op + refuse cases | TBD | |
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

- **Billing/entitlement (PR #56)** is unmerged and not on `main`; no plan banner appears, no plan document exists, and enforcement is inert. Review it separately.
- **Production**: no production Firebase, no production Vercel, no alias change.
- **Workspace / Drive restore / AI advisor**: stays off for the launch path.
- **Safari, accessibility, device performance**: separate sign-offs, not Gate 5.

**Time budget:** C1 15 · redeploy+smoke 12 · owners 5 · drill 30 · defects buffer 10 · evidence 5.
