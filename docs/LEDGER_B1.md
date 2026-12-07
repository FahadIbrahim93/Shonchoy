# Ledger PR B-1: the additive server ledger

B-1 builds the server ledger from the ledger PR B design (PR #31, rev 2) and meets the PM review r2 conditions C1–C10. On its own it is **additive**. **B-2** ([#39](https://github.com/FahadIbrahim93/Shonchoy/pull/39), stacked on B-1) cuts the browser over to these routes and locks browser ledger writes in `firestore.rules`; see [B-2](#b-2-cutover-and-browser-rules-lockdown) below. Nothing here is deployed.

## Decided (Fahad, via PM)

- **Credit notes.** Invoices are never deleted. Cancel issues a numbered credit note (CN-1001, CN-1002, …) from `users/{uid}/counters/creditNote`.
- **Day-end (design §4.3), decided:**
  - A credit note is a separate minus line on the day it's issued, so past days never change.
  - Net sales = gross sales − credit notes.
  - Refunds show by payment method.
  - Drawer cash = net cash.
  - A same-day cancel nets to zero. An unpaid cancel has no refund line. A part-paid cancel refunds only what was collected. Dues exclude cancelled invoices.
  - Implemented in `services/dayEndReport.ts` (an optional `creditNotes` argument). The day-end screen shows credit notes from B-2, and the Payments screen's all-time totals use the same refund rule (collected before refunds, refunded, net).
- **Restore** may reset movement and audit history to opening balances. A restored shop's stock history starts again with an `opening` movement per item, on the server's first touch.

## Routes (`/api/v1/ledger`, POST, JSON, one Firestore transaction each)

| Route | Retry key | Body cap |
| --- | --- | --- |
| `/sales` | `users/{uid}/invoiceKeys/{sha256(requestId.trim().slice(0,128))}` (main's scheme) | 32 KB, ≤ 50 lines |
| `/payments` | `users/{uid}/paymentKeys/{sha256(transactionId.trim().slice(0,64).toUpperCase())}` (main's scheme) | 4 KB |
| `/invoices/:id/cancel` | `users/{uid}/cancelKeys/{sha256(requestId)}` | 8 KB |
| `/stock-adjustments` | `users/{uid}/stockKeys/{sha256(requestId)}` | 8 KB |
| `/items` | `users/{uid}/itemKeys/{sha256(requestId)}` | 8 KB |
| `/items/:id/archive`, `/customers/:id/archive` | `users/{uid}/archiveKeys/{sha256(requestId)}` | 8 KB |

`GET /api/health` returns `{ ok: true }`, with no auth and no data.

- **Retries.** The same key with the same payload returns the original result. The same key with a different payload is refused (`shonchoy/key-conflict`, or `shonchoy/payment-conflict` for payments). Keys written by main's browser path have no payload fingerprint, so they replay.
- **Ownership.** Every request schema is strict, so a body `ownerId` or `uid` is refused with 400. The owner comes only from the verified token. Another shop's document reads as `shonchoy/not-found` (404).

## Money (C2)

- **VAT.** The server reads the owner's saved `defaultVatRate`, or main's default of 5 when none is saved. It never takes the rate from the request. A `vatRate` in the body is only a check: if it differs from the saved rate, the sale is refused with `shonchoy/vat-rate-changed`.
- **Rounding.** One rule:
  - line = quantity × price, in poisha;
  - subtotal = the sum of the lines;
  - VAT = `round(subtotal × rateBps / 10000)`, half up, once per invoice;
  - total = subtotal + VAT.
- **Against main's float formula.** Subtotals always agree. VAT agrees except when the exact VAT is half a poisha: main's float product can round down there, while the server rounds up, so the server total is 1 poisha higher. `tests/money.property.test.mjs` pins both facts over 200,000 generated invoices. B-2 must use `domain/invoiceMath.ts` for the browser's Quick Sale quote, so `expectedTotal` matches.
- **Stored form.** Unchanged from main: decimal taka in `price`, `subtotal`, `vat`, `total`, `amountPaid` and receipt `amount`. The server converts at the boundary (`toPoisha` in, `poisha / 100` out). Never store poisha in a taka field.
- **Limits.** Prices with more than two decimals are refused, and so are negative or non-finite amounts and totals above 2,000,000,000. Caps, refunds and `expectedTotal` are compared in integer poisha.

## Stock (C1, C5)

- **Adjustments (C1).**
  - `kind: "count"` carries `expectedFrom` and is refused with `shonchoy/stock-changed` if the shelf moved in the meantime.
  - `damage` (a negative delta) and `received` (a positive delta) compose with concurrent sales.
- **Movement chain (C5).** Every stock change writes `stockMovements/{id}`: `{ ownerId, itemId, sku, kind, from, to, delta, ref, reason?, seq, prev, createdAt }`. The item carries `lastMovementId` and `movementSeq`, updated in the same transaction. The latest movement is therefore one read with no index, and the chain is walked through `prev`.
- **First touch.** The server's first touch of an item writes `opening` (0 → quantity).
- **Resync.** A quantity changed outside the server gets a `resync` movement first. After B-2 the browser can't change quantities, so this only covers data written before the cutover.

## Counters and migration (C4)

- **Seeding.** The invoice and CN counters are seeded from the highest stored number when they're missing. They're only ever advanced: a counter ahead of the ledger is kept and advanced.
- **Cancelling legacy invoices.**
  - A line whose item no longer exists isn't restocked. It's listed in `skippedRestock` on the credit note and in the audit event, and the credit note is still issued.
  - Archived items are restocked.
  - A legacy invoice with no lines is cancelled with no restock.
- **Invariant check.** `scripts/check-invariants.ts` is a read-only check with two modes:
  - **offline, on a backup file:** `node scripts/check-invariants.ts --file=<backup.json>` (v1 or v2). No Firebase access or credentials. It checks receipts, totals, paid flags, credit notes (including a credit note whose invoice is missing or not cancelled), numbering, counters and negative stock. An export has no stock movements, so the movement chain is reported as not checked. Exit 0 clean, 1 violations, 2 unreadable.
  - **emulator:** it refuses to run without `FIRESTORE_EMULATOR_HOST`, and it runs in CI on the emulator fixtures (`tests/server-ledger.integration.mjs`, `tests/export-restore.integration.mjs`). A hosted mode would need a separate approval.

## Rate limits (C7)

The limiter is the Firestore fixed-window code from PR #32 (now on main as `b77b022`), plus a fail policy per scope. Limits are counted per verified uid in `rateLimits/{uid}_{scope}_{bucket}`.

| Scope | Limit | If the limiter's store fails |
| --- | --- | --- |
| sale, payment | 120/min | open, logged |
| correction (cancel, adjust, archive) | 60/min | open, logged |
| item-create | 300/10 min | open, logged |
| restore | 5/10 min | closed (503) |
| advisor (off) | 20/h | closed (503) |

- **Logging.** A failure logs `{"event":"ratelimit-unavailable","scope",…,"uidHash"}`, a 16-hex sha256 prefix rather than the uid.
- **Outside the ledger transaction.** The limiter is middleware with its own short transaction, so a limiter failure can't abort or retry a sale.
- **Restore.** #32 (merged to main as `b77b022`) already replaced PR A's in-memory limiter on restore and the advisor. B-1 keeps restore on the Firestore limiter through the `server/app.ts` refactor, adds the fail policy (closed), and tests that the sixth restore in the window is refused after a restart.

## Vercel (C3)

- **`vercel.json`.** It sets `git.deploymentEnabled: false`, has no builds, crons, env or alias, and contains only the function entry `api/index.ts` with `includeFiles` for the #25 marker and the `/api` and SPA rewrites. `tests/vercel-config.test.mjs` fails on any other key, and on any workflow that calls `vercel` or holds `VERCEL_TOKEN`.
- **Build.** `buildCommand: node scripts/vercel-build.mjs` is Vercel-only. It refuses unless `VERCEL=1`, `VERCEL_ENV=preview` and `SHONCHOY_FIREBASE_TARGET=staging` are all set. It runs `vite build`, checks the staging marker, then copies `dist/` to `public/`, because Vercel serves static assets only from `public/**`. A plain `npm run build` never runs it.
- **Runtime.** On Vercel (`VERCEL` or `VERCEL_ENV` set), anything but the staging target fails closed before any Admin call. `VERCEL_ENV=production` with no staging variables refuses to start.
- **Production.** The production credential and guard are out of scope here. They're planned as B5.

## Server-written fields and the B-1 browser rules (historical)

- **Fields the browser rules don't allow yet.** Server writes keep main's document shapes, plus a few server-only fields:
  - items: `lastMovementId`, `movementSeq`, `archived`, `archivedAt`;
  - customers: `archived`, `archivedAt`;
  - invoices: `cancelled`, `cancelledAt`, `creditNoteId`, `creditNoteNumber`.
- **Effect.** The browser rules in B-1 list allowed fields with `hasOnly`, so the old browser path is refused if it edits a document carrying one of these fields. It fails safe and is refused rather than corrupted. B-2's rules allow these fields as server-owned.
- **Main's browser delete (#32) cannot double-restock.** It restores stock when it deletes an unpaid invoice. Because a server-touched item carries `lastMovementId`, the unchanged rules refuse that item update, so the browser transaction aborts. The invoice is kept and nothing is restocked twice. `tests/ledger-coexistence.integration.mjs` covers this for both a server-cancelled and an open server sale. B-2 removes browser invoice delete in favour of cancel.
- **No browser reads yet.** New server collections (`creditNotes`, `stockMovements`, `auditEvents`, the key stores and `rateLimits`) have no rules yet, so the browser can't read them (default deny).

These two bullets describe B-1 alone. B-2 gives the owner `get`/`list` on `creditNotes`, `stockMovements` and `auditEvents`, and `get` on its counters and keys.

## B-2: cutover and browser-rules lockdown

[#39](https://github.com/FahadIbrahim93/Shonchoy/pull/39), stacked on B-1. Not deployed.

- **Cutover.** The browser's sales, payments, cancels, stock counts, item creation (including imports) and item/customer archiving call these routes through `services/ledgerApi.ts`, which attaches the ID token and uses a 10 s timeout. `requestId` is required on `/sales`, and the forms keep one per form session.
- **Lockdown.** `firestore.rules` denies every browser create, update and delete on:
  - `invoices`, `payments`, `creditNotes`, `stockMovements` and `auditEvents`;
  - the counters and all six key stores.

  `rateLimits` has no client access. Items can't be created or deleted, and only `name`, `category`, `price`, `lowStockThreshold` and `updatedAt` can change. Customers can't be archived or deleted from the browser. The owner reads its own records; another owner is denied.
- **What the owner sees:**
  - **Cancel** replaces Delete. It requires a reason and, when money was collected, a refund method, and it issues a numbered credit note.
  - **Archive** replaces delete for products and customers.
  - **VAT** comes from Settings and is read-only in the invoice form.
  - The **day-end report** has credit-note lines.
  - Export and restore are **v2**.
  - A **server-down message** with Retry; there is no queue.
- **Known limits and deviations:**
  - **Refunds are full and through one method.** A cancel refunds everything collected on the invoice through the single method chosen. There are no partial refunds. A mixed-method refund (say, part cash, part bKash) is recorded as one method, so the per-method net and the drawer figure are off by the other part. Note the real split in the reason.
  - **Old tabs.** A tab loaded before the cutover shows its old generic error on a refused write; nothing is saved. New code shows "update the app".
  - **Limiter timeout.** The limiter's store call times out at 1.5 s (fail open on till routes, 503 on restore and the advisor). Cold-start latency on Vercel hasn't been measured; that is a gate 5 checklist item in [the hosted release runbook](HOSTED_RELEASE.md).
  - **Customer scan.** Each sale reads all of the shop's customers inside its transaction, for phone and email matching. Fine at pilot size; PR C should look up by phone.
- **Rollback.** Rules and server roll back together. After any server cancel, run the invariant check on a fresh backup before and after, and write a reconcile note ([operator guide](OPERATOR_GUIDE.md#5-if-the-server-is-down)). The pre-B-2 rules re-open browser deletes, and an old client could delete a cancelled invoice that has no lines and no receipts. The check reports the orphaned credit note (`credit-note-orphaned`).
