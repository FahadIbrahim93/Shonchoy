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
| FR-11 | Rate limiting becomes ineffective during shared-store outage | High | Focused local per-instance fallback is proposed in PR #76. It supplements, not replaces, shared Firestore limits. PR remains unmerged; validate async middleware/error behavior and all CI before review. | Test shared-store success, denial, rejection, outage, local-store failure, Retry-After, and multi-instance limitations. Explicitly document that local fallback is not a global quota. |
| FR-12 | Receipt/WhatsApp output is inaccurate or unusable on real hardware | Medium | Receipt UI is proposed in PR #77; unit/E2E checks do not prove printer behavior. | Test 58mm and 80mm printers, A4 unaffected, Bangla glyphs, clipping, feed/cut, browser print preview, and WhatsApp message content on real devices. |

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
- Do not merge PRs #75–77 solely because they are documented here. Each requires its own review and explicit merge approval.
- No production deployment or production Firebase rules/configuration change is authorized by this register.

## Ownership and tracking

- Canonical fork-integration tracker: [issue #74](https://github.com/FahadIbrahim93/Shonchoy/issues/74).
- Historical Claude assessment: [CLAUDE_AUDIT_2026-12-05.md](CLAUDE_AUDIT_2026-12-05.md).
- Canonical 6 Dec principal audit: [AUDIT_2026-12-06.md](AUDIT_2026-12-06.md).
- Current hosted/pilot evidence: [PILOT_READINESS.md](PILOT_READINESS.md).
- Planned packages and dependencies: [ROADMAP.md](ROADMAP.md).
