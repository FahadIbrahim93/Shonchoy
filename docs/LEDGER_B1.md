# Ledger PR B-1: the additive server ledger

B-1 builds the server ledger from the ledger PR B design (PR #31, rev 2) and meets the PM review r2 conditions C1–C10. It is **additive**. The browser does not call these routes yet, and `firestore.rules` is unchanged. The cutover and the browser-rules lockdown are B-2, which waits for PM Checkpoint 1. Nothing here is deployed.

## Decided (Fahad, via PM)

- **Credit notes.** Invoices are never deleted. Cancel issues a numbered credit note (CN-1001, CN-1002, …) from `users/{uid}/counters/creditNote`.
- **Day-end (design §4.3), decided:**
  - A credit note is a separate minus line on the day it's issued, so past days never change.
  - Net sales = gross sales − credit notes.
  - Refunds show by payment method.
  - Drawer cash = net cash.
  - A same-day cancel nets to zero. An unpaid cancel has no refund line. A part-paid cancel refunds only what was collected. Dues exclude cancelled invoices.
  - Implemented in `services/dayEndReport.ts` (an optional `creditNotes` argument). The screen gets credit notes in B-2.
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
- **Resync.** Until B-2 closes browser stock writes, a quantity changed outside the server gets a `resync` movement first.

## Counters and migration (C4)

- **Seeding.** The invoice and CN counters are seeded from the highest stored number when they're missing. They're only ever advanced: a counter ahead of the ledger is kept and advanced.
- **Cancelling legacy invoices.**
  - A line whose item no longer exists isn't restocked. It's listed in `skippedRestock` on the credit note and in the audit event, and the credit note is still issued.
  - Archived items are restocked.
  - A legacy invoice with no lines is cancelled with no restock.
- **Invariant check.** `scripts/check-invariants.ts` is a read-only check. It refuses to run without `FIRESTORE_EMULATOR_HOST`, and it runs in CI on the emulator fixtures (`tests/server-ledger.integration.mjs`).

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

## Server-written fields and the unchanged browser rules

- **Fields the browser rules don't allow yet.** Server writes keep main's document shapes, plus a few server-only fields:
  - items: `lastMovementId`, `movementSeq`, `archived`, `archivedAt`;
  - customers: `archived`, `archivedAt`;
  - invoices: `cancelled`, `cancelledAt`, `creditNoteId`, `creditNoteNumber`.
- **Effect.** The browser rules in B-1 list allowed fields with `hasOnly`, so the old browser path is refused if it edits a document carrying one of these fields. It fails safe and is refused rather than corrupted. B-2's rules allow these fields as server-owned.
- **Main's browser delete (#32) cannot double-restock.** It restores stock when it deletes an unpaid invoice. Because a server-touched item carries `lastMovementId`, the unchanged rules refuse that item update, so the browser transaction aborts. The invoice is kept and nothing is restocked twice. `tests/ledger-coexistence.integration.mjs` covers this for both a server-cancelled and an open server sale. B-2 removes browser invoice delete in favour of cancel.
- **No browser reads yet.** New server collections (`creditNotes`, `stockMovements`, `auditEvents`, the key stores and `rateLimits`) have no rules yet, so the browser can't read them (default deny).
