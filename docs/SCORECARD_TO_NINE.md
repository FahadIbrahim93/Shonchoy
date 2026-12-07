# Scorecard plan: every audit dimension ≥ 9/10

**Purpose:** Turn the [6 Dec audit](AUDIT_2026-12-06.md) (overall 5.9) into a factual path where each dimension can honestly score **≥ 9/10** before selling Shonchoy to clients.  
**Execution vehicle:** [ROADMAP.md](ROADMAP.md) packages (1 Jan 2027 sellable launch) **plus** the accelerations below where the launch cut alone would leave a dimension below 9.  
**Ledger authority:** draft [#31](https://github.com/FahadIbrahim93/Shonchoy/pull/31) revision 2 (passed). Do not reopen settled decisions D1–D7.

This document is not merge, deploy, hosted-env, or real-shop authorization. Packages marked **Needs Fahad OK** in the roadmap stay blocked until he approves.

---

## Definition of a 9

A dimension scores ≥ 9 only when **all** of the following are true for that dimension:

1. The acceptance rows below are met on an exact SHA.
2. Evidence is recorded (verify / emulator / CI URL / hosted runbook entry as applicable).
3. No critical or high finding from the audit remains open for that dimension (mediums may remain only if explicitly waived in writing).

---

## Dimension → packages → acceptance

| Dimension | Now | Target packages | Acceptance that proves ≥ 9 |
| --- | --- | --- | --- |
| **Security** | 5 | **B1, B4/B7** (server ledger + rules lockdown); **B5** production credential guard; **C1–C5** Gate 5 | Client cannot create/update/delete invoices, payments, counters, keys, credit notes, or stock quantity. Cancel issues numbered CN and restocks. Auth-emulator token tests in CI. Staging (then prod) rules deployed only with Fahad OK. |
| **Architecture** | 5 | **B1, B4**; `createApp` + Vercel entry; client via `ledgerApi.ts` | Browser is read + non-money catalog/contact edits only. Money/stock/archive go through authenticated Express. Server-down UX: no false success. |
| **Tests** | 8 | **B1** Auth + server-ledger + rate-limit suites; **B4** deny-rule red checks + export/restore; **B9** gates 2–4 on merged head; **C3–C5** Gate 5 | Existing 15 emulator cases stay green; new server suites green; Auth ID-token cases in CI; hosted Gate 5 evidence on exact SHA. |
| **Code quality** | 5 | **B4** cutover shrinks store write surface; **N1** (below) split `WorkspaceView` / `Modals`; avoid new god files in B1 | No file > ~800 lines on money/UX critical paths without a written waiver. Money modules are small, named, and tested. |
| **Performance** | 4 | **N2** (below) lazy routes + chunking; **N3** listener windows / paging (pull forward from POST-1) | Initial JS gzip < 200 kB for shell; Workspace/Analytics lazy; listeners not holding unbounded historical invoices/payments without a window or page. |
| **Readability** | 6 | **B4** server-down + cancel copy; **E1** Bangla core; remove silent swallows in touched files | No new empty `.catch(() => {})` on money paths; delete/cancel banners use `ledgerErrors`. |
| **Standards** | 7 | **B1** Vercel Express shape; **B5** fail-closed prod Admin loader; fix/remove unverified Gemini model before any advisor enable (**POST-5** stays off through launch) | Advisor remains off at launch. Production Admin credential path fail-closed. |
| **Team readiness** | 8 | Keep CONTRIBUTING gate; **B9/C5** evidence; refresh readiness counts when B/C land | Docs cite current test counts and SHAs; no stale “32 tests” claim after next readiness edit. |
| **Business alignment** | 6 | **E2–E5, E7, F1–F5, D0–D4**; **E3** Workspace default-off; **E6/#30** | Sellable-ready checklist in ROADMAP all true; billing path live; legal pages live; no real data before Fahad OK. |
| **Ops / i18n / deps** | 5 | **E1** core Bangla; **N4** structured request logs on ledger routes; keep `npm audit` clean; **B10** operator/TTL docs | All money error codes mapped en/bn; ledger routes log request id / uid / outcome without PII dumping; vuln count 0 on freeze SHA. |

---

## Accelerations beyond the current launch cut (optional)

The roadmap correctly defers some items past 1 Jan. SCORECARD accelerations N1–N4 are optional and pull a deferred item into the launch window only with Fahad's explicit OK. Without that OK, a dimension may stay honestly below 9:

### N1 — Split god UI modules (Code quality → 9)
- Split `components/WorkspaceView.tsx` by tab (`sheetsDrive` / `docs` / `comms`).
- Split `components/Modals.tsx` into invoice / payment / customer / item modals.
- Acceptance: each new file < 800 lines; behavior unchanged; verify green.
- **Schedule:** parallel with B4 from 12–18 Dec; merge before soft freeze (26 Dec).
- **Needs Fahad OK:** merge only.

### N2 — Lazy routes + Vite chunks (Performance → 9)
- `React.lazy` for Workspace, Analytics, Account-heavy panels; `manualChunks` for vendor / firebase / charts.
- Acceptance: shell route loads without Workspace/recharts or the Firestore SDK; build report shows shell gzip < 200 kB. **Measured 150.9 kB** on #36 step 2 (entry 103.1 + app/auth 32.7 + icons 7.7 + CSS 7.4; Firestore 148.1 and recharts 125.5 load after sign-in), enforced by `scripts/check-bundle-budget.mjs` in `npm run verify` and CI.
- **Schedule:** 18–22 Dec, before Gate 5.
- **Needs Fahad OK:** merge only.

### N3 — Listener window / paging (Performance → 9)
- Bound invoice/payment listeners (e.g. rolling Dhaka-local window or paged queries + indexes).
- Acceptance: emulator test with > N synthetic invoices does not require loading the full history for Overview/day-end; indexes declared (deploy with C1).
- **Schedule:** start after B4 cutover; hard before production freeze if selling claims “production scale.”
- **Needs Fahad OK:** merge; index deploy with C1.

### N4 — Structured ledger logging (Ops → 9)
- On `/api/v1/ledger/*` and restore: log `{ route, uid, requestId, outcome, ms }` (no customer PII, no tokens).
- Acceptance: unit/integration asserts logger called on success and 4xx/5xx; smoke still passes.
- **Schedule:** land inside B1 or immediate follow-up stacked on B1.
- **Needs Fahad OK:** merge with B1/B3.

---

## Critical path (engineering, autonomous where allowed)

```text
Audit (done @ b77b022)
  → B1 server ledger additive (open PR by 10 Dec; no second B-1 branch)
  → Checkpoint 1 + A9 (Fahad)
  → B3 merge B1 (Fahad)
  → C0 Vercel preview smoke (Fahad)
  → B4 cutover + N1/N2 in parallel
  → B5 production guard
  → B7 merge cutover (Fahad)
  → C1–C5 Gate 5 (Fahad-heavy)
  → N3 if not already in
  → D0–D4 production (Fahad-only)
  → Launch 1 Jan 2027
```

**Do not start a second B-1.** Continue/open the single B-1 implementation branch from current `main` using [#31](https://github.com/FahadIbrahim93/Shonchoy/pull/31) rev 2. Extend the #32 limiter; do not reimplement it. Do not treat #32 delete-and-restock as the long-term cancel model (D3).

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

Target freeze SHA for sellable claims: the Gate-5-signed revision after B7 + E1, plus any of N1–N4 that Fahad has explicitly approved, not `b77b022`.
