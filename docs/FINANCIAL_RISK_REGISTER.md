# Financial integrity and security risk register

**Last reconciled:** 11 December 2026 (Asia/Dhaka)  
**Scope:** Financial correctness, tenant isolation, inventory integrity, and operational controls.  
**Source hierarchy:** current canonical code/tests and exact-SHA CI evidence first; dated audit documents second; fork/agent claims only as leads until independently verified.

This register consolidates the four high-level risks from the 5 December Claude review, the concrete findings in the 6 December principal audit, and the subsequent integration review. It is a working control register, not a claim that all risks are closed.

## Status definitions

- **Verified in repository:** implementation or test evidence exists in canonical source. Does not imply hosted deployment.
- **Mitigated — revalidation required:** later canonical work appears to address the risk, but the complete adversarial acceptance matrix or hosted proof is still outstanding.
- **Open / blocked:** required control is absent, unverified, or depends on an approval or external rehearsal.
- **Historical / not applicable:** finding describes an earlier revision; retain for traceability but do not treat as current without re-reproduction.

## Register

| ID | Risk | Severity | Current evidence / disposition | Required acceptance |
| --- | --- | --- | --- | --- |
| FR-01 | Overpayment, zero-payment, or inconsistent amount can alter a balance or grant value | Critical | Later canonical ledger work includes server-side money operations and installment bounds; the 6 Dec audit records that an installment cannot exceed invoice total. Treat Claude's original finding as **mitigated — revalidation required**, not closed. | Server tests for zero, negative, partial, exact, overpayment, duplicate retry, invalid invoice/owner, rounding, and concurrent payment. Assert invoice balance and payment ledger remain consistent after every case. |
| FR-02 | Customer association based on name alone can misapply money | High | The 6 Dec audit records that name-alone matching is refused by `services/customerMatch.ts`. **Verified in repository at the 6 Dec audited revision; recheck current head before release.** | Tests for same-name customers, spelling/phone changes, missing identifiers, ambiguous matches, and cross-owner references. Ambiguous matches must stop for explicit resolution; never silently attach money by display name. |
| FR-03 | Destructive deletion or mutation erases financial history | Critical | Later canonical design uses credit-note cancellation and payment immutability; the 6 Dec audit identified the earlier unpaid-invoice delete rule as unsafe and described the later ledger B-1/B-2 rules lockdown. **Mitigated in canonical design; hosted rules deployment remains unverified.** | Client cannot create/update/delete authoritative money records. Cancellation creates a numbered, traceable credit note and atomic stock reversal. Verify rules deployed to isolated staging before any production decision. |
| FR-04 | Browser-controlled totals, prices, quantities, or stock changes can be forged | Critical | The 6 Dec audit identified fabricated invoice totals, stock skipping, quantity rewrites, and counter manipulation in the earlier revision. Later server-ledger and rules-lockdown work is recorded in the canonical readiness/scorecard documents. **Mitigated in repository design; hosted enforcement not verified.** | Tampered SDK tests must fail for forged totals, prices, quantities, owner IDs, stock, counters, and payment state. Server derives values from trusted inventory/invoice records and applies atomic transactions. |
| FR-05 | Billing grants access despite zero/partial payment or invalid period | Critical | Found in reviewed SmokyTaz fork PR #8 during the 11 Dec integration review. Billing subsystem is not approved for porting as-is. | Before any billing launch: exact plan × period amount validation; explicit zero/partial/exact/overpayment policy; invalid period rejection; idempotent payment recording; tests. |
| FR-06 | Billing-store read failure permits writes (fail-open entitlement check) | Critical | Found in fork PR #8 review. Must not be imported. | Authoritative entitlement read failure blocks money writes; define safe read-only behavior; test timeouts, unavailable store, stale cache, and recovery. |
| FR-07 | Staff revocation is delayed across server instances | High | Fork PR #6 review found a 30-second positive membership cache with only local invalidation. Staff roles are not approved for porting until fixed. | Revocation takes effect across all instances within a documented bound; every owner/cashier API and Firestore path enforces role server-side. |
| FR-08 | Offline queue leaks customer/financial data or duplicates/losses sales | High | Fork PR #7 review found localStorage outbox containing customer details and sale values; sign-out does not clear unsent sales. Not approved for porting. | Document threat model, encryption/retention, shared-device behavior, sign-out/recovery, idempotency, stock/price conflicts, and real-device offline/online replay. No silent drop or duplicate. |
| FR-09 | Indexed lookup migration locks out older clients or corrupts legacy uniqueness | High | Fork PR #1 review found rules/backfill rollout and duplicate legacy SKU risks. Not ported. | Detect duplicate legacy identifiers first; stage rules + app/API compatibility; test two-instance backfill races; define old-client/reload and rollback behavior; measure cost/latency. |
| FR-10 | Consent wording is unapproved or consent is only client-enforced | High | Fork PR #5 review: legal copy is draft and consent not enforced on server writes. Not approved for activation. | Legal review; approved versions and timestamps; backend enforcement on every required write; tests for missing/expired/version-changed consent. |
| FR-11 | Rate limiting becomes ineffective during shared-store outage | High | **Mitigated in repository** by PR #76, merged as `a448e3d`: Firestore remains cross-instance authority; per-instance fallback is bounded to 10,000 active keys, expired keys are reclaimed, and fallback-store failure returns 503. The fallback is not a global quota. Main post-merge Ubuntu/Windows, emulator, E2E, secret scan, and aggregate CI all passed on `a448e3d`. | A stronger independent-client/shared-Firestore proof is ready in [PR #89](https://github.com/FahadIbrahim93/Shonchoy/pull/89); Ubuntu/Windows, emulator, E2E, secret scan, and aggregate CI passed. Keep issue #29 open until the test is approved, merged, and post-merge verified. Staging outage behavior remains unverified. Keep the per-instance limitation explicit. |
| FR-12 | Receipt/WhatsApp output is inaccurate or unusable on real hardware | Medium | **Merged** in PR #77 (`fe3f5e6`); Ubuntu/Windows, emulator, E2E, and receipt tests passed. Hardware output is not verified. The receipt currently reports the invoice's stored payment method, which represents the final method when multiple installments use different methods; review wording before merchant use. | Test 58mm/80mm printers, A4 unaffected, Bangla glyphs, clipping, feed/cut, browser print settings, and WhatsApp message content on real devices. Clarify multi-method receipts as “last payment by” or show a verified method breakdown. |
| FR-13 | Stale document counters can allocate invoice/credit-note numbers behind existing ledger history | High | Found during the 11 Dec source audit. PR #86 changes both server allocators to `Math.max(counter, persisted maximum) + 1` and adds sparse-ledger and concurrent-cancellation emulator tests. Ready for review; Ubuntu/Windows, emulator, E2E, secret scan, and aggregate CI passed on head `6304df5`. Not merged; separate approval required. | Verify sparse and restored ledgers, duplicate-number prevention, concurrent cancellations, idempotent retries, and exact main SHA after approved merge. |
| FR-14 | Backup restore can import inconsistent balances or lose credit-note line history | Critical | Found in `server/restoreLedger.ts`: restore previously accepted invoice/payment inconsistencies and omitted credit-note lines from the Zod schema/client record mapper. PR #88 validates before Firestore access, reconciles receipt sums and totals, checks references/business numbers/cancellation links, and preserves line snapshots. Ready for review; Ubuntu/Windows, emulator, E2E, secret scan, and aggregate CI passed on head `02f43e4`. Not merged; separate approval required. | Adversarial unit tests, emulator round-trip, legacy compatibility, generated bundle parity, and proof invalid backups leave the destination empty. No restore into production. |
| FR-15 | Malformed persisted invoice or inventory state can distort payments, refunds, or stock | Critical | Found during the 11 Dec source review. PR #91 adds a shared validator for invoice snapshots, totals, VAT, paid state, amountPaid, and completed receipts; cancellation rejects fractional/malformed lines and unsafe stock restoration; sale rejects malformed persisted stock/price and enforces the invoice cap independently of `expectedTotal`. Local `npm run verify`, Ubuntu/Windows verify, Firestore emulator, Auth emulator, E2E, secret scan, and aggregate CI passed on exact head `78ea899a38ee9cd662badc2837697feb1e4283a7`. PR is ready for review but unmerged; separate approval required. | Complete emulator and E2E CI on the exact final head; verify malformed-state no-write assertions and valid legacy invoice compatibility; separate approval before merge. |

## Non-negotiable financial invariants

1. **Server authority:** browser inputs are untrusted. The server derives authoritative prices, totals, payment balances, stock deltas, ownership, and record sequence.
2. **Atomicity:** invoice, payment, stock, and sequence changes that form one financial operation commit atomically or do not commit.
3. **Idempotency:** retries cannot create duplicate payments, invoices, cancellations, or stock movements.
4. **Append-only history:** posted financial facts are not destructively edited or deleted. Corrections are explicit, linked, and auditable.
5. **Tenant isolation:** every read and write is scoped to the authenticated owner/shop on the server and in Firestore rules.
6. **Fail-safe authorization:** inability to establish identity, role, entitlement, or authoritative state must not silently authorize a financial write.
7. **Evidence discipline:** a local pass, emulator pass, merged PR, hosted staging pass, and production release are distinct states.

## Release blockers

- Hosted staging rules/indexes/TTL and full Gate 5 rehearsal remain separate from repository code and require explicit owner approval.
- No real merchant data until the protected staging rehearsal and release decision are complete.
- Do not port fork billing, staff roles, offline queue, indexed lookup, or consent code without meeting the acceptance criteria above.
- PRs #75, #76, and #77 have been reviewed and merged individually. PRs #86 and #88 are new work and are not authorized for merge by the earlier #75–78 authorization; obtain separate approval after exact-head verification.
- Current Vercel staging project audit found Node.js 26.x configured while `package.json` declares Node 24.x; the latest main preview is stale and Vercel Authentication is enabled. Align the runtime and run an authorized protected-preview smoke before Gate 5.
- No production deployment or production Firebase rules/configuration change is authorized by this register.

## Ownership and tracking

- Canonical fork-integration tracker: [issue #74](https://github.com/FahadIbrahim93/Shonchoy/issues/74).
- Historical Claude assessment: [CLAUDE_AUDIT_2026-12-05.md](CLAUDE_AUDIT_2026-12-05.md).
- Canonical 6 Dec principal audit: [AUDIT_2026-12-06.md](AUDIT_2026-12-06.md).
- Current hosted/pilot evidence: [PILOT_READINESS.md](PILOT_READINESS.md).
- Planned packages and dependencies: [ROADMAP.md](ROADMAP.md).
