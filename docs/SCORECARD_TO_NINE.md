# Scorecard plan: every audit dimension ≥ 9/10

**Purpose:** Turn the [6 Dec audit](AUDIT_2026-12-06.md) (overall 5.9 @ `b77b022`) into a factual path where each dimension can honestly score **≥ 9/10** before selling Shonchoy to clients.  
**Execution vehicle:** [ROADMAP.md](ROADMAP.md) packages (1 Jan 2027 sellable launch) **plus** the accelerations below where the launch cut alone would leave a dimension below 9.  
**Ledger authority:** draft [#31](https://github.com/FahadIbrahim93/Shonchoy/pull/31) revision 2 (passed). Do not reopen settled decisions D1–D7.

This document is not merge, deploy, hosted-env, or real-shop authorization. Packages marked **Needs Fahad OK** in the roadmap stay blocked until he approves.

**Re-score tip (engineering only, 7 Dec):** [`cd1bbef`](https://github.com/FahadIbrahim93/Shonchoy/commit/cd1bbef) — stack #33/#34/#37/#41 + follow-ups #42. Post-merge CI: [47876190223](https://github.com/FahadIbrahim93/Shonchoy/actions/runs/47876190223). Local `npm test` **76/76**. Session critique: [SESSION_EVAL_2026-12-07.md](SESSION_EVAL_2026-12-07.md). **Overall ~7.4 / 10** (unweighted mean of “Now” below). **No dimension is claimed at 9** until its acceptance row is fully met (hosted rules / Gate 5 still open for Security, Tests, Architecture).

---

## Definition of a 9

A dimension scores ≥ 9 only when **all** of the following are true for that dimension:

1. The acceptance rows below are met on an exact SHA.
2. Evidence is recorded (verify / emulator / CI URL / hosted runbook entry as applicable).
3. No critical or high finding from the audit remains open for that dimension (mediums may remain only if explicitly waived in writing).

---

## Dimension → packages → acceptance

| Dimension | Now (`cd1bbef`) | Target packages | Acceptance that proves ≥ 9 |
| --- | --- | --- | --- |
| **Security** | **8** (repo lockdown + server CN cancel + Auth CI; **hosted rules not deployed**) | **B1, B4/B7** landed; **B5** landed; **C1–C5** Gate 5 still open | Client cannot create/update/delete invoices, payments, counters, keys, credit notes, or stock quantity. Cancel issues numbered CN and restocks. Auth-emulator token tests in CI. Staging (then prod) rules deployed only with Fahad OK. |
| **Architecture** | **8** (`ledgerApi` + `createApp` + Vercel entry on `main`; hosted preview unproven) | **B1, B4** landed; **C0** preview smoke still Fahad | Browser is read + non-money catalog/contact edits only. Money/stock/archive go through authenticated Express. Server-down UX: no false success. |
| **Tests** | **8** (76 unit; Auth + server-ledger + rate-limit + rules-deny in CI scripts; **Gate 5 missing**) | **B9** gates 2–4 on tip; **C3–C5** Gate 5 | Emulator suites green on exact tip; Auth ID-token cases in CI; hosted Gate 5 evidence on exact SHA. |
| **Code quality** | **7** (N1 splits landed; InvoiceDetailModal **820** waiver; `firestoreStore` still ~1787 lines) | Further store/App splits or waivers; keep money modules small | No file > ~800 lines on money/UX critical paths without a written waiver. Money modules are small, named, and tested. |
| **Performance** | **8** (N2 entry gzip ≈133 kB; N3 windows 400/200 in code; **indexes not hosted**) | **C1** index deploy | Initial JS gzip < 200 kB for shell; Workspace/Analytics lazy; listeners not holding unbounded historical invoices/payments without a window or page. |
| **Readability** | **7** (cancel/`ledgerErrors`; Bangla ক্যাশ; residual English-only edges) | **E1** finish core Bangla | No new empty `.catch(() => {})` on money paths; delete/cancel banners use `ledgerErrors`. |
| **Standards** | **8** (Vercel Express shape; B5 fail-closed prod Admin; advisor off) | Keep advisor off; verify Gemini id before any enable | Advisor remains off at launch. Production Admin credential path fail-closed. |
| **Team readiness** | **8** (CONTRIBUTING gate; this re-score; PILOT snapshot refresh) | **B9/C5** evidence on tip | Docs cite current test counts and SHAs; no stale “32 tests” claim after readiness edit. |
| **Business alignment** | **6** (ledger sellable-ready *code* path advanced; billing/legal/Workspace policy still open) | **E2–E5, E7, F1–F5, D0–D4**; **E3**; **E6/#30** | Sellable-ready checklist in ROADMAP all true; billing path live; legal pages live; no real data before Fahad OK. |
| **Ops / i18n / deps** | **7** (B10 operator/TTL; N4 ledger logs on routes; `npm audit` 0; E1 incomplete) | Finish **E1**; keep vuln 0 on freeze SHA | All money error codes mapped en/bn; ledger routes log request id / uid / outcome without PII dumping; vuln count 0 on freeze SHA. |

---

## Accelerations beyond the current launch cut (optional)

The roadmap correctly defers some items past 1 Jan. SCORECARD accelerations N1–N4 are optional and pull a deferred item into the launch window only with Fahad's explicit OK. Without that OK, a dimension may stay honestly below 9:

### N1 — Split god UI modules (Code quality → 9) — **merged** (#41)
- Split `components/WorkspaceView.tsx` by tab; split `components/Modals.tsx` into focused modals.
- Acceptance: each new file < 800 lines (InvoiceDetailModal **820**, written waiver); verify green. Residual: `firestoreStore` ~1787 lines.
- **Needs Fahad OK:** none for merge (done). Further store split optional.

### N2 — Lazy routes + Vite chunks (Performance → 9) — **merged** (#37)
- `React.lazy` for Workspace, Analytics, Account-heavy panels; `manualChunks` for firebase / charts.
- Evidence on tip: entry `index-*.js` gzip ≈ **133 kB** (< 200 kB shell budget).
- **Needs Fahad OK:** none for merge (done).

### N3 — Listener window / paging (Performance → 9) — **code merged** (#41); **indexes need C1**
- Live invoice/payment/credit-note listeners limited (`LIVE_LEDGER_LIMIT=400`, `OPEN_INVOICE_LIMIT=200`) + indexes in `firestore.indexes.json`.
- **Needs Fahad OK:** index deploy with C1 before claiming production-scale listener safety on hosted.

### N4 — Structured ledger logging (Ops → 9) — **merged with B-1**
- On `/api/v1/ledger/*`: log `{ route, uid, requestId, outcome, ms }` via `server/ledger/log.ts` (no customer PII, no tokens).
- **Needs Fahad OK:** none for merge (done).

---

## Critical path (engineering, autonomous where allowed)

```text
Audit (done @ b77b022)
  → B1 + B2 + N1/N2/N3/B5/B10 MERGED on main (cd1bbef / 0da96a2) ← you are here
  → C0 Vercel preview smoke (Fahad)
  → C1 staging rules + indexes deploy (Fahad)
  → B9 gates 2–4 evidence on tip
  → C3–C5 Gate 5 (Fahad-heavy)
  → E1 / billing / legal as scheduled
  → D0–D4 production (Fahad-only)
  → Launch 1 Jan 2027
```

**Do not open a second B-1 or B-2.** Ledger code is on `main`. Parallel stacks #35/#36/#39/#40 are closed. Do not treat #32 delete-and-restock as the long-term cancel model (D3); cancel is credit notes.

---

## Fahad-only blockers (engineering cannot fake these)

| ID | Why selling waits |
| --- | --- |
| A4 | Staging Firebase console config |
| A5 / F1 / F3 | bKash receiving account + billing method |
| A6 / A8 / A9 | Launch decisions, standing merge rule, CN presentation |
| C0 / C1 / C2 / C3 / C5 | Hosted preview, rules deploy, Gate 5, sign-off |
| D0–D4 | Production go/no-go, env, rules, deploy, public launch |
| E6 / E8 / E9 | Real-owner UX and first shop (synthetic first; real data only with explicit OK) |

---

## Re-score protocol

After each merged package that claims a dimension lift:

1. Re-run `npm ci && npm run verify` and the emulator CI script on the **exact** head.
2. Update this table’s “Now” column in a small docs PR with SHA + CI URL.
3. Refuse to claim 9 if a high/critical audit finding for that dimension is still open.

Target freeze SHA for sellable claims: the Gate-5-signed revision after C5 + E1 (and billing/legal as required), **not** `b77b022` and **not** `cd1bbef` alone. N1–N4 code is already on `main`; index deploy (N3) still needs C1.
