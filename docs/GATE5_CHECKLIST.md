# Gate 5 hosted rehearsal checklist

This is the sell-ready **hosted** gate (roadmap C0–C5). Emulator gates 1–4 and B9 evidence do **not** satisfy Gate 5. A docs merge of this file is not a pass. Synthetic records only; no merchant data; no production deploy; no `--prod`.

Companion runbook: [HOSTED_RELEASE.md](HOSTED_RELEASE.md). Staging env names: [STAGING_FIREBASE.md](STAGING_FIREBASE.md). Evidence paste target: [PILOT_READINESS.md](PILOT_READINESS.md). Blank evidence block: [archive/GATE5_EVIDENCE_TEMPLATE.md](archive/GATE5_EVIDENCE_TEMPLATE.md).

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
| C1 | Rules + indexes on **staging only** | Fahad (approve + run) | `firestore.rules` + `firestore.indexes.json` from the candidate SHA deployed to the isolated project; production untouched; `rateLimits.expiresAt` TTL set in console |
| C2 | Protected preview of lockdown SHA | Antigravity / Fahad | Exact candidate SHA recorded; app loads behind existing protection; no `--prod` |

**Agentable when C0 URL exists:** 

```sh
STAGING_BASE_URL='https://<protected-preview-host>' npm run smoke:staging
```

Optional auth header for Vercel protection (value never committed): `STAGING_PROTECTION_BYPASS_HEADER` / `STAGING_PROTECTION_BYPASS_VALUE`. Exit `2` means the URL was missing or unreachable — treat as BLOCKED, not FAIL of the app.

---

## 1. Rehearsal on the exact deployment (C3)

Record date (Asia/Dhaka), full commit SHA, preview URL/build ID, browser, and who ran each row. Use **two Fahad-authorized synthetic Google accounts** only. Leave Workspace unused for launch (A6 / E3). Screenshots must not show secrets or real shop data.

| # | Check | Who can run | Acceptance |
| --- | ---: | --- | --- |
| 1 | Entrypoint | Agent (smoke script) + browser | Home and a direct deep link load; `/api/health` ok; unauthenticated `/api/v1/restore` and ledger sale → **401** |
| 2 | Google sign-in | Fahad (or authorized tester) | Identity-only Google sign-in works **before** any Workspace consent |
| 3 | Owner A → sign out → owner B | Fahad | Same browser; only the correct owner’s empty/synthetic shop loads; no stale A state for B |
| 4 | Quick Sale reconcile | Fahad | One synthetic item: one invoice, one completed cash receipt, one stock decrement; day-end / Overview agree |
| 5 | Partial receipt + dues | Fahad | Partial payment leaves remaining dues; settle remaining; no duplicate receipts on retry of same `requestId` |
| 6 | Credit-note cancel | Fahad | Cancel issues a numbered credit note + restock; day-end shows credit note as minus line on issue day |
| 7 | Full restore | Fahad | Export synthetic ledger; restore into empty same-owner shop; counts/numbers/stock/dues match; **repeat restore is no-op**; other owner / nonempty conflict / payment-review backups refused |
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

## 3. Current blockers (update when staging moves)

As of PR [#50](https://github.com/FahadIbrahim93/Shonchoy/pull/50) smoke against READY deploy `dpl_mX4s7R5ZaGdW3oWfqznTk1pdpznx` (SHA `920621a`, 7 Dec 2026 UTC):

1. **Antigravity / A4:** Staging Firebase console still needs Google sign-in, authorized domain, and public web config out-of-band (not proven by this deploy).
2. **Antigravity / C0 — packaging root cause (runtime logs):** `/api/health` 500 was `ERR_MODULE_NOT_FOUND: Cannot find module '/var/task/server/app.ts'` — Vercel compiled `api/index.ts` → `api/index.js` but left the `.ts` import and did not ship `server/`. Fix on this branch: bundle `api/entry.ts` → `api/index.js` during `npm run build`, `includeFiles` for staging/production markers, `engines.node=24.x`. After redeploy of this SHA, re-smoke.
3. **Antigravity / C0 — env still required:** Preview must set staging target + client config + `SHONCHOY_STAGING_ADMIN_CREDENTIALS_JSON` (see [STAGING_FIREBASE.md](STAGING_FIREBASE.md)). An earlier READY deploy built the **production** marker when staging env was missing; a later deploy can show the staging marker and still 500 until packaging is fixed.
4. **Protection:** Anonymous hit on the raw deployment host returns **302** Vercel Authentication (expected). Agents need an approved bypass or authorized session for repeatable smoke after C0 is fixed.
5. **Fahad / C1:** Hosted rules/indexes not deployed to staging; production untouched.
6. **Fahad / C3–C5:** Two synthetic Google owners; Quick Sale / restore / server-down; sign-off — still blocked until C0 is green.

When C0 health is green, re-run `npm run smoke:staging`, then execute section 1 with Fahad’s accounts, then paste evidence into PILOT_READINESS.
