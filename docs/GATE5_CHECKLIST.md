# Gate 5 hosted rehearsal checklist

This is the sell-ready **hosted** gate (roadmap C0–C5). Emulator gates 1–4 and B9 evidence do **not** satisfy Gate 5. A docs merge of this file is not a pass. Synthetic records only; no merchant data; no production deploy; no `--prod`.

**Single-sitting pack (C1 → C5 in order, with commands and expected numbers):** [GATE5_RUN_PACK.md](GATE5_RUN_PACK.md).

**Rehearsal candidate: the current `main` tip — [`6acf880`](https://github.com/FahadIbrahim93/Shonchoy/commit/6acf8809122a3fae998b29592f041eb22c1c8667) as of 8 Dec 2026.** This file holds the acceptance criteria; the run pack and `git rev-parse origin/main` hold the SHA. Never rehearse a superseded tip or the unmerged billing PR.

Companion runbook: [HOSTED_RELEASE.md](HOSTED_RELEASE.md). Staging env names: [STAGING_FIREBASE.md](STAGING_FIREBASE.md). Evidence paste target: [PILOT_READINESS.md](PILOT_READINESS.md). Blank evidence block: [archive/GATE5_EVIDENCE_TEMPLATE.md](archive/GATE5_EVIDENCE_TEMPLATE.md). **Fahad plain copy-paste:** [GATE5_FAHAD_CHECKLIST.md](GATE5_FAHAD_CHECKLIST.md).

## Ownership

| Owner | Owns | Must not |
| --- | --- | --- |
| **Antigravity** (staging) | Staging Firebase console finish (A4), Vercel Preview env + protected deploy on `shonchoy-staging` (C0/C2), packaging so SPA + Express `/api/*` serve together | Put secrets in git; target production Firebase; auto-enable Git deploy |
| **Fahad** | Authorize exact rules/index deploy command (C1); TTL console step; two test Google owners; Vercel SSO / bypass decision; rehearsal sign-off (C5); rollback owner name | Share service-account JSON in chat/PRs; approve real shop data |
| **Hope Theory agents** | Checklist/evidence templates; unauthenticated preview smoke script when a URL exists; defect-fix PRs (C4); paste results into PILOT_READINESS after rehearsal | Deploy Firebase/Vercel; invent staging project IDs; claim Gate 5 from loopback tests |

Hard sign-off date (roadmap): **26 Dec** Asia/Dhaka. Unsigned Gate 5 ⇒ no production deploy.

---

## 0. Prerequisites (block Gate 5 until green)

Mark each **PASS / FAIL / BLOCKED**. Do not skip into section 1 while any prerequisite is BLOCKED.

| ID | Check | Owner | Acceptance |
| --- | --- | --- | --- |
| A4 | Staging Firebase project configured | Antigravity / Fahad console | Isolated project ≠ `gen-lang-client-0316658005`; Google sign-in enabled; authorized domain for the staging Vercel host; public web `projectId` / `authDomain` / `apiKey` / `appId` available out-of-band (never committed) |
| C0 | Vercel Preview smoke | Antigravity / Fahad | Preview env set (`SHONCHOY_FIREBASE_TARGET=staging`, staging project/database/client config, `SHONCHOY_STAGING_ADMIN_CREDENTIALS_JSON` server-only); Node 24.x; `git.deploymentEnabled` stays false; `/api/health` 200; unauthenticated restore + ledger **401**; staging marker present |
| C1 | Rules + indexes on **staging only** | Fahad (approve + run) | `firestore.rules` + `firestore.indexes.json` from the rehearsal candidate (current `main` tip, `6acf880` — [run pack §2a](GATE5_RUN_PACK.md)) deployed to the isolated project; production untouched; `rateLimits.expiresAt` TTL set in console |
| C2 | Protected preview of lockdown SHA | Antigravity / Fahad | Exact rehearsal SHA recorded (current `main` tip, `6acf880` at time of writing); app loads behind existing protection; no `--prod` |

**Agentable when C0 URL exists:** 

```sh
STAGING_BASE_URL='https://<protected-preview-host>' npm run smoke:staging
```

Optional auth for Vercel protection (values never committed):

- Bypass header pair: `STAGING_PROTECTION_BYPASS_HEADER` / `STAGING_PROTECTION_BYPASS_VALUE`
- Or share token only: `STAGING_VERCEL_SHARE` (value of `_vercel_share` from an approved share link / MCP `get_access_to_vercel_url`)

Exit `2` means the URL was missing, protected without credentials, or unreachable — treat as BLOCKED, not FAIL of the app.

---

## 1. Rehearsal on the exact deployment (C3)

Record date (Asia/Dhaka), full commit SHA, preview URL/build ID, browser, and who ran each row. Use **two Fahad-authorized synthetic Google accounts** only. Leave Workspace unused for launch (A6 / E3). Screenshots must not show secrets or real shop data.

| # | Check | Who can run | Acceptance |
| --- | ---: | --- | --- |
| 1 | Entrypoint | Agent (smoke script) + browser | Home and a direct deep link load; `/api/health` ok; unauthenticated `/api/v1/restore` and ledger sale → **401** |
| 2 | Google sign-in | Fahad (or authorized tester) | Identity-only Google sign-in works **before** any Workspace consent |
| 3 | Owner A → sign out → owner B | Fahad | Same browser; only the correct owner’s empty/synthetic shop loads; no stale A state for B |
| 4 | Quick Sale reconcile | Fahad | One synthetic item: one invoice, one completed cash receipt, one stock decrement; day-end / Overview agree |
| 5 | Partial receipt + dues | Fahad | Partial payment leaves remaining dues; settle remaining; no duplicate receipts when the same `requestId` is replayed. Quick Sale exposes a retry control; Record Payment does **not** at `6acf880`, so manual replay is BLOCKED and the invariant is evidenced by the Auth-emulator suite ([run pack](GATE5_RUN_PACK.md) §5) |
| 6 | Credit-note cancel | Fahad | Cancel issues a numbered credit note + restock; day-end shows credit note as minus line on issue day |
| 7 | Full restore | Fahad | Export synthetic ledger (UI). Restore has **no browser control at `6acf880`** (authenticated `POST /api/v1/restore` or the Workspace Drive inspector only), so record BLOCKED for the browser row and attach emulator gate-4 evidence: restore into empty same-owner shop, repeat no-op, other-owner / nonempty / payment-review refusals ([run pack](GATE5_RUN_PACK.md) §5) |
| 8 | Server-down drill | Fahad | With API unreachable: Quick Sale keeps cart + same `requestId`; banner/copy matches operator guide; retry once restored does not double-sell; paper fallback noted |
| 9 | CSP report-only | Agent/Fahad | Confirm report-only CSP still present; do **not** flip to enforce until sign-in verified |
| 10 | Rollback plan written | Fahad | Named rollback owner; prior Vercel artifact retained; app rollback ≠ rules/data undo ([OPERATOR_GUIDE.md](OPERATOR_GUIDE.md) §6) |

A miss is **FAIL** or **BLOCKED**, never a silent skip. Defects → C4 fix PRs → re-run only the affected rows on the new SHA.

---

## 2. Evidence and sign-off (C5)

1. Copy [archive/GATE5_EVIDENCE_TEMPLATE.md](archive/GATE5_EVIDENCE_TEMPLATE.md) into a dated section of [PILOT_READINESS.md](PILOT_READINESS.md).
2. Fill every row with PASS/FAIL/BLOCKED, exact SHA, URL, and remaining gaps.
3. CHANGELOG unreleased note: Gate 5 evidence (or explicitly “still blocked”).
4. Fahad sign-off line required before calling Gate 5 **passed**. Agents must not self-declare pass.

---

## 3. Current status (update when staging moves)

### C0 green — re-smoked 7 Dec 2026 ~23:08 UTC · **serving** deploy SHA `c7cda17` (deployment evidence, not the rehearsal candidate) · deploy `dpl_44giZSihbS8Z82Cw49swGTUpksiL`

| Field | Value |
| --- | --- |
| Deployed SHA | [`c7cda173e3758f359c9c9f9cbc8f681efabec1b2`](https://github.com/FahadIbrahim93/Shonchoy/commit/c7cda173e3758f359c9c9f9cbc8f681efabec1b2) (`main` after #50+#52+#53) |
| `main` tip = **rehearsal candidate** (not yet on this deploy) | [`6acf8809122a3fae998b29592f041eb22c1c8667`](https://github.com/FahadIbrahim93/Shonchoy/commit/6acf8809122a3fae998b29592f041eb22c1c8667) (#55 docs; includes #48 Bangla) |
| Deployment | `dpl_44giZSihbS8Z82Cw49swGTUpksiL` · **READY** · project `shonchoy-staging` · Vercel target **preview** (`null`, not prod) |
| Preview URL | `https://shonchoy-staging-3d9dfyfqm-hopetheorybd-2156s-projects.vercel.app` |
| `/api/health` | **200** `{"ok":true}` (MCP share + cookie-jar smoke) |
| Unauth API | `/api/v1/restore` + `/api/v1/ledger/sales` → **401** |
| SPA | `/` + `/invoices` → **200** with `#root` |
| Express headers on health | `X-Frame-Options: DENY` + CSP report-only with `frame-ancestors 'none'` |
| Packaging trail | #50 API bundle → #52 commit `api/index.js` → #53 `jose@4.15.9` override (fixed `ERR_REQUIRE_ESM`) |
| Packaging status | **Not broken** on this deploy — tip lag is redeploy-only |

Historical FAIL (do not reuse as current C0): `dpl_mX4s7R5…` / `920621a` health **500** (`server/app.ts` missing). Alias `shonchoy-staging.vercel.app` still **500** (old production-target artifact).

### Redeploy tip (Hope Theory / Antigravity; no `--prod`)

`vercel.json` has `git.deploymentEnabled: false` — merging to `main` does **not** publish. Packaging is healthy on `c7cda17`; redeploy is only needed to put the rehearsal candidate `6acf880` (Bangla + docs) on the rehearsal host before C3. Exact commands: [GATE5_RUN_PACK.md](GATE5_RUN_PACK.md) §3.

Exact CLI recipe (Preview only):

```sh
git fetch origin main
git checkout 6acf8809122a3fae998b29592f041eb22c1c8667   # rehearsal candidate = current main tip; check git rev-parse origin/main
# Linked to Vercel project shonchoy-staging (team hopetheorybd-2156s-projects).
# Confirm Preview env still has SHONCHOY_FIREBASE_TARGET=staging + staging client/Admin vars
# (see STAGING_FIREBASE.md). Prefer Node 24.x. Do NOT pass --prod.
npx vercel deploy --yes
# When READY, record new dpl_* + URL, then:
STAGING_BASE_URL='https://<new-preview-host>' npm run smoke:staging
# Optional agent path (share token never committed):
# STAGING_VERCEL_SHARE='…' STAGING_BASE_URL='https://<new-preview-host>' npm run smoke:staging
```

Do **not** reassign `shonchoy-staging.vercel.app` until smoke is green and someone intentionally wants the alias updated. Keep the prior READY artifact (`dpl_44giZSih…`) for rollback.

### Still open

1. **Hope Theory / Antigravity — tip redeploy:** Publish `6acf880` as Preview on `shonchoy-staging` (instructions above). Antigravity unavailable ⇒ Hope Theory ops or Fahad runs the CLI.
2. **Fahad / A4:** Confirm staging Firebase Google sign-in + authorized domain for the preview host (out-of-band; do not commit project IDs/secrets). Copy-paste: [GATE5_FAHAD_CHECKLIST.md](GATE5_FAHAD_CHECKLIST.md) §A.
3. **Protection:** Raw host is Vercel Authentication (**302/307** anonymous). Repeatable agent smoke needs `STAGING_VERCEL_SHARE` or an approved bypass (values never committed).
4. **Alias:** `shonchoy-staging.vercel.app` still **500** — prefer the tip deployment URL for Gate 5 rows.
5. **Fahad / C1:** Deploy `firestore.rules` + `firestore.indexes.json` to **staging only** + TTL; production untouched. Copy-paste: [GATE5_FAHAD_CHECKLIST.md](GATE5_FAHAD_CHECKLIST.md) §B.
6. **Fahad / C3–C5:** Two synthetic Google owners; browser drill; sign-off. Copy-paste: [GATE5_FAHAD_CHECKLIST.md](GATE5_FAHAD_CHECKLIST.md) §§C–E.

Agents: keep updating evidence after each tip redeploy; do **not** self-declare Gate 5 PASS.
