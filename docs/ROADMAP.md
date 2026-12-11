# Shonchoy roadmap: enterprise-grade and sellable-ready before 1 Jan 2027

**Top priority:** bring Shonchoy to enterprise-grade, sellable-ready quality **before the Hope Theory Labs launch on Friday 1 January 2027**, so it can be showcased at launch. That date is a hard deadline. Everything in this document is measured against it.

This is the pickup list for remaining work. Each package is written so an AI agent can take it alone, or together with others that do not share unmet dependencies. A package is not authorization to merge, deploy, change cloud settings, open accounts, spend money, or contact a real shop. Those steps are marked **Needs Fahad OK**.

Dates are in Asia/Dhaka. This document describes the plan as of 7 December 2026. It is not evidence that a gate has passed. **Gate 5 (hosted rehearsal) is still unverified.** No production deployment has been made.

Related reading: [pilot readiness](PILOT_READINESS.md), [hosted release runbook](HOSTED_RELEASE.md), [staging Firebase](STAGING_FIREBASE.md), the ledger PR B design in [draft #31](https://github.com/FahadIbrahim93/Shonchoy/pull/31) (revision 2), the [principal audit @ b77b022](AUDIT_2026-12-06.md), and the [scorecard plan to ≥ 9/10](SCORECARD_TO_NINE.md).

---

## Current execution status (11 December 2026)

- **Canonical `main`:** `a9b8dacd82e1068d3c7d95620d37e8cd4509527e` after PR #78 audit/recovery documentation merge; PR #75 Dependabot, #77 receipts, and #76 rate-limit fallback are also merged. Main post-merge Ubuntu/Windows, Firestore/Auth emulator, E2E, secret scan, and aggregate CI passed on rerun `48721473098`; the first run had a transient Auth-emulator report-rate-limit boundary failure, now tracked by issue #94 / PR #95. PR #76 keeps Firestore as the cross-instance authority and adds a bounded per-instance fallback; the fallback is not a global quota.
- **P1 CI reliability:** PR [#95](https://github.com/FahadIbrahim93/Shonchoy/pull/95) pins the Auth-emulator report-rate-limit test to a deterministic clock after one post-merge run straddled a fixed-window minute boundary. It changes no production rate-limit policy; local verify and all required GitHub CI passed on exact head `f241e30a073ad0aa491bd5ffee9fe7538d0b032d`. It remains unmerged and requires separate approval.\n- **Open P0 engineering:** PR [#86](https://github.com/FahadIbrahim93/Shonchoy/pull/86) reconciles invoice and credit-note counters; PR [#88](https://github.com/FahadIbrahim93/Shonchoy/pull/88) validates backup financial relationships and preserves credit-note line snapshots. Both are ready for review; Ubuntu/Windows, emulator, E2E, secret-scan, and aggregate CI passed on their exact heads. PR [#91](https://github.com/FahadIbrahim93/Shonchoy/pull/91) adds fail-closed validation for malformed persisted invoice/inventory state. Local `npm run verify`, Ubuntu/Windows verify, Firestore emulator, Auth emulator, E2E, secret scan, and aggregate CI passed on exact head `78ea899a38ee9cd662badc2837697feb1e4283a7`; it is ready for review. PRs #86/#88/#89/#91 are not merged; they are behind current main after PR #78 and must be updated/retested before merge, with separate approval required. PR #95 is based on current main and has passed all required CI. PR #89 adds independent-client proof for the shared limiter; all required CI passed and it is ready for review, but needs separate merge approval.
- **Receipts:** PR #77 is merged and repository checks passed. Physical 58mm/80mm printer output, Bangla glyph rendering, paper feed/cutting, and device-specific browser settings remain unverified.
- **Issues:** #28 is closed as not planned because destructive invoice deletion is superseded by auditable credit-note cancellation. #29 has passing post-merge main CI for PR #76; it remains open pending approval, merge, and post-merge verification of the independent-client Firestore test in PR #89. #30 remains open for the real shop-owner acceptance session; agents must not fabricate that sign-off. #74 remains the fork-integration tracker. #87 tracks restore-integrity work in PR #88.
- **Hosted staging:** the Vercel `shonchoy-staging` project exists and is SSO protected. Its configured Node.js version is 26.x while `package.json` declares 24.x. The latest observed preview on `main` is still at `2d57ec1`, not the current candidate. Environment variable names exist, but secret values were not read. No current-candidate smoke or Gate 5 rehearsal was run. Align runtime, deploy a fresh Preview only, and arrange authorized access before C3.
- **Release posture:** pre-pilot, synthetic data only. No production deployment, production Firebase rules/index/TTL change, production secret change, or real-merchant onboarding has occurred or is authorized by this roadmap.

The detailed exact-SHA evidence and current owner actions are in [PILOT_READINESS.md](PILOT_READINESS.md) and [EXECUTION_LEDGER_2026-12-11.md](EXECUTION_LEDGER_2026-12-11.md). The 7 December section below is retained as a dated historical snapshot, not current status.

---

## Current status (7 December 2026, evening)

- **`main` tip** is [`cd1bbef`](https://github.com/FahadIbrahim93/Shonchoy/commit/cd1bbef) after docs [#33](https://github.com/FahadIbrahim93/Shonchoy/pull/33), ledger B-1 [#34](https://github.com/FahadIbrahim93/Shonchoy/pull/34), B-2 cutover + B5 + N2 [#37](https://github.com/FahadIbrahim93/Shonchoy/pull/37), scorecard polish N1/N3/B10 [#41](https://github.com/FahadIbrahim93/Shonchoy/pull/41) (stack merge commit [`0da96a2`](https://github.com/FahadIbrahim93/Shonchoy/commit/0da96a2)), and B-2 follow-ups [#42](https://github.com/FahadIbrahim93/Shonchoy/pull/42). Post-merge CI on tip: [47876190223](https://github.com/FahadIbrahim93/Shonchoy/actions/runs/47876190223) green. Local `npm test` on tip: **76/76**. **Gate 5 remains unverified. No rules/index/production deploy from these merges.**
- **Ledger on `main`:** Admin server ledger; client money/stock/item-create/archive via `ledgerApi`; cancel = numbered credit note + restock; `firestore.rules` deny client money/stock/counter/key writes and item create/delete; B5 production Admin fail-closed; N2 lazy chunks; N3 live ledger windows + indexes **in repo** (deploy with C1); import uses server `createItem` with skip reasons (#42).
- **Principal audit (6 Dec)** scored overall **5.9/10** on `b77b022` ([AUDIT_2026-12-06.md](AUDIT_2026-12-06.md)). Engineering re-score on `cd1bbef` is ~**7.4/10** overall — see [SCORECARD_TO_NINE.md](SCORECARD_TO_NINE.md). Critical audit findings C1–C3 are addressed **in repository rules/code**; they are not live on hosted Firebase until C1.
- **#31 design (revision 2)** remains the design authority (PASS WITH CONDITIONS). Do not reopen D1–D7. Do not open a second B-1/B-2. Parallel stacks [#35](https://github.com/FahadIbrahim93/Shonchoy/pull/35)/[#36](https://github.com/FahadIbrahim93/Shonchoy/pull/36)/[#39](https://github.com/FahadIbrahim93/Shonchoy/pull/39)/[#40](https://github.com/FahadIbrahim93/Shonchoy/pull/40) are closed as superseded.
- **Next critical path is Fahad-heavy:** C0 Vercel preview smoke → C1 staging rules/indexes → B9 gates 2–4 on tip → C3–C5 Gate 5 → D0–D4 production. Session critique: [SESSION_EVAL_2026-12-07.md](SESSION_EVAL_2026-12-07.md).
- Draft [#15](https://github.com/FahadIbrahim93/Shonchoy/pull/15) (Workspace narrowing) stays unmerged and unused. The Docs, Gmail, Calendar and Tasks screens remain in the app until E3.
- A dedicated staging Firebase project has been created but is **not yet configured**. The Vercel project `shonchoy-staging` has no deployment and no env vars in the last recorded check. Do not write the staging project ID, keys, or env **values** into the repo; use placeholders such as `<isolated-firebase-project>`.
- Issue **#30** stays open until E6. Issues **#28** / **#29**: credit-note cancel and limiter policy are on `main` via B-1/B-2; B11 comment hygiene can close the narrative without reopening the issues.

**Deferred past the 1 January launch** in the base roadmap (not launch blockers unless SCORECARD pulls them forward): PR C remainder (offline Quick Sale / outbox, receipt text and print/share, 120-day day-end window); payment-gateway automation (billing at launch is manual bKash/Nagad); VAT/Mushak mode; the AI advisor; Bangla on secondary screens; Workspace narrowing and Google scope verification; in-app entitlement enforcement as a hard launch item (stretch before launch, hard date 10 January); first real-shop onboarding (from 2 January, only with Fahad's OK). N1–N4 **code** is on `main`; N3 **index deploy** still rides with C1.

---

## What “sellable-ready” means

All of the following must be true before launch. None of them is claimed true today.

- **Ledger:** B-1 and B-2 merged on `main` (`cd1bbef`). The browser cannot write money, invoice or credit-note numbers, stock quantity, counters or keys, and cannot delete items, customers, invoices or receipts **when the lockdown rules are the ones deployed**. Cancel issues a numbered credit note and restocks. Hosted deploy of those rules is still C1 + Fahad OK.
- **Gates 1–4** re-proven on the merged head through the server path (`npm run verify` and the emulator suites green, evidence recorded in the existing format). Credit-note cancel (the real #28 fix) and the limiter policy plus restart test (the rest of #29) land in B-2 and B-1; B11 comments on the already-closed issues.
- **A real Auth-emulator ID-token test** running in CI.
- **Hosted gate 5** on Vercel `shonchoy-staging` plus the isolated staging Firebase project: signed-out protection, Google sign-in, owner A→B switch, Quick Sale reconcile, full restore, server-down drill. Evidence on `docs/PILOT_READINESS.md`; rollback owner named; Fahad's sign-off. This gate is **still unverified**.
- **Production target ready and fail-closed** (production project `gen-lang-client-0316658005`, named database, Admin credential from env only, rules and indexes deployed only on approval).
- **Server-down behaviour** shipped (message, kept form and `requestId`, paper fallback in the operator guide).
- **Migration** of existing client-written data checked (invariant script clean, opening stock movements, old exports still restore). Export v2 does not carry stock movements or audit events, so a restored shop's movement and audit history **restarts from an opening movement per item**. Fahad approved this for the pilot.
- **Bangla** complete for the core sell / pay / customer / stock / day-end flow; privacy policy and terms pages live (drafts approved by Fahad).
- **Billing works for the first paying shop** at ৳500/month or ৳5,000/year: payment account live, receipts, subscription ledger, trial / grace / lockout rules written.
- **Operator and support path:** onboarding guide, support contact, runbook, rollback.
- **Sales page and outreach drafts** approved by Fahad (nothing published before his OK).
- **Production deploy** of the frozen SHA done on approval, smoke-tested, previous artifact kept.
- **No real shop data** has been used before Fahad's explicit OK, and #30 is done or consciously waived.

---

## Key dates and critical path

Design **PASS WITH CONDITIONS** (7 Dec) → **B-1 PR by 10 Dec** → checkpoint 1 (11 Dec) → B-1 merge (12 Dec) → **Vercel Preview smoke around 14 Dec, only with Fahad's approval** → **B-2 PR by 16 Dec** → checkpoint 2 and **B5 production guard around 17 Dec** → B-2 and B5 merged (19 Dec, hard 20 Dec) → gates 2–4 evidence (20 Dec) → staging rules/index deploy and preview (21 Dec) → gate 5 rehearsal (23 Dec) → sign-off (24 Dec) → soft freeze (26 Dec) / hard freeze (28 Dec) → production go/no-go (28 Dec) → **production env, rules and deploy 29–30 Dec** → launch (1 Jan).

About four days of float sit before the hard freeze, and two days after. 16 December and 25 December may be public holidays in Bangladesh (verify). If B-2 is not merged by Sat 19–Sun 20 December (hard date 20 December), Fahad must choose whether to move the launch or to launch on the current client ledger for limited use, with the rewrite as the first post-launch release. That fallback reverses his 6 December decision, so it is his call alone.

**Triggers** (decide the day they are missed; do not wait):

| Date | Check | If missed |
| --- | --- | --- |
| Fri 11 Dec | B-1 PR open and green | Move part of B-1 (limiter, invariant script) to a second builder; cut CSV import via API. |
| Mon 14 Dec | Approved Vercel preview of B-1 serves and rejects unauthenticated ledger calls | Stop and fix packaging before B-2 proceeds. If it is unfixable by 17 Dec, only Fahad may reopen the host decision. |
| Wed 16 Dec | B-2 PR open | Drop archive routes (delete denied, button hidden), non-core i18n, and the entitlement PR from the launch cut. |
| Sat 19–Sun 20 Dec | B-2 merged | Run the fallback decision with Fahad. |
| Mon 21 Dec | Staging rules and preview deployed | Rehearsal compresses to 22–23 Dec; sign-off can slide to 26 Dec at most. |
| Sat 26 Dec | Gate 5 signed off | No production deploy; reassess launch scope with Fahad on 27 Dec. |

Never trim from the launch cut: stock-quantity writes through the server, credit notes, key-hash compatibility, or the Auth-emulator token test.

---

## Known risks (not already closed)

1. **Production credential path (B5).** Staging uses `SHONCHOY_STAGING_ADMIN_CREDENTIALS_JSON`. Production Express loads `SHONCHOY_PROD_ADMIN_CREDENTIALS_JSON` fail-closed (see [PRODUCTION_FIREBASE.md](PRODUCTION_FIREBASE.md)); ADC alone is not accepted. **Code is on `main`**; hosted env values are still Fahad-only.
2. **Vercel SSO on `shonchoy-staging`** can block a tester who is not on the Vercel team. Decide a protection-bypass link for the rehearsal, or have Fahad run it on his device. The public production URL must not sit behind Vercel SSO; the app's own sign-in is the gate.
3. **bKash account lead time.** Fahad opens a bKash Personal Retail Account by 9 December. Approval can take days to weeks.
4. **Vercel packaging is unproven** until a real preview exists (Express as one function, assets in `public/**`, staging marker included). That is why C0 exists, and why it needs Fahad's approval.
5. **Builder capacity.** B-1/B-2 engineering is merged; shift capacity to Gate 5 support, E1 Bangla, legal pages, and billing docs.
6. **Hosted rules lag the repo.** Until C1, a hosted project still running pre-lockdown rules does not get the Security “9” acceptance even though `main` contains the lockdown.

---

## How to pick up a package

1. Read this file, `AGENTS.md`, `CONTRIBUTING.md`, and any design doc named in the package.
2. Take a package whose dependencies are done (or in review if the package says it may be stacked). Do not start a duplicate of an in-progress branch.
3. Work from current `origin/main` in a focused branch, or stack on the named head. Synthetic data and the Firebase emulator only, unless the package is an approved hosted step.
4. Open a review PR. Do not merge, deploy, change Vercel or Firebase, or put secrets in git. Wait for `ci` on the exact head.
5. If the package **Needs Fahad OK**, stop before that step and say what he must approve.

Legend: **Needs Fahad OK** = yes when the work includes a merge, a deploy, a cloud or console change, closing a PR, an account, money, a public page, or real-shop contact. Size is a planning estimate (S ≤ half a day, M 1–2 days, L 3+ days). Path: 🔴 critical path, 🟡 launch-blocking with float, ⚪ deferred or optional.

---

## Summary

| ID | Title | Depends on | Target (hard) | Path | Needs Fahad OK |
| --- | --- | --- | --- | --- | --- |
| A3 | Retro note for merged ledger PR A (#27) | — | 8 Dec | ⚪ | **Yes** (if merged as a PR) |
| A4 | Finish staging Firebase console setup | — | 8 Dec (10 Dec) | 🔴 | **Yes** (console) |
| A5 | Open a bKash Personal Retail Account | — | 9 Dec (account live 18 Dec, hard 22 Dec) | 🔴 | **Yes** (money, account) |
| A6 | Launch decision batch | #31 PASS WITH CONDITIONS | 12 Dec (14 Dec) | 🟡 | **Yes** |
| A7 | Close unused Workspace draft #15 | — | 9 Dec | ⚪ | **Yes** (close PR) |
| A8 | Standing merge instruction | — | 9 Dec | 🟡 | **Yes** |
| A9 | Day-end credit-note rule (Fahad approved) | — (done) | Approved 7 Dec | 🔴 | No (already approved) |
| B1 | Build ledger B-1 (PR [#34](https://github.com/FahadIbrahim93/Shonchoy/pull/34) open) | #31 PASS WITH CONDITIONS | 10 Dec (11 Dec) | 🔴 | No to open the PR; **Yes** to merge (B3) |
| B2 | PM checkpoint 1 on B-1 | B1 | 11 Dec | 🔴 | No |
| B3 | Merge B-1 | B2 | 12 Dec (14 Dec) | 🔴 | **Yes** (merge) |
| B4 | Build ledger B-2 (cutover) — branch `cursor/ledger-b2-cutover-3706` in progress | B1 (stack from 11 Dec; do not wait for B3) | 16 Dec (17 Dec) | 🔴 | No to open the PR; **Yes** to merge (B7) |
| B5 | Production credential and fail-closed guard | #31 PASS WITH CONDITIONS | 17 Dec (19 Dec) | 🔴 | **Yes** (merge) |
| B6 | PM checkpoint 2 on B-2 | B4 | 17 Dec | 🔴 | No |
| B7 | Fix and merge B-2 (and B5) | B6 | 19 Dec (hard 20 Dec) | 🔴 | **Yes** (merge) |
| B8 | Data migration checks | B4, C2 | 21 Dec (23 Dec) | 🔴 | **Yes** before touching staging data |
| B9 | Re-run gates 2–4 evidence on the merged head | B7 | 20 Dec (22 Dec) | 🔴 | **Yes** (merge the evidence PR) |
| B10 | Safety docs: operator guide, staging TTL, security spec, changelog | B4 | 18 Dec (22 Dec) | 🟡 | **Yes** (merge) |
| B11 | Comment on already-closed issues #28 and #29 | B3, B7 | 19 Dec | 🟡 | **Yes** (GitHub write) |
| C0 | Early Vercel Preview smoke of B-1 | B3, A4 | 14 Dec (16 Dec) | 🔴 | **Yes** (env and preview deploy) |
| C1 | Deploy rules and indexes to staging only | B7, B10 | 21 Dec (22 Dec) | 🔴 | **Yes** (deploy) |
| C2 | Protected preview of the merged B-2 SHA | C1 | 21 Dec (22 Dec) | 🔴 | **Yes** (deploy) |
| C3 | Gate 5 rehearsal | C2 | 23 Dec (24 Dec) | 🔴 | **Yes** (test accounts) |
| C4 | Fix rehearsal defects | C3 | 24–26 Dec | 🔴 | No to fix PRs; **Yes** to merge |
| C5 | Gate 5 evidence, rollback plan, Fahad's sign-off | C3, C4 | 24 Dec (hard 26 Dec) | 🔴 | **Yes** (merge and sign-off) |
| C6 | Code freeze (soft 26 Dec, hard 28 Dec) | C5 | 26 / 28 Dec | 🔴 | No |
| D0 | Production go/no-go on the frozen SHA | C6 | 28 Dec | 🔴 | **Yes** |
| D1 | Production env (Admin credential) | D0, B5 | 29 Dec | 🔴 | **Yes** (env) |
| D2 | Production rules and indexes deploy | D0 | 29 Dec | 🔴 | **Yes** (deploy) |
| D3 | Production deploy of the frozen SHA | D1, D2 | 30 Dec (31 Dec) | 🔴 | **Yes** (deploy) |
| D4 | Launch: sales page live, outreach allowed | D3, F3 | 1 Jan 2027 | 🔴 | **Yes** (anything public) |
| E1 | Bangla i18n for the core flow only | #31 PASS WITH CONDITIONS; B7 for screens B-2 changes | 23 Dec (26 Dec) | 🟡 | **Yes** (merge) |
| E2 | Privacy policy and terms pages | A6 | Drafts 11 Dec; approved 19 Dec; live 22 Dec (26 Dec) | 🟡 | **Yes** (public) |
| E3 | Workspace screens default-off for launch | A6 | 18 Dec | 🟡 | **Yes** (merge) |
| E4 | License claim fix | A6 | 15 Dec | 🟡 | **Yes** (merge) |
| E5 | Support path and owner onboarding guide | B10 | 19 Dec | 🟡 | **Yes** (public contact details) |
| E6 | Issue #30 with a real shop owner, synthetic data | C2 | 22 Dec (24 Dec) | 🟡 | **Yes** (real-shop contact) |
| E7 | Sales page and outreach drafts | A6, E4 | Drafts 18 Dec; approved 29 Dec | 🟡 | **Yes** (public, outreach) |
| E8 | Identify the first pilot shop (no contact yet) | C5 | 28 Dec | 🟡 | **Yes** (real-shop contact) |
| E9 | First real shop onboarding (after launch) | D3 | from 2 Jan 2027 | ⚪ | **Yes** (real data) |
| F1 | Billing method decision | A5 | 9 Dec | 🔴 | **Yes** (money) |
| F2 | Subscription ledger template and plan-state rules | F1 | 12 Dec | 🔴 | No |
| F3 | Payment account live and a small self-test | A5 | 18 Dec (hard 22 Dec) | 🔴 | **Yes** (money) |
| F4 | Receipt and reminder templates (drafts only) | F2 | 14 Dec | 🔴 | **Yes** before any send |
| F5 | Plan record in Firestore (admin-written) | B4 | 19 Dec | 🟡 | No for the rule; Fahad sets first shops in the console |
| F6 | Entitlement banner and server-side write check | B7, F5 | Stretch 24 Dec (**hard 10 Jan**) | ⚪ for launch | **Yes** (merge) |
| F7 | Tax and bookkeeping check | — | 30 Dec | 🟡 | **Yes** |
| F8 | Admin `plan:set` tool and gateway automation | first 15–20 shops | after launch | ⚪ | **Yes** (money) |
| N1 | Split WorkspaceView / Modals god files | B4 parallel | 18 Dec (26 Dec) | 🟡 (≥9 code quality) | **Yes** (merge) |
| N2 | Lazy routes + Vite chunks | #31 PASS WITH CONDITIONS | 22 Dec (26 Dec) | 🟡 (≥9 performance) | **Yes** (merge) |
| N3 | Invoice/payment listener window or paging | B4 | before prod freeze | 🟡 (≥9 performance) | **Yes** (merge; indexes with C1) |
| N4 | Structured ledger request logs | B1 | with B1/B3 | 🟡 (≥9 ops) | **Yes** (merge) |
| POST-1 | PR C: receipts, performance remainder, 120-day window | after launch | after 1 Jan | ⚪ | **Yes** (merge) |
| POST-2 | Offline Quick Sale / outbox, only after the lost-sale fix | after launch, unless E6 forces a recut | after 1 Jan (or 15 Jan if brought forward) | ⚪ | **Yes** (merge; recut with Fahad) |
| POST-3 | Payment gateway automation (bKash PGW, Subscriptions, SSLCommerz) | after launch | ~15–20 paying shops | ⚪ | **Yes** (money) |
| POST-4 | VAT / Mushak mode | after launch | after consultant review | ⚪ | **Yes** |
| POST-5 | AI advisor (stays off through launch) | after launch | after a separate approval | ⚪ | **Yes** |
| POST-6 | Bangla i18n of secondary screens | E1 | after 1 Jan | ⚪ | **Yes** (merge) |

---

## Package details

### A3 — Retro note for merged ledger PR A (#27)

**What to do.** Record that [#27](https://github.com/FahadIbrahim93/Shonchoy/pull/27) merged to `main` (`6bd3355`). Issue #30 remains open. Issues #28 and #29 were already closed by Fahad at the #32 merge; do not describe them as still open, and do not close them again (see B11). Use the existing evidence style. Do not rewrite `docs/PILOT_READINESS.md`.

**Acceptance.** A short docs note or changelog line states the #27 merge SHA, that the PR is on `main`, that #30 remains open, and that #28 and #29 were closed at #32 but are not fully satisfied until B-1 and B-2 land the remaining work.

**Depends on:** none. **Files (estimate):** `CHANGELOG.md` and/or a short note in `docs/`. **Needs Fahad OK:** yes if this is landed as a PR (ordinary merge OK).

### A4 — Finish staging Firebase console setup

**What to do.** Fahad finishes console setup of the isolated staging Firebase project already created: Firestore `(default)` (prefer a nearby region such as `asia-south1` unless he chooses otherwise), Google sign-in, authorized domain `shonchoy-staging.vercel.app`, and a web app. He sends only the four **public** values (`projectId`, `authDomain`, `apiKey`, `appId`). Follow `docs/STAGING_FIREBASE.md`. No service-account JSON in chat, in git, or in a PR. Do not hard-code the project ID; do not use `gen-lang-client-0316658005`.

**Acceptance.** Public web config is in Fahad's or the PM's hands. The project is ready for later Preview env (C0) and rehearsal (C3). Nothing in the repository contains a new project ID or a secret.

**Depends on:** none. **Files (estimate):** none in the repo. **Needs Fahad OK:** yes (console work he must do himself).

### A5 — Open a bKash Personal Retail Account

**What to do.** Fahad opens a bKash Personal Retail Account by **9 December**. Confirm the current account rules with bKash in writing (16247): a PRA typically needs NID plus a new mobile number registered to that NID that has never had a bKash account; ask whether it may take software subscription receipts, and what the limits and fees are. A regular merchant account is for later (trade licence). A personal number is only a short bridge if the PRA is not live by 22 December. Register a matching Nagad receiving account so shops can choose.

**Acceptance.** The application is filed by 9 December. The path to a live receiving account by 18 December (hard 22 December) is clear.

**Depends on:** none. **Files (estimate):** none. **Needs Fahad OK:** yes (money and account).

### A6 — Launch decision batch

**What to do.** Fahad, with a one-page options brief, decides: trial length (recommend 14 days), grace (7 days) and read-only (30 days); Workspace screens default-off for launch (screens stay in the code); whether the product is open source (A6 decision: **no** — strip the claim; do not add an OSS LICENSE); production hosting layout (separate Vercel project, domain, Vercel protection off for the public URL).

**Acceptance.** Written decisions exist for E2, E3, E4, F2 and D1–D4 to follow.

**Depends on:** the #31 design (PASS WITH CONDITIONS). **Files (estimate):** none until later packages apply the decisions. **Needs Fahad OK:** yes.

### A7 — Close unused Workspace draft #15

**What to do.** Close [draft #15](https://github.com/FahadIbrahim93/Shonchoy/pull/15) as unused. It conflicts with `main`. Workspace screens stay as they are. Do not merge it.

**Acceptance.** #15 is closed, unmerged, and the docs still describe it as unused.

**Depends on:** none. **Files (estimate):** none, or a one-line doc note. **Needs Fahad OK:** yes (closing a PR).

### A8 — Standing merge instruction

**What to do.** Fahad, in the engineering chat, gives a standing instruction for upcoming PRs, in his own words, such as “merge when the PM has approved and CI is green.” He can still withhold a merge at any time.

**Acceptance.** Engineering has a written rule it can follow without waiting for a relayed OK.

**Depends on:** none. **Files (estimate):** none. **Needs Fahad OK:** yes.

### A9 — Day-end credit-note rule (Fahad approved)

**Status: done.** Fahad has already approved the rule. B3 (the B-1 merge) does not wait on a fresh confirmation. Do not use the older design §4.3 wording (`salesTotal` stays gross with a separate “cancelled” line, left for later confirmation): that left the day ambiguous and could rewrite a closed day.

**Approved rule.** A credit note is a **separate minus line on the day it is issued**. A day that has already been counted **never changes**. Refunds reduce collections **by payment method** on that issue day. Net sales for a day = gross sales that day minus credit notes issued that day. Unpaid cancels affect net sales but have no refund line. Cancelled invoices are out of dues. The cancel rule itself (invoices are never deleted) is settled and is not reopened.

**What to do.** Record this approved rule in day-end implementation and tests in B4. No further product decision is required.

**Acceptance.** B-2 day-end and its tests follow the approved rule above, including that a credit note issued on a later day does not change a prior day's already-counted totals.

**Depends on:** none (already approved). **Files (estimate):** day-end implementation and tests in B4. **Needs Fahad OK:** no (already approved).

### B1 — Build ledger B-1 (PR open)

**What to do.** Keep working the open additive server-ledger PR [#34](https://github.com/FahadIbrahim93/Shonchoy/pull/34) from the #31 revision-2 design and the conditions below. Do not open a second B-1 branch. Include: ledger core (VAT mode stays off); sales, payments, cancel, stock-adjust, items and archive routes; stock movements and audit events; numbered credit notes on the server; the Firestore rate limiter already on `main` from #32, extended with the design's per-scope fail policy (fail-open for sale/payment/correction, fail-closed 503 for restore/advisor), extra ledger scopes, and the “6th restore after a simulated restart” test; `createApp()` plus `api/index.ts` plus `vercel.json`; `/api/health`; the read-only invariant script; a real Auth-emulator ID-token test in CI (pinned `firebase-tools@15.38.1`, loopback only); the key-hash compatibility test; new emulator tests added to `test:emulator`. Browser writes and `firestore.rules` stay unchanged in this PR.

**B-1 conditions from the #31 PASS WITH CONDITIONS** (include these in the PR, not only in a #31 description). The production credential guard stays a separate package, **B5**.

- **Stock adjust is a compare-and-set.** Use a signed delta (for `damage` / `received`) or `expectedFrom` (for `count`). A later count must not silently overwrite a sale made in between. Add a concurrency test.
- **Server-owned VAT rate, explicit rounding, decimal-taka storage.** Do not trust `vatRate` from the request body: read the owner's saved setting, or accept only a tight allow-list and store what the server used. One rounding rule in integer poisha, half-up, with a property test that totals still agree with main's current formula for ordinary two-decimal prices. Stored fields stay decimal taka, converted at the boundary. Payment caps and refunds are compared in poisha. Keep the `expectedTotal` quote check.
- **`vercel.json` CI guard, plus a read-only Vercel Git-settings check.** A test must parse `vercel.json`, assert `git.deploymentEnabled === false`, and assert there are no `builds`, `crons`, `env`, production alias, promote step or deploy hook. Grep workflows so none call `vercel` or hold `VERCEL_TOKEN`. Confirm a production-mode start without staging vars fails closed. A read-only check of the Vercel project's Git settings belongs in the B-1 PR body (no settings change).

**Acceptance.** `npm run verify` and the full emulator suite (existing cases plus the new files) are green on the exact head. The Auth-emulator token test is in CI: a valid token succeeds, missing/forged/wrong-project tokens are 401, unverified email is 403, and owner B cannot write owner A's ledger. The three conditions above have tests or a recorded read-only Git-settings check in the PR body. No deploy, no env change, no merge.

**Depends on:** the #31 design (PASS WITH CONDITIONS). **Files (estimate):** `server/` (ledger, app factory), `api/index.ts`, `vercel.json`, CI workflow, `package.json`, invariant script, `tests/server-ledger.integration.mjs`, `tests/auth-token.integration.mjs`, `tests/rate-limit.integration.mjs`, unit tests for money, rounding, stock-count concurrency and key hashes, a `vercel.json` contract test. **Needs Fahad OK:** no to open the PR; merge is B3.

### B2 — PM checkpoint 1 on B-1

**What to do.** Review B-1 for ledger semantics, the Auth-emulator test, the Vercel entry shape, the limiter policy, and the #31 conditions listed in B1. The day-end credit-note rule (A9) is already approved; do not reopen it. Do not start changing the design's settled rules.

**Acceptance.** A written pass or a punch-list Engineering can fix before B3.

**Depends on:** B1. **Files (estimate):** review notes only. **Needs Fahad OK:** no.

### B3 — Merge B-1

**What to do.** After checkpoint 1, merge B-1 to `main` only on Fahad's go-ahead in the engineering chat. Do not wait for a fresh day-end confirmation (A9 is already approved). Do not deploy.

**Acceptance.** The merge SHA is on `main` and post-merge `ci` is green. No Vercel or Firebase change.

**Depends on:** B2. **Files (estimate):** none beyond the B-1 tree. **Needs Fahad OK:** yes (merge).

### B4 — Build ledger B-2 (cutover)

**What to do.** Stack on the B-1 head from 11 December; do not wait for the B-1 merge. Rewire the client through `services/ledgerApi.ts` (ID token, stable `requestId`). Cancel replaces Delete, including replacing #32's unpaid-invoice delete-with-restock; flip the money-guards unpaid-delete assertion to `permission-denied`. Stock edits and item create go through the API. Archive replaces delete for items and customers. Lock down `firestore.rules`: deny all client ledger writes; `items.quantity` is immutable including on create; deletes are denied; `cancelKeys` / `stockKeys` / `rateLimits` are locked. Declare indexes; do not deploy them. Export v2 and restore include credit notes; v1 exports still restore. Export v2 does not carry stock movements or audit events, so a restored shop's movement and audit history **restarts from an opening movement per item** (Fahad approved; acceptable for the pilot). Day-end follows the approved A9 rule (a credit note is a separate minus line on the issue day; refunds by method; closed days never change). Ship server-down UX in English and Bangla (message, kept form, `requestId`; no offline queue). Re-point gates 2–4 tests at the server with the same assertions, plus three concurrent first sales. Add red checks for each deny rule. Include the plan-record rule from F5 if that spec is ready. PR open by **16 December**.

**Acceptance.** Verify and the emulator suites are green on the exact head, including unchanged gate behaviour, deny-rule checks, export→restore, and a phone-width check of the server-down banner. No deploy.

**Depends on:** B1. **Files (estimate):** `services/ledgerApi.ts`, `services/firestoreStore.ts`, invoice/payment/inventory UI, `services/dayEndReport.ts`, export/restore, `firestore.rules`, `firestore.indexes.json`, gate and money-guard tests, `tests/export-restore.integration.mjs`. **Needs Fahad OK:** no to open the PR; merge is B7.

### B5 — Production credential and fail-closed production guard

**What to do.** Add a production Admin-credential loader and fail-closed guard, as a small PR or as part of B-2: project ID check against `gen-lang-client-0316658005`, named database, a server-only secret in the style of `SHONCHOY_PROD_ADMIN_CREDENTIALS_JSON`, and a build marker check. Do not commit credentials or env values. This is not in design #31 rev 2; it is a known production-runtime gap.

**Acceptance.** A production-mode start without the secret or with a mismatched project refuses. A normal non-production build is unchanged. Tests cover refusal cases with fake values only.

**Depends on:** the #31 design (PASS WITH CONDITIONS). **Files (estimate):** `server/stagingFirebase.ts` or a sibling production module, `server.ts`, `vite.config.ts`, `services/firebaseTarget.ts`, `.env.example` (names only), a unit test, `docs/STAGING_FIREBASE.md` or a short production note. **Needs Fahad OK:** yes (merge).

### B6 — PM checkpoint 2 on B-2

**What to do.** Review the cutover: gates 2–4 unchanged in behaviour, red checks, export→restore, and server-down copy in Bangla.

**Acceptance.** A written pass or a punch-list that can be fixed before B7.

**Depends on:** B4. **Files (estimate):** review notes only. **Needs Fahad OK:** no.

### B7 — Fix and merge B-2 (and B5)

**What to do.** Land checkpoint fixes, then merge B-2 and B5 only on Fahad's go-ahead. If this is not merged by **20 December**, run the fallback decision with Fahad. Do not deploy.

**Acceptance.** Both heads are on `main` (or B5 is included in B-2) and post-merge `ci` is green.

**Depends on:** B6. **Files (estimate):** fix commits on the B-2/B5 branches. **Needs Fahad OK:** yes (merge).

### B8 — Data migration checks

**What to do.** Confirm the invariant script (from B-1) is in CI, opening stock movements run on first server touch (from B-2), dry-run migration on staging only after the approved preview (C2), and old v1 exports still restore. Record that a restored shop's movement and audit history restarts from an opening movement per item (Fahad approved; not a hidden gap).

**Acceptance.** Invariant check is clean on synthetic data; a staging dry run (when allowed) is recorded; v1 restore still works; the opening-movement restart after restore is documented in the evidence.

**Depends on:** B4, C2. **Files (estimate):** invariant script, B-2 stock-movement code, evidence notes. **Needs Fahad OK:** yes before it touches staging data.

### B9 — Re-run gates 2–4 evidence on the merged head

**What to do.** Re-run gates 2–4 on the merged B-2 head through the server path. Record evidence in the existing format. Do not rewrite `docs/PILOT_READINESS.md`.

**Acceptance.** A docs/evidence PR with exact SHA, commands, CI links, and pass/fail for each gate. Hosted results are not claimed.

**Depends on:** B7. **Files (estimate):** `docs/PILOT_READINESS.md` (a dated line) or `docs/archive/`, `CHANGELOG.md`. **Needs Fahad OK:** yes (merge the evidence PR).

### B10 — Safety docs: operator guide, staging TTL, security spec, changelog

**What to do.** Update the operator guide (server-down, paper fallback, Vercel rollback, support), `docs/STAGING_FIREBASE.md` (TTL console step for rate-limit expiry), `security_spec.md`, and `CHANGELOG.md`. Drafts may come from the PM; Engineering commits them.

**Acceptance.** An operator can follow server-down and rollback without reading the design. No secrets in the docs.

**Depends on:** B4. **Files (estimate):** `docs/OPERATOR_GUIDE.md`, `docs/STAGING_FIREBASE.md`, `security_spec.md`, `CHANGELOG.md`. **Needs Fahad OK:** yes (merge).

### B11 — Comment on already-closed issues #28 and #29

**What to do.** Issues #28 and #29 are **already closed** (Fahad, 5:29 AM Asia/Dhaka on 7 December, at the #32 merge). Do not close them again. After B-1 and B-2 are on `main`, comment on the closed issues (or reopen #28 if Fahad wants it tracked as open) to say: #32 did not satisfy the credit-note design, and the real #28 fix is B-2's numbered credit notes that replace unpaid-invoice delete; #29 still needed the fail-open/fail-closed policy and the restart test, which landed in B-1. Point the comments at the merge SHAs.

**Acceptance.** The closed issues carry a comment that states what #32 did and did not finish, and which later PRs completed the design. Nobody is asked to close #28 or #29 again.

**Depends on:** B3, B7. **Files (estimate):** none in the repo. **Needs Fahad OK:** yes (GitHub write).

### C0 — Early Vercel Preview smoke of B-1

**What to do.** After B-1 is merged and A4 is done, Fahad puts the staging service-account JSON into Vercel **Preview** env himself, sets Node 24.x, and leaves Git auto-deploy off. Then, **only with his approval**, deploy one protected preview of the B-1 SHA. Check `/api/health`, an unauthenticated ledger call returns 401, the staging marker, built assets, and `public/**`. No production env. No `--prod`.

**Acceptance.** The preview serves and rejects unauthenticated ledger writes. Packaging issues are filed before B-2 proceeds.

**Depends on:** B3, A4. **Files (estimate):** none required in git; findings may go in a short note. **Needs Fahad OK:** yes (env change and preview deploy).

### C1 — Deploy rules and indexes to staging only

**What to do.** After B-2 is merged and B10's TTL note exists, Fahad runs or approves **one exact command** that deploys `firestore.rules` and `firestore.indexes.json` to the isolated staging project, plus the TTL console step. Never target `gen-lang-client-0316658005`. Put the project ID only in the approved command, not in the repo.

**Acceptance.** Staging rules and indexes match the merged SHA. Production is untouched.

**Depends on:** B7, B10. **Files (estimate):** none. **Needs Fahad OK:** yes (deploy).

### C2 — Protected preview of the merged B-2 SHA

**What to do.** Deploy the exact merged B-2 SHA as a protected preview on `shonchoy-staging`. No `--prod`.

**Acceptance.** The deployment SHA is recorded and the app loads behind the existing protection.

**Depends on:** C1. **Files (estimate):** none. **Needs Fahad OK:** yes (deploy).

### C3 — Gate 5 rehearsal

**What to do.** Follow `docs/HOSTED_RELEASE.md` section B on the C2 deployment, with two Fahad-authorized Google test accounts and synthetic data only: signed-out protection, Google sign-in, owner A then sign out then owner B, Quick Sale (one receipt, one stock decrement), partial payment and dues, credit-note cancel, full restore and a repeat no-op, server-down drill, CSP report (enforce only after sign-in is verified). Leave Workspace unused. If Vercel SSO blocks the second account, use the agreed bypass or Fahad's device (risk 2).

**Acceptance.** A written result for each check, with the exact SHA. A miss is FAIL or BLOCKED, not a silent skip. This package is what actually verifies gate 5; earlier emulator work does not.

**Depends on:** C2. **Files (estimate):** evidence notes for C5. **Needs Fahad OK:** yes (test accounts; he may also run the session).

### C4 — Fix rehearsal defects

**What to do.** Fix every defect found in C3 and re-run the affected checks between 24 and 26 December. This uses the schedule buffer.

**Acceptance.** Affected checks pass on a new exact head, or remaining issues are named as launch blockers.

**Depends on:** C3. **Files (estimate):** whatever the defects touch. **Needs Fahad OK:** no to open fix PRs; yes to merge them.

### C5 — Gate 5 evidence, rollback plan, and Fahad's sign-off

**What to do.** Publish the gate 5 evidence PR in the existing format, name the rollback owner and plan, and get Fahad's sign-off before the freeze. Do not call gate 5 passed without that sign-off.

**Acceptance.** Evidence is on `docs/PILOT_READINESS.md` (existing format), rollback is written, and Fahad has signed off.

**Depends on:** C3, C4. **Files (estimate):** `docs/PILOT_READINESS.md`, `docs/HOSTED_RELEASE.md` if needed, `CHANGELOG.md`. **Needs Fahad OK:** yes (merge and sign-off).

### C6 — Code freeze

**What to do.** Soft freeze Saturday 26 December (rehearsal-defect fixes only). Hard freeze Monday 28 December. Record the frozen SHA.

**Acceptance.** The frozen SHA is written down and no unrelated PRs merge after the hard freeze.

**Depends on:** C5. **Files (estimate):** a line in `docs/PILOT_READINESS.md` or `CHANGELOG.md`. **Needs Fahad OK:** no, once sign-off exists.

### D0 — Production go/no-go on the frozen SHA

**What to do.** Fahad, with the PM, checks the sellable-ready list against the frozen SHA and says go or no-go. This is required before every production step.

**Acceptance.** A written go or no-go for that SHA.

**Depends on:** C6. **Files (estimate):** a short sign-off note. **Needs Fahad OK:** yes.

### D1 — Production env (Admin credential)

**What to do.** Fahad puts the production Admin credential into the production Vercel project himself. Names only in docs (`SHONCHOY_PROD_ADMIN_CREDENTIALS_JSON` or the name B5 actually shipped). No value in chat or git.

**Acceptance.** Production runtime can start with the fail-closed guard. Staging env is unchanged.

**Depends on:** D0, B5. **Files (estimate):** none. **Needs Fahad OK:** yes (env).

### D2 — Production rules and indexes deploy

**What to do.** Deploy `firestore.rules` and `firestore.indexes.json` to `gen-lang-client-0316658005` (named database) only after D0, with Fahad's approval of the exact command. This lock-down applies to the project old clients still use, so it must follow B-2 and the go decision.

**Acceptance.** Production rules and indexes match the frozen SHA. The exact command and time are recorded.

**Depends on:** D0. **Files (estimate):** none. **Needs Fahad OK:** yes (deploy).

### D3 — Production deploy of the frozen SHA

**What to do.** Deploy the exact frozen SHA, smoke-test with approved records only, and keep the previous artifact for rollback.

**Acceptance.** The production URL serves that SHA. Smoke checks pass. Rollback to the previous artifact is possible.

**Depends on:** D1, D2. **Files (estimate):** none. **Needs Fahad OK:** yes (deploy).

### D4 — Launch

**What to do.** On 1 January 2027, with D3 and a live payment account (F3), put the sales page live and allow outreach, only after Fahad's OK.

**Acceptance.** The public sales page is up, or Fahad has delayed it in writing.

**Depends on:** D3, F3. **Files (estimate):** sales-page repo or site as decided in E7. **Needs Fahad OK:** yes (anything public).

### E1 — Bangla i18n for the core flow only

**What to do.** Complete Bangla for Quick Sale, invoices, payments, customers, inventory, day-end, account/export, onboarding, and error messages. Split: screens B-2 does not touch can start now; screens B-2 changes wait for B7. Leave Analytics detail, Workspace and admin corners to POST-6.

**Acceptance.** The core flow is usable in Bangla on a phone-width viewport with synthetic data. `npm run verify` stays green.

**Depends on:** the #31 design (PASS WITH CONDITIONS); B7 for files B-2 changes. **Files (estimate):** `i18n.ts`, the listed screen components, server-down and error strings. **Needs Fahad OK:** yes (merge).

### E2 — Privacy policy and terms pages

**What to do.** Draft privacy policy and terms covering data held, Firebase/Vercel, no sale of data, deletion and export, support contact, and subscription and refund terms at ৳500/month and ৳5,000/year. Fahad reviews (optional local lawyer read). Then add the pages to the app.

**Acceptance.** Drafts exist by 11 December, Fahad has approved by 19 December, and the pages are live in the app by 22 December (hard 26 December). No invented legal claims beyond what Fahad approved.

**Depends on:** A6. **Files (estimate):** new legal page components or routes, footer/account links, `i18n.ts`. **Needs Fahad OK:** yes (public).

### E3 — Workspace screens default-off for launch

**What to do.** Add a switch so Workspace screens are off by default at launch. Keep the screens in the code. Do not merge #15.

**Acceptance.** A new shop does not see Workspace as on unless it is explicitly enabled. Existing behaviour is covered by a test.

**Depends on:** A6. **Files (estimate):** Workspace entry, account settings, a small flag, tests. **Needs Fahad OK:** yes (merge).

### E4 — License claim fix

**What to do.** After A6 (product is **not** open source): remove the “open-source” claim from `metadata.json`, `index.html`, and any other user-facing description. Do **not** add an OSS LICENSE. Required before the public sales page.

**Acceptance.** No public “open-source” claim remains; no OSS LICENSE file is introduced.

**Depends on:** A6. **Files (estimate):** `metadata.json`, `index.html`, related docs/config. **Needs Fahad OK:** yes (merge).

### E5 — Support path and owner onboarding guide

**What to do.** Write a Bangla quick start: how to export, and who to contact. Public contact details need Fahad's OK.

**Acceptance.** A new owner can start a shop and export a backup from the guide alone.

**Depends on:** B10. **Files (estimate):** `docs/OPERATOR_GUIDE.md` or a new onboarding doc, in-app help links. **Needs Fahad OK:** yes (public contact details).

### E6 — Issue #30 with a real shop owner, synthetic data only

**What to do.** On the staging preview, at 320px, walk through the repeat-customer picker and Bangla copy with a real shop owner, using **synthetic data only**. Prepare a script that also asks about counter connectivity. If connectivity is poor, offline becomes a must-have and the launch scope is re-cut with Fahad (see POST-2). Needs a bypass link or an in-person demo if Vercel SSO would block the owner.

**Acceptance.** #30 is done or consciously waived in writing. The connectivity answer is recorded.

**Depends on:** C2. **Files (estimate):** notes, possibly small UI copy fixes. **Needs Fahad OK:** yes (real-shop contact). Real data needs a separate explicit OK and is not part of this package.

### E7 — Sales page and outreach drafts

**What to do.** Draft a sales page and outreach copy in Bangla and English at ৳500/month and ৳5,000/year. Drafts only. Nothing is sent or published before 1 January, and not then without Fahad's OK.

**Acceptance.** Drafts exist by 18 December and Fahad has approved them by 29 December.

**Depends on:** A6, E4. **Files (estimate):** draft files in docs or a site folder, not a live URL. **Needs Fahad OK:** yes (public, outreach).

### E8 — Identify the first pilot shop (no contact yet)

**What to do.** After gate 5 sign-off, Fahad identifies a first pilot shop. No outreach and no data in this package.

**Acceptance.** A shop is named internally, with no contact made until a later OK.

**Depends on:** C5. **Files (estimate):** none in the public repo. **Needs Fahad OK:** yes (real-shop contact). Real data needs a separate explicit OK.

### E9 — First real shop onboarding (after launch)

**What to do.** From 2 January 2027, onboard the first real shop only with Fahad's explicit OK for real data.

**Acceptance.** The shop is on the production SHA with billing instructions, or the step is deferred in writing.

**Depends on:** D3. **Files (estimate):** none required. **Needs Fahad OK:** yes (real data). **Deferred past launch.**

### F1 — Billing method decision

**What to do.** Fahad confirms the launch billing method: manual bKash/Nagad collection, a subscription ledger (Google Sheet), and an admin-set plan field. No payment-gateway integration at launch.

**Acceptance.** A written yes to this method, or a written alternative.

**Depends on:** A5. **Files (estimate):** none. **Needs Fahad OK:** yes (money).

### F2 — Subscription ledger template and plan-state rules

**What to do.** Write the sheet template (shop, owner UID, phone, plan monthly/yearly, start date, amount, method, TrxID, received date, paid-through date, status, next reminder, notes) and the plan-state rules: trial (14 days if A6 agrees), paid at ৳500/month or ৳5,000/year, reminders at 7 days, 3 days and the due date, 7 days of grace, then 30 days read-only (view, export and backup only), then locked with a pay message. Data is never deleted. Paying restores access immediately. Tell owners that billing is manual.

**Acceptance.** The template and rules are written and match A6.

**Depends on:** F1. **Files (estimate):** a docs page or sheet template, not live credentials. **Needs Fahad OK:** no to draft the template.

### F3 — Payment account live and a small self-test

**What to do.** After the PRA (or agreed alternative) is approved, go live and test with a small self-payment. Write payment instructions (number or QR, TrxID capture). Hard date 22 December.

**Acceptance.** A test receipt with a TrxID exists, and shops can be told how to pay. Hope Theory authorized interim personal number **01670944800** for product/docs copy (7 Dec 2026); keep gateway automation out of launch.

**Depends on:** A5. **Files (estimate):** instructions draft. **Needs Fahad OK:** yes (money).

### F4 — Receipt and reminder templates (drafts only)

**What to do.** Draft Bangla and English templates: payment receipt with TrxID, T-7, T-3, T-0, grace and read-only notices. Do not send them.

**Acceptance.** Drafts exist. Nothing has been sent.

**Depends on:** F2. **Files (estimate):** docs or a templates folder. **Needs Fahad OK:** yes before any send.

### F5 — Plan record in Firestore (admin-written)

**What to do.** Specify `users/{uid}/plan`, writable only by server or admin, readable by the owner. The rules entry rides with B-2. Fahad sets the field from the Firebase console for the first shops.

**Acceptance.** The rule is in the B-2 (or a follow-up) rules file. Owners can read their plan; they cannot write it.

**Depends on:** B4. **Files (estimate):** `firestore.rules`, a short spec note. **Needs Fahad OK:** no for the rule itself; console writes for first shops are his.

### F6 — Entitlement banner and server-side write check

**What to do.** Small PR: banner for trial, grace and read-only; server-side check on ledger writes so read-only is real (only meaningful after B-2). Never block export or read. Stretch date 24 December; **hard date 10 January**, before the first trial ends. Not a launch blocker if plan state is still a console field plus the sheet.

**Acceptance.** A read-only shop cannot create a sale or payment through the API, and can still export.

**Depends on:** B7, F5. **Files (estimate):** server ledger guards, a banner component, tests. **Needs Fahad OK:** yes (merge). **Deferred past launch unless the stretch lands.**

### F7 — Tax and bookkeeping check

**What to do.** Fahad checks VAT and income tax on subscription income, and how shops will be invoiced, with an accountant.

**Acceptance.** A written note on what is needed for the first paying shops.

**Depends on:** none. **Files (estimate):** none in the repo. **Needs Fahad OK:** yes.

### F8 — Admin `plan:set` tool and gateway automation

**What to do.** After launch, when there are about 15–20 shops or about three hours a month of billing admin: an Admin SDK `plan:set` script, then consider bKash PGW, bKash Subscriptions, or SSLCommerz. Ask providers in writing about recurring support first. Trade licence and other documents will be required.

**Acceptance.** Fahad can set a plan without the Firebase console, or a gateway project is explicitly started.

**Depends on:** first 15–20 shops. **Files (estimate):** a server script, later a gateway module. **Needs Fahad OK:** yes (money). **Deferred past launch.**

### POST-1 — PR C: receipts, performance, paging, 120-day window

**What to do.** After launch: receipt text and print/share, performance and code splitting, paging, and the 120-day day-end window fix. None of these is a correctness gate for a first shop.

**Acceptance.** Separate review PRs with tests. Day-end still correct inside the current window until the window fix ships.

**Depends on:** after launch. **Files (estimate):** receipt components, bundling, query/index files, day-end. **Needs Fahad OK:** yes (merge). **Deferred past launch.**

### POST-2 — Offline Quick Sale / outbox, only after the lost-sale fix

**What to do.** Do not ship the outbox without the lost-sale fix (`saleOutbox.ts`: never auto-discard, retry transients, flag refusals). Launch handles server-down with a message, a kept form, a stable `requestId`, and a paper fallback (B4/B10). If E6 shows poor counter connectivity, this moves to must-have and the launch scope is re-cut with Fahad (target then about 15 January).

**Acceptance.** No lost sale on a retry; refusals are visible; tests cover a lost response.

**Depends on:** after launch, unless E6 recuts the scope. **Files (estimate):** `saleOutbox.ts`, outbox UI, tests. **Needs Fahad OK:** yes (merge, and any recut). **Deferred past launch by default.**

### POST-3 — Payment gateway automation

**What to do.** After launch, automate collection only when manual billing is no longer enough. See F8.

**Acceptance.** A written provider choice and a review PR, or a decision to stay manual.

**Depends on:** after launch. **Files (estimate):** billing integration, never secrets in git. **Needs Fahad OK:** yes (money). **Deferred past launch.**

### POST-4 — VAT / Mushak mode

**What to do.** Keep VAT mode off and isolated through launch. A later enablement needs a consultant review and a VAT-registered pilot.

**Acceptance.** VAT remains off in production until Fahad approves a separate project.

**Depends on:** after launch. **Files (estimate):** existing isolated VAT paths only. **Needs Fahad OK:** yes. **Deferred past launch.**

### POST-5 — AI advisor (stays off)

**What to do.** Leave the advisor off through launch. Any later enablement is a separate approval, including data handling and `GEMINI_API_KEY`.

**Acceptance.** The advisor is unconfigured on the launch SHA.

**Depends on:** after launch. **Files (estimate):** none for launch. **Needs Fahad OK:** yes. **Deferred past launch.**

### POST-6 — Bangla i18n of secondary screens

**What to do.** After E1, translate Analytics detail, Workspace screens and admin corners.

**Acceptance.** Those screens are complete in Bangla. Core flow is already done in E1.

**Depends on:** E1. **Files (estimate):** remaining components, `i18n.ts`. **Needs Fahad OK:** yes (merge). **Deferred past launch.**

---

## Billing at ৳500/month or ৳5,000/year

Launch billing is **manual bKash/Nagad**, a subscription sheet, and a plan field Fahad sets. That is enough for the first shops. Gateway automation is POST-3 / F8.

**Interim receive number (Hope Theory A6, 7 Dec 2026):** personal bKash/Nagad **01670944800** (same for both for now). Product copy lives in Account → Shonchoy subscription and the Terms draft; shops send TrxID + shop name to hopetheorylabs@gmail.com / 01718463471. No payment-gateway API at launch.

Needed for the first paying shop: F1–F5, E2, F7. The entitlement PR (F6) can wait until 10 January. Yearly-plan mechanics beyond the stated price can wait.

Reminders, if sent, are drafts first and are sent only by Fahad after he approves the text.

---

## Approval calendar (Fahad)

Roughly 7–8 hours over 3½ weeks, in short daily windows, longer on 21–24 December and 28–30 December.

| Date | Fahad actions |
| --- | --- |
| 8–9 Dec | Finish staging Firebase console setup (A4); open the bKash Personal Retail Account (A5); close #15 if he agrees (A7); standing merge instruction (A8); billing method (F1) |
| 11–12 Dec | Decision batch (A6); review privacy and terms drafts (E2). Day-end credit-note rule (A9) is already approved. |
| 12–14 Dec | Merge B-1, or a pre-authorized merge (B3); Vercel Preview env; approve the early smoke preview (C0) |
| 18–20 Dec | Merge B-2 and the production guard (B7); approve legal pages; payment account live (F3); Bangla i18n merge (E1) as it is ready |
| 21–23 Dec | Staging rules/index deploy (C1); staging preview (C2); two test accounts (C3); #30 session (E6) if approved |
| 24 Dec | Gate 5 sign-off (C5) |
| 28 Dec | Production go/no-go (D0); review sales page and outreach copy (E7) |
| 29–31 Dec | Production env (D1); production rules/indexes (D2); production deploy (D3); accountant check (F7) |
| 1 Jan 2027 | Go public (D4) |

Nothing in C0–C2 or D1–D4 is authorized by this document or by a PR merge alone.
