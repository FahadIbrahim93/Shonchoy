# Gate 5 blockers — scope, options, effort, risk

**Baseline.** `6acf8809122a3fae998b29592f041eb22c1c8667` (the rehearsal SHA in [GATE5_RUN_PACK.md](GATE5_RUN_PACK.md)). Every claim below was read in the repo at that SHA, not inferred from the pack.

**Status of this document.** Scoping only. Nothing here is implemented, and no claim here changes the run pack's result rows until the work lands and is re-evidenced.

Two rows of the Gate-5 rehearsal cannot be driven in a browser at `6acf880`: **row 11 (full restore)** and the replay half of **row 5 (partial receipt + dues)**. They are blocked for different reasons, and only one of them is really a missing screen.

| Blocker | What is actually missing | Smallest fix that unblocks the row | Estimate | Risk |
| --- | --- | --- | --- | --- |
| Restore (row 11) | A control that reads a backup file and calls the API that already exists | One Account-screen control + one extracted client helper (~90 lines) | **4–6 h** | Low–medium (no server change; empty-shop-only limits blast radius) |
| Payment replay (row 5) | A correct statement of what the product guarantees — *not* a `requestId` | Fix the checklist wording; optionally add a visible retry + "already saved" message (~40 lines) | **1–2 h** docs-only, **3–4 h** with UI | Low |

Neither needs a schema, rules or migration change. Neither needs the other.

---

## A. Minimal browser restore path

### What already exists

- **Server side is complete.** `POST /api/v1/restore` — `server/app.ts` (route `requireAuth` → `perOwner(10 min, 5, 'restore', 'fail-closed')` → `express.json({ limit: '4mb' })`), handler in `server/restoreLedger.ts`. It requires a verified owner (403 otherwise), validates a v1/v2 backup, refuses a foreign `businessProfile.uid`, a receipt with no invoice, a credit note with no invoice, duplicate ids, a conflicting payment retry key, and **any non-empty ledger** (`Full restore requires an empty shop ledger.`), and it is idempotent through a `users/{uid}/restores/{fingerprint}` receipt (`{restored:false}` on a repeat).
- **The client call exists too**, just in the wrong place: `components/workspace/workspaceSheetsHandlers.ts:241` already posts the parsed file with `Authorization: Bearer <await user.getIdToken()>` and handles `result.restored`.
- **Export exists in the Account screen** (`components/AccountView.tsx:932`, `handleExportBackup`, v2 payload). The Account screen has no import/restore control and does not import `services/firebase`.

So the gap is ~90 lines of UI + one extracted helper, not a feature.

### The constraint that decides the design

Restore is **empty-shop-only**. The rehearsal shop is populated by rows 3–10, so pressing Restore after them always returns 409 by design. A new button therefore cannot turn row 11 green *as the pack is currently ordered* — the row has to move earlier, or run in a second shop. This matters more than the code estimate, and it is the decision Fahad actually has to make.

Two ways to evidence row 11 in a browser once the control exists:

1. **Re-order (recommended).** Immediately after sign-in (pack row 2, shop still empty): Export → Restore the same file → expect `restored: true`; press again → `restored: false`. This exercises auth, the 4 MB parser, validation, the transaction, the receipt and the no-op repeat, and needs no new product surface. Data fidelity (restored totals reconcile) stays emulator-evidenced, because there is still no way to empty a non-empty shop.
2. **Second account.** Same as above in owner B's empty shop. Adds a sign-out/sign-in pair for no extra coverage. Not worth it.

### Options

| # | Option | Effort | Risk | Verdict |
| --- | --- | --- | --- | --- |
| R0 | Ship nothing; keep row 11 BLOCKED with emulator evidence | 0 | A shop that loses its ledger has no in-product recovery; support-only via the API. That is a real sellability gap, not just a test gap | Acceptable for a pilot, weak for "enterprise-grade" |
| **R1** | **Account screen: "Restore from backup" (ফাইল থেকে হিসাব ফেরান)** | **4–6 h** | Low–medium | **Recommended** |
| R2 | R1 + a way to empty a shop so restore can run on live data | 3–5 d + product/legal sign-off | High: `firestore.rules` denies client deletes, restore reuses a leftover invoice counter, and deleting money records is its own safety problem | Not pre-launch |
| R3 | Turn on the Workspace Drive inspector and use it | 0 code | Requires Google Drive consent and the Workspace scopes launch deliberately keeps off; contradicts "Workspace: unused" in the pack; the operator must browse Drive first | Not recommended |

### R1 — what it touches

| File | Change |
| --- | --- |
| `services/restoreBackup.ts` (new) | Move the fetch out of `workspaceSheetsHandlers.ts:241`. Read the file as text, reject > 4 MB before upload (the server's `express.json({limit:'4mb'})` answers 413 with a non-JSON body), `JSON.parse` to fail early on a wrong file, POST, and map status → message (400 invalid path, 403 unverified, 409 conflict text, 413 too large, 429 wait, 503 fail-closed limiter store) |
| `components/AccountView.tsx` | Hidden `<input type="file" accept="application/json,.json">`, a secondary button beside Export, confirm step, busy state, result banner showing `restored` and, on success, a "reload to see restored records" prompt. Import `auth` from `services/firebase` for `getIdToken()` |
| `i18n.ts` | ~8 keys in the `en` and `bn` blocks (`restoreBackup`, `restoreBackupDesc`, `restoreConfirm`, `restoredNow`, `alreadyRestored`, `restoreFailed`, `fileTooLarge`, `restoreNeedsEmptyShop`) |
| `components/WorkspaceConfirmModal.tsx` or a small local dialog | Reuse as-is: `WorkspaceConfirmRequest` is generic (`title`, `description`, `items`, `destructive`, `onConfirm`). No change needed if the request shape is reused |
| `tests/` | One unit test over the new helper's status→message mapping (no network, no emulator); the existing `tests/pilot-gates.integration.mjs` gate 4 already covers server semantics |

Server, rules, indexes: **no change**.

### Risks and mitigations

| Risk | Mitigation |
| --- | --- |
| An owner imports the wrong file and expects a merge | Copy must say restore is all-or-nothing and only into an empty shop; the server refuses anything else, so the bad case is a 409 with no writes |
| A 4 MB+ export (years of records) fails at the edge | Check size client-side first and say so in Bangla and English; the failure is detectable and harmless |
| Post-restore screens look empty because the client only subscribes to recent/open invoices (`App.tsx:231` → `subscribeOwnerStore`) | On success, tell the owner to reload, and verify counts before recording PASS |
| Rate limit is 5 per 10 min and fail-closed | Show the wait message on 429; do not let the test pass by hammering |
| Business profile is not restored (restore never writes `users/{uid}`) | Correct by design — the shop shell belongs to the owner, not the backup. State it in the doc so nobody files it as a bug |

### Acceptance for R1 (all before any PASS)

Export → restore into the same empty shop → `restored: true`; immediate repeat → `restored: false`; restored counts and the invoice counter appear after reload; a foreign-owner file and a non-empty shop each return 409 with the server text; a 5 MB file is refused client-side; both locales render; `npm run verify` green; emulator gate 4 still green.

---

## B. Payment replay

### The finding that changes the framing

The checklist says "no duplicate receipts when the same `requestId` is replayed". **Payments have no `requestId` anywhere**, and that is not an oversight:

- `server/ledger/schemas.ts` — `paymentBodySchema` is `{ invoiceId, method, transactionId, amount }`. Zod strips unknown keys, so a `requestId` sent today is silently ignored.
- `server/ledger/adminStore.ts:643` — `recordPayment` keys its idempotency marker on `paymentTransactionKey(cleanTxn)`, i.e. `sha256(normalizeTransactionId(txn))` (`domain/ledgerKeys.ts:21`), and returns `{ replayed: true }` when the same invoice/method/amount repeats.
- `server/ledger/routes.ts:159` — the request log keys payments by `transactionId`, deliberately unlike sales/cancel/stock, which key on `requestId`.
- Client mirror: `services/firestoreStore.ts:1708` (`recordPaymentAtomic`) does the same hash for the direct-Firestore path; `services/ledgerApi.ts:146` posts it and the `PaymentApiResult` already carries `replayed`.

So **the invariant already holds and is reproducible by hand today**: submit a payment whose request fails (or is re-sent), then submit the same invoice + method + amount + transaction ID again. The server returns the same `paymentId` with `replayed: true` and writes no second receipt.

What is genuinely missing is only (a) correct wording in the Gate-5 docs, and (b) any feedback that the second attempt replayed rather than created.

### Options

| # | Option | Effort | Risk | Verdict |
| --- | --- | --- | --- | --- |
| **P0** | **Correct the row: "same transaction ID replayed", evidence via `tests/server-ledger.integration.mjs` + `npm run test:auth-emulator`, and drive it by hand with Save pressed twice** | **1–2 h docs** | Low; removes a false requirement | **Recommended minimum** |
| P1 | P0 + in `RecordPaymentModal`, keep the last failed payload, add a distinct **"Retry the same payment"** control, and surface `replayed` as "This receipt was already saved" (return the result from `recordPaymentAtomic` instead of discarding it) | 3–4 h | Low: retry is idempotent by construction, no server change | Recommended if the pilot wants a visible affordance |
| P2 | Give payments a `requestId` like sales (schema, `adminStore`, `ledgerApi`, client, tests) | 1.5–2 d | High: touches money idempotency and the existing `paymentKeys` collection, which restore also rebuilds from transaction-ID hashes; two keys per receipt or a key-format change | Not justified pre-launch |

### Why P0 is honest, not a dodge

`tests/server-ledger.integration.mjs` already asserts the replay: same input twice → one receipt, `replayed: true`, unchanged `amountPaid`. `tests/pilot-gates.integration.mjs` drives the same path through the real store under rules. Row 5's first half (partial receipt leaves dues, settle the rest) is fully manual and unaffected. Only the "retry" wording was asking for something the product deliberately does not have.

### P1 details and risks

| Item | Note |
| --- | --- |
| State | `RecordPaymentModal` already keeps its fields on error, so Save *is* a retry; P1 adds a named control and honest feedback, not new behaviour |
| Wiring | `App.tsx:417` `handleRecordPayment` drops the result; return `PaymentApiResult`→`recordPaymentAtomic`→`onSubmit` so the modal can show `replayed` |
| Copy risk | `services/ledgerErrors.ts` says "Nothing was saved" on a 10 s timeout, which can be false when the POST committed. The transaction-ID key makes the retry safe, but the copy should say "We could not confirm it was saved. Retrying with the same transaction ID will not create a second receipt." |
| Operator risk | A *mistyped* transaction ID cannot be retried away — it needs a different correction path. Say so in the operator guide rather than in the modal |

---

## C. Recommendation and sequencing

1. **P0 now (1–2 h, docs):** fix rows 5 and 11 wording in [GATE5_RUN_PACK.md](GATE5_RUN_PACK.md), [GATE5_CHECKLIST.md](GATE5_CHECKLIST.md), [GATE5_FAHAD_CHECKLIST.md](GATE5_FAHAD_CHECKLIST.md). Row 5 stops being blocked. Row 11 stays BLOCKED until R1 ships.
2. **R1 then (4–6 h, one PR):** restore control. Move row 11 to just after sign-in so it can pass in the empty shop. Row 11 becomes PASS-able in a browser; data-fidelity reconcile stays emulator-evidenced until R2 exists (or forever, if Fahad accepts it).
3. **P1 only if wanted (3–4 h):** visible retry + "already saved". Nice-to-have; it does not block Gate 5 once P0 lands.
4. **R2 and P2 are post-launch**, and R2 needs a product and data-safety decision, not just code.

Totals: **~6–8 h** for the recommended path (P0 + R1), or **~10–12 h** with P1. All of it fits before 16 December without touching the billing branch.

### What this does not unblock

- No amount of front-end work lets a populated shop restore itself. Full data-fidelity restore on a live shop needs R2.
- Neither blocker touches PR [#56](https://github.com/FahadIbrahim93/Shonchoy/pull/56) or the plan model.
- Deploy, console steps and hosted evidence remain Fahad's; nothing here was run against staging.

---

## D. How the facts above were checked

Read at `6acf880`: `server/app.ts` (restore route), `server/restoreLedger.ts` (all conflict paths, receipt, counter, opening movements), `server/ledger/schemas.ts` (`paymentBodySchema` has no `requestId`), `server/ledger/routes.ts` (payments logged by `transactionId`), `server/ledger/adminStore.ts:643` (transaction-ID marker, `replayed`), `domain/ledgerKeys.ts` (`paymentTransactionKey`, `normalizeTransactionId`), `services/ledgerApi.ts` (`PaymentApiResult.replayed`), `services/firestoreStore.ts:1708` (client mirror), `components/modals/RecordPaymentModal.tsx` (no retry, fields survive errors), `components/QuickSaleDialog.tsx` (`requestId` via `openInvoiceForm`), `components/AccountView.tsx` (export at line 932, no restore, no `services/firebase` import), `components/workspace/workspaceSheetsHandlers.ts:241` (the existing restore fetch), `components/WorkspaceConfirmModal.tsx` (request shape is generic), `services/ledgerErrors.ts` (copy), `App.tsx` (`handleRecordPayment`, `subscribeOwnerStore`).

Estimates are one engineer, implementation only, excluding review. No file was modified for this document beyond adding it.
