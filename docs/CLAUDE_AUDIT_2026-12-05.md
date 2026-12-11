# Independent financial-risk audit — Claude review, 5 December 2026

**Source:** Claude audit review supplied to the Shonchoy team on 5 December 2026.  
**Original assessed revision:** `64b6519` (the canonical `main` baseline identified in the contemporaneous review).  
**External score reported:** **4.5 / 10**. This is Claude's historical assessment, not a current score.  
**Purpose:** Preserve the original findings and remediation direction as an auditable historical baseline.  
**Status:** Historical source summary. The full original Claude artifact was not available in the repository during this documentation update; this document preserves the findings and plan recorded in the contemporaneous conversation, not a fabricated verbatim transcript.

## Executive assessment

Claude's central conclusion was that Shonchoy's financial workflows had material integrity risks and should not be treated as safe for real merchant records until financial operations were moved behind trusted server-side controls and the ledger model was hardened.

The four principal findings recorded from that review were:

1. **Overpayments / payment amount integrity.** Payment handling could accept amounts that did not correctly constrain the outstanding invoice balance. Financial operations must reject zero, negative, excessive, duplicate, or otherwise inconsistent amounts at the trusted boundary.
2. **Customer matching by name alone.** A name is not a stable identity key. Similar names, spelling differences, and shared names can cause a payment or balance to be associated with the wrong customer. Matching must use stable identifiers and make ambiguity explicit.
3. **Deletable financial records.** Deleting invoices or other financial history can erase the audit trail and create stock/balance inconsistencies. Corrections should be represented as traceable reversals, credit notes, or adjustments rather than destructive edits.
4. **Client-controlled financial calculations.** A modified or hostile browser can submit fabricated totals, quantities, stock changes, or payment state. The server must derive authoritative values from trusted records and enforce invariants independently of the UI.

These are the source findings as captured in the 5 December review. They should not be read as a claim that every specific exploit was reproduced in the current revision.

## Claude's recommended recovery direction

The plan was organized as a staged recovery rather than a cosmetic patch:

- **Phase 0 — Immediate containment:** stop or constrain unsafe money paths; prevent destructive financial actions; add explicit validation and tests around the highest-risk cases; do not onboard real shop data while critical risks remain.
- **Phase 1 — Trusted backend:** move financial writes and calculations behind authenticated server-side endpoints; derive prices, totals, payment balances, stock changes, and ownership from trusted server/database state rather than browser-supplied values.
- **Phase 2 — Ledger redesign:** use immutable or append-only financial events; preserve invoice/payment history; implement corrections through explicit reversal/credit-note records; make stock and money changes atomic and auditable.
- **Phase 3 — MVP hardening:** strengthen authorization, customer identity matching, concurrency, error handling, observability, and adversarial tests; verify behavior under retries, races, partial failures, and hostile client requests.
- **Phase 4 — Protected deployment and pilot:** deploy only to an isolated staging environment after explicit approval; rehearse authentication, tenant isolation, checkout, payments, cancellation, backup/restore, server outage, rollback, and operator procedures using synthetic data; require sign-off before any real-shop pilot.

This phase list is a faithful summary of the contemporaneous plan recorded for the team. It is not represented as the exact original Claude wording.

## Subsequent implementation claim — not independently certified

A Phase 0 implementation handoff recorded:

- Claimed head: `5106b779b3e8292f63ea45620f521f92be13add7`
- Claimed base: `64b6519`
- Reported `npm run verify`: **42/42** tests (32 existing + 10 new).
- The contemporaneous handoff explicitly noted that the Firestore emulator suite had not been run locally.

**Repository verification result:** this SHA could not be resolved through the canonical repository's commit API when checked during the 11 December documentation update. No canonical PR or GitHub Actions run was found for that claimed head in the available review context. Therefore:

- Do not treat the Phase 0 commit as merged or present in canonical `main`.
- Do not treat the reported 42/42 as independently verified CI evidence.
- Do not infer that Phase 0's claimed code changes are present merely because later work may have addressed similar risks.
- Preserve the commit SHA as a historical claim for traceability; do not silently replace it with a different commit.

## Relationship to later canonical work

The canonical repository later accumulated a separate, evidence-backed engineering history:

- [Principal audit — 6 December 2026](AUDIT_2026-12-06.md) records a distinct audit of revision `b77b022`, with an overall score of 5.9/10 and concrete rule-level findings.
- [Scorecard to nine](SCORECARD_TO_NINE.md) records a later engineering re-score of approximately 7.4/10 at `cd1bbef`, while explicitly withholding a sellable-ready or ≥9 claim.
- The later ledger B-1/B-2 work and rules lockdown are described in [pilot readiness](PILOT_READINESS.md) and [the roadmap](ROADMAP.md). Those artifacts are separate from Claude's unverified Phase 0 commit.
- [Issue #74](https://github.com/FahadIbrahim93/Shonchoy/issues/74) tracks selective integration of reviewed fork capabilities. It is not a substitute for the original financial-risk recovery plan.

## How to use this audit

Use this document as the historical risk baseline when reviewing financial correctness. For current release status, use [PILOT_READINESS.md](PILOT_READINESS.md), [roadmap](ROADMAP.md), and the exact-SHA CI evidence linked there. For current work on the fork integration, use [issue #74](https://github.com/FahadIbrahim93/Shonchoy/issues/74).

**No merge, deployment, Firebase rules change, production-data operation, or real-shop pilot is authorized by this document.**
