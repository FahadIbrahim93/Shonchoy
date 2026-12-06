# Ledger PR B — server write path, rules lockdown, credit notes

**Status:** design + branch scaffold. No deployment, no rules deploy, no merge.
**Base:** `main` at `6bd3355ac1e8552477f85a8ede5d741c8da5028e` (PR A, #27). Post-merge CI run
[47688683763](https://github.com/FahadIbrahim93/Shonchoy/actions/runs/47688683763) is green.
**Branch:** `feat/ledger-b-server-write-path`.

This is PR B of the three-part ledger rewrite named in PR A. PR A closed the three live rule
holes but kept the browser as the write path. PR B makes money integrity hold when the client
is buggy or tampered with, not only when it behaves. It is deliberately host-agnostic: it adds
no `vercel.json`, no deploy workflow and no host configuration.

## 1. Threat model

Today the browser writes invoices, receipts, stock and counters straight to Firestore. Rules
can prove ownership, field shapes, bounded values and cross-document consistency, but they
cannot sum a line-item array or recompute VAT, so they cannot prove that an invoice's `total`
equals `sum(items) + VAT`. A tampered or buggy client can therefore write a self-consistent
but wrong ledger. That is the remaining gap: not a malicious stranger (the app is one owner,
one shop), but a client bug or a modified bundle that silently stops the books reconciling.

PR B moves the three money-bearing writes behind an authenticated server that recomputes every
amount from inventory and the submitted quantities, then locks the browser out of those
collections. Reads stay on Firestore snapshots. Stock, customer and catalog writes stay in the
browser for this PR (see §5 residual risk).

## 2. Architecture

The existing Express server (`server.ts`, already the runtime for restore and the advisor) gains
an authenticated `/api/v1/ledger` route group. It uses the Firebase Admin SDK (already a
dependency) so its writes bypass security rules, and Firebase ID token verification (the
existing `requireAuth`). Every endpoint is `POST`, JSON, and idempotent through a client
`requestId`.

### Endpoints

| Endpoint | Body | Server does (one Firestore transaction, reads before writes) |
| --- | --- | --- |
| `POST /api/v1/ledger/invoices` | `{ requestId, customer: {id?, name, phone?, email?, address?}, items: [{itemId, quantity}], vatRate, paid, paymentMethod?, transactionId?, expectedTotal? }` | Replay `invoiceKeys/{sha256(requestId)}` if present. Read items, reject missing/insufficient stock. Read the shop's stored customers and match by explicit id, normalised phone or email (name alone → `shonchoy/customer-name-ambiguous`). Recompute unit prices from inventory; compute subtotal/VAT/total in integer poisha. Reject `expectedTotal` drift (`shonchoy/quick-sale-total-changed`). Allocate the next invoice number from `users/{uid}/counters/invoice`. Write invoice, optional full receipt (amount == total), retry key, stock decrements, customer create/update. |
| `POST /api/v1/ledger/payments` | `{ requestId, invoiceId, method, amount, transactionId }` | Replay `paymentKeys/{sha256(transactionId)}` if present. Read invoice, reject if paid (`shonchoy/invoice-settled`). Cap amount at remaining due in poisha (`shonchoy/payment-exceeds-due`). Write receipt, payment key, update `amountPaid`/`paid`/`lastPaymentId`. |
| `POST /api/v1/ledger/invoices/:invoiceId/cancel` | `{ requestId, reason? }` | Replay `cancelKeys/{sha256(requestId)}` if present. Read invoice + its receipts. Restore every line's stock. Write a `creditNotes` audit row. If `amountPaid == 0`, delete the invoice; otherwise mark it `cancelled` and keep all receipts. Never delete a receipt. |
| `POST /api/v1/restore` | unchanged | Existing Admin SDK restore. |

All endpoints return `{ error, code?, details? }` on failure with the same `shonchoy/*` codes the
UI already translates in `services/ledgerErrors.ts`.

### Money math

One shared module computes in whole poisha so floats never decide a total:

- `subtotalPoisha = round(sum(quantity * price) * 100)`
- `vatPoisha = round(subtotalPoisha * vatRate / 100)`
- `totalPoisha = subtotalPoisha + vatPoisha`
- stored values are `poisha / 100` (taka, two decimals), matching the current schema.

Server-side bounds mirror `firestore.rules`: 1–50 lines, positive integer quantities, price
`> 0`, total `<= 2_000_000_000`, VAT 0–100, owner string ≤ 128, text lengths as in the rules.

## 3. Rules changes (exact)

`firestore.rules`:

- `match /invoices/{invoiceId}` — keep `allow get` / `allow list` owner-scoped; replace
  `allow create`, `allow update`, `allow delete` with `allow create, update, delete: if false;`.
- `match /payments/{paymentId}` — keep `get`/`list`; replace `create` with `allow create,
  update, delete: if false;`.
- `match /users/{userId}/counters/{counterId}` — keep `get`; replace `create`/`update` with
  `allow create, update, delete: if false;`.
- `match /users/{userId}/invoiceKeys/{key}` and `paymentKeys/{key}` — keep `get`; replace
  `create` with `allow create, update, delete: if false;`.
- New `match /creditNotes/{noteId}` — `allow get`/`allow list` owner-scoped; `allow create,
  update, delete: if false;`.
- `items` and `customers` — unchanged in PR B (see §5).
- Remove validation helpers that become unused (`isValidInvoice`, `isValidPayment`,
  `installmentMatches`, `matchesNewReceipt`) if `npm run lint:rules` flags them; the linter is
  the authority.

Admin SDK writes bypass these rules, so the server is the only writer of money records.

## 4. Cancel and credit note (#28)

A cancellation is one transaction:

1. Read the invoice and its receipts.
2. For each invoice line, increment the matching item's `quantity` by the line quantity. A
   concurrent sale sees either the pre-cancel or the post-cancel stock, never a half-restored
   count.
3. Write `creditNotes/{noteId}` = `{ ownerId, invoiceId, invoiceNumber, customerName, type:
   'cancellation', amount: amountPaid, method, reason, restoredItems: [{itemId, quantity}],
   createdAt }`.
4. If nothing was collected: delete the invoice (the #28 case; stock is restored). If anything
   was collected: set `cancelled: true`, `cancelledAt`, keep the invoice and every receipt.

Day-end (`services/dayEndReport.ts`) then:

- excludes `cancelled` invoices from `remainingOnDayInvoices`;
- counts a credit note as a negative collection on the day it was created, in its method, so
  refunded money does not inflate the day's takings;
- keeps `salesTotal` as gross invoices issued that day, with a separate `cancelledTotal` line so
  the owner can see both.

## 5. What a tampered client can still do

After the lockdown, a client holding the owner's ID token can:

- read its own ledger (by design);
- update its own profile within the existing bounded rules;
- create, update and delete **items and customers** — so it can change catalog prices, stock
  counts and customer details. Past invoices are immutable and keep a denormalised customer
  name, and the server prices new sales from the live catalog, so a changed price affects only
  future sales, not past totals. Moving item/customer writes server-side is a documented scope
  option, not part of PR B;
- call the ledger API with any payload: the server validates stock, prices, totals, caps,
  ownership and idempotency, so it cannot overpay, exceed stock, delete a receipt, or make a
  total disagree with its lines;
- still record a cash or bKash receipt for money it never actually collected. The app records
  money; it does not move money, and no server can verify a cash handover. The guarantee is an
  internally consistent ledger, not proof that cash changed hands.

It cannot create, update or delete an invoice, receipt, counter, retry key or credit note
directly, because those rules are now `false` for clients.

## 6. Shared rate limiting (#29)

Replace the in-memory limiter in `server/httpGuards.ts` with a Firestore fixed-window counter:

- document id `rateLimits/{uid}_{scope}_{floor(now / windowMs)}`;
- fields `{ count, expiresAt }`; `expiresAt` gets a Firestore TTL policy (free, no composite
  index);
- `consume(uid, scope)` runs a transaction: read the bucket, increment, reject with
  `Retry-After` when `count > max`.

This is shared across instances and cold starts, unlike the current map. Keys stay per verified
uid, never per IP. Cost is one read plus one write per limited request; on the Spark free tier
(50k reads / 20k writes a day) a pilot stays well inside the limit. If Fahad prefers zero extra
Firestore writes, the fallback is a documented host-level limit with sign-off — but that is a
host-specific decision, which PR B deliberately avoids.

## 7. Indexes

- Add `creditNotes`: `ownerId ASC, createdAt DESC` (composite, for the owner's list).
- Keep `invoices`: `ownerId ASC, invoiceNumber ASC`.
- No new composite for payments (day-end filters the owner's loaded snapshot in memory).
- `rateLimits.expiresAt`: TTL policy, configured in the Firebase console, not in
  `firestore.indexes.json`.

## 8. Client changes

- New `services/ledgerApi.ts`: `createInvoice`, `recordPayment`, `cancelInvoice` — attach the
  Firebase ID token, POST JSON, map `{error, code, details}` to an `Error` carrying `.code` and
  `.details` so `services/ledgerErrors.ts` keeps working.
- `services/firestoreStore.ts`: `createInvoiceAtomic`, `recordPaymentAtomic` and
  `deleteInvoiceWithoutPayments` delegate to the API. Function signatures stay, so the screens
  and tests change little. Reads (`subscribeOwnerStore`) are untouched.
- `services/ledgerErrors.ts`: add server codes (`shonchoy/invoice-cancelled`,
  `shonchoy/rate-limited`, `shonchoy/stock-changed`) in English and Bangla.
- `types.ts`: `Invoice.cancelled?`, `Invoice.cancelledAt?`, a `CreditNote` interface.
- `services/dayEndReport.ts`, `services/paymentCollections.ts`: cancelled invoices and credit
  notes as in §4.
- `components/Modals.tsx` / `QuickSaleDialog.tsx`: the delete action becomes "Cancel invoice";
  for an invoice with money it shows the credit-note consequence in Bangla and English.

## 9. Host recommendation (not configured)

PR B adds no host config. For the pilot, the app needs a long-running Node/Express process, so
a static-only host or Vite preview is not enough. Free-tier options to weigh (verify current
limits on each provider before committing):

| Host | Approx. free limits | Tradeoffs |
| --- | --- | --- |
| Render — free web service | 512 MB, 0.1 CPU, spins down after ~15 min idle, ~750 h/month, free HTTPS | No card; Express-native. Cold start (~30–60 s) is painful for the first sale of the day; single instance (the shared limiter covers multi-instance anyway). |
| Oracle Cloud — Always Free ARM VM | 4 ARM cores / 24 GB total allowance, always free | Needs card for verification and real ops (updates, TLS, backups). No cold start. Best if Fahad accepts server upkeep. |
| Koyeb — free web service | ~512 MB, scales to zero | Similar cold-start tradeoff to Render; confirm card requirement. |
| Google Cloud Run | 2M requests/month free | Requires a Blaze billing account (card), so not "free without a card". |

**Recommendation:** Render's free web service for the synthetic pilot (no card, Express-native,
HTTPS), with the cold-start caveat recorded. If cold starts are unacceptable at the counter, an
Oracle Always Free VM or Fahad's existing VPS is the alternative. None of these is configured by
this PR.

## 10. Test plan

Unit (`node --test tests/*.test.mjs`):

- poisha math: subtotal/VAT/total rounding, cap at the invoice total, overpay refusal;
- credit-note reversal math and day-end netting;
- rate-limiter window logic with an injected clock and a fake store.

Emulator (`scripts/test-firestore-ci.sh`, added to `npm run test:emulator`):

- `tests/server-ledger.integration.mjs`: start the Express app against the emulator with the
  Admin SDK; create a sale, record an installment, cancel; assert invoice, receipts, stock,
  counter and credit note. Assert a direct client write to `invoices`/`payments` is denied.
- Extend `tests/money-guards.integration.mjs`: after the lockdown, direct client
  create/update/delete on invoices, payments, counters and keys is `permission-denied`; reads
  still work.
- `tests/credit-note.integration.mjs` (#28): sell 2 of 5, cancel unpaid → stock back to 5,
  invoice gone, audit row written; cancel paid → invoice `cancelled`, receipts kept, credit
  note written, stock restored; a concurrent sale cannot observe half-restored stock.
- `tests/rate-limit.integration.mjs`: two limiter instances share Firestore state; the 6th
  restore inside the window is refused after a simulated restart.

**Red checks:** the new money-guards assertions fail against today's rules (client writes
allowed), and the credit-note test fails before the cancel path exists. Keep the existing 15
emulator cases green.

## 11. Rollback

Revert the PR. Rules revert re-opens client writes. `creditNotes` is additive and ignored by old
code; existing invoices are unchanged; there is no data migration. If a deployment is ever
approved, deploy the new server first (API live), then the new client build, then the locked
rules — or all three together. PR B itself deploys nothing.

## 12. Files touched

- `server.ts` — mount the ledger routes, swap the limiter.
- `server/ledger/` (new) — `money.ts`, `schema.ts`, `service.ts`, `routes.ts`.
- `server/rateLimitStore.ts` (new) — Firestore fixed-window limiter.
- `services/ledgerApi.ts` (new) — client calls.
- `services/firestoreStore.ts`, `services/ledgerErrors.ts`, `services/dayEndReport.ts`,
  `services/paymentCollections.ts`, `types.ts` — rewire and accounting.
- `firestore.rules`, `firestore.indexes.json` — lockdown, credit notes, index.
- `tests/*` — new and extended suites.
- `docs/PILOT_READINESS.md`, `docs/HOSTED_RELEASE.md`, `security_spec.md`, `CHANGELOG.md`,
  `README.md` — status and evidence updates in the same PR.

## 13. Decisions only Fahad can make

| Decision | Recommended default |
| --- | --- |
| Host for the pilot | Render free web service (no card, Express-native); Oracle Always Free VM or existing VPS if cold starts are unacceptable. Not configured by PR B. |
| Staging Firebase project config | Fahad creates the isolated project, env vars and two test accounts per `docs/STAGING_FIREBASE.md`; PR B does not need it to merge, Gate 5 does. |
| Draft #15 narrow consent | Keep unmerged for the pilot (Workspace unused); revisit after the pilot. |
| PR B scope cut | Move only invoice, receipt and cancel writes server-side; keep item/customer CRUD client-side and document the residual. |
| Credit-note accounting | Cancelled invoices excluded from dues; credit notes net collections on their creation day; `salesTotal` stays gross with a separate cancelled line. |
| Accept no offline writes until PR C | Yes — PR C's outbox restores offline Quick Sale. |

## 14. Estimate and order

- **PR B:** 3–4 engineering days — server endpoints + client rewire (1.5–2), cancel/credit note +
  day-end (0.5–1), shared limiter (0.5), rules/indexes/tests/docs (1), plus review/CI.
- **PR C:** 3–4 days — outbox/offline Quick Sale (2), receipt print/share (1), perf (0.5–1).
- **Staging rehearsal:** 0.5–1 day once Fahad has configured the isolated project.

**First:** open this branch with the design (done), then build the money-math module and the
invoice/payment endpoints behind unit and emulator tests, then rewire the client, then lock the
rules. No merge, deploy or rules deploy without Fahad's explicit OK.
