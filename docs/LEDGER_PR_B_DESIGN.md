# Ledger PR B: server write path, rules lockdown, numbered credit notes (design, revision 2)

**Status:** design only. This revision answers the PM review of 7 Dec 2026 (`pr31-review.md`, verdict NO-GO as written, 10 blocking edits). No B code is built until the PM passes this design. Nothing is deployed, and nothing here changes Vercel, Firebase or env.
**Base:** `main` at `6bd3355` (PR A, #27). **Branch:** `feat/ledger-b-server-write-path`.
**Sources:** the spec `spec-ledger-rewrite-prs.md` (PR B), the fork audit `AUDIT.md`, and Fahad's decisions of 6 Dec and 7 Dec.

## 0. Decisions this design builds on (settled, not open)

| # | Decision | Source |
| --- | --- | --- |
| D1 | **Host is Vercel** (`shonchoy-staging`). PR B adds a Vercel function entry point. There is no Render, Oracle, Koyeb, Cloud Run or Docker. | Fahad, 6 Dec ("keep Vercel") |
| D2 | **A separate staging Firebase project.** Its ID and config reach the app only through the #25 staging-guard env vars. The ID is never hard-coded here, and it is never `gen-lang-client-0316658005`. | Fahad, 6 Dec; #25 |
| D3 | **Invoices are never deleted.** A mistaken invoice, paid or unpaid, is cancelled with a **numbered credit note** (CN-1001, CN-1002, …). | Fahad, 7 Dec |
| D4 | **PR B closes the browser's stock-write gaps and its product and customer delete gaps.** Stock quantity, including opening stock, changes only through the server with a stock movement. Items and customers are archived by the server, never deleted by the browser. | Fahad, 7 Dec (reverses rev 1's scope cut) |
| D5 | **A real Auth-emulator ID-token test runs in CI.** | Approved, 7 Dec |
| D6 | **No offline sale queue in PR B.** When the server is down, the app shows a message only (§8). The outbox is PR C. | Spec + review §4.1 |
| D7 | **The ledger rewrite lands before gate 5.** Workspace screens are unchanged, VAT mode stays off, the advisor stays off. | Fahad, 6 Dec |

The only item still for Fahad is the credit-note **accounting presentation** at checkpoint 1 (§4.3). The rule itself (D3) is settled.

## 1. Threat model

Today the browser writes invoices, receipts, stock and counters straight to Firestore. Rules can check ownership and field shapes. They cannot recompute a total from its lines, and they cannot prove that a stock change is explained. A buggy or modified client can therefore write a ledger that looks consistent but is wrong. After PR B:

- The server is the only writer of money, invoice and credit-note numbers, stock quantity, and archive state.
- The browser reads its own data and edits only non-money catalog and contact fields (§5).

## 2. Architecture on Vercel

### 2.1 Runtime and entry point
- **App factory.** `server/app.ts` builds the Express app with `createApp()`: security headers, `/api/v1/ledger/*`, `/api/v1/restore`, `/api/health`, the advisor (still off) and the SPA fallback. It does not call `listen`.
- **Local and staging entry.** `server.ts` stays the local and `npm start` entry: it calls `createApp()` and then `listen`.
- **Vercel entry.** `api/index.ts` exports the app as the default export, following current Vercel Express guidance. `vercel.json` rewrites `/api/(.*)` and the SPA deep links to that function.
  - Vercel ignores `express.static()`, so the built browser assets are served from `public/**`. The build copies `dist/` there in a Vercel-only build step.
  - `vercel.json` adds `functions["api/index.ts"].includeFiles` for `dist/shonchoy-staging-target.json`. That's the #25 marker; the runtime guard reads it and refuses to start without it.
  - `vercel.json` sets `"git": { "deploymentEnabled": false }`: no Git auto-deploy. There's no deploy workflow.
- **Guard first.** Before any Admin call, every cold start runs the #25 guard (`resolveFirebaseTarget` and `resolveStagingRuntime`):
  - `SHONCHOY_FIREBASE_TARGET=staging`,
  - `SHONCHOY_STAGING_PROJECT_ID`, `SHONCHOY_STAGING_DATABASE_ID` and `SHONCHOY_STAGING_CLIENT_CONFIG`,
  - the Admin credential, only from the server secret `SHONCHOY_STAGING_ADMIN_CREDENTIALS_JSON`.

  The guard rejects the production project ID and a mismatched marker or credential. Nothing is hard-coded, and no Vite-prefixed variable carries a credential.
- **Cold starts.** Vercel cold starts are short. The ledger is short Firestore transactions, so no long-running process is needed. That premise of rev 1 was wrong and is withdrawn.
- **Local proof and its limit.** `scripts/smoke-production.mjs` imports the exported app without `listen` and checks `/`, a deep link, `/api/health`, a ledger `401`, and the security headers. Only the approved protected staging preview (plan step 8) can prove a true Vercel build. The PR says so and doesn't claim it.

### 2.2 Authentication and ownership
- `requireAuth` runs `verifyIdToken`. Every ledger route then requires `email_verified == true`, or it returns `403`.
- The owner `uid` comes **only from the token**. Any `uid` or `ownerId` in the body is ignored and refused by the schema.
- Every document the server reads is checked for `ownerId == uid`. Another owner's document is treated as **missing** (`shonchoy/not-found`), so its existence can't be probed.

### 2.3 Endpoints (all `POST`, JSON, zod-validated, one Firestore transaction each, reads before writes)

| Endpoint | Does | Retry key |
| --- | --- | --- |
| `/api/v1/ledger/sales` | Matches the customer (PR A rules), prices lines from live item docs, computes totals in poisha, checks stock, allocates the invoice number, and writes the invoice, the optional full receipt, the stock decrements, one **stock movement per line** (`sale`), the customer create or update, the counter, the keys, and an **audit event**. | `invoiceKeys/{sha256(requestId.trim().slice(0,128))}` |
| `/api/v1/ledger/payments` | Refuses cancelled or settled invoices and caps the payment at the remaining due in poisha. Writes the receipt, the `amountPaid`/`paid`/`lastPaymentId` update, the payment key and an audit event. | `paymentKeys/{sha256(transactionId.trim().slice(0,64).toUpperCase())}` |
| `/api/v1/ledger/invoices/:id/cancel` | Always keeps the invoice. Sets `cancelled`, `cancelledAt` and `creditNoteNumber`, and writes `creditNotes/{id}` with a **CN number**. Restocks every line with a `cancel` movement, records the refund method for any money collected, keeps every receipt, and writes an audit event. | `cancelKeys/{sha256(requestId…)}` |
| `/api/v1/ledger/stock-adjustments` | Sets an item's quantity with a reason (`count`, `damage`, `received`, `opening`) and writes an `adjust` or `opening` movement (`from` and `to`) and an audit event. | `stockKeys/{sha256(requestId…)}` |
| `/api/v1/ledger/items` | Creates an item **with its opening quantity** and the `opening` movement in one transaction. The CSV inventory import calls this per row, in batches of ≤ 50. | `requestId` per row |
| `/api/v1/ledger/items/:id/archive`, `/customers/:id/archive` | Sets `archived: true` and `archivedAt`, and writes an audit event. Nothing is deleted. An archived item can't be sold. An archived customer isn't matched, but its invoices and dues remain. | `requestId` |
| `/api/v1/restore` | Unchanged Admin restore, now also carrying credit notes (§9). | the existing restore fingerprint |
| `GET /api/health` | `{ ok: true }`. No auth, no data, no Firestore read. | (none) |

- **Retries.** A retry with the same key and the **same payload** returns the original result. The **same key with a different payload** is refused with `shonchoy/key-conflict` (payment: `shonchoy/payment-conflict`).
- **Hashing.** The key hashing above is byte-for-byte main's scheme (`createInvoiceAtomic` and `recordPaymentAtomic` at `6bd3355`), so a retry that straddles the cutover can't duplicate. A compatibility test pins it (§11).
- **Upfront receipts.** A receipt taken at sale time also writes its `paymentKeys` entry, so a later reuse of that transaction ID is caught by the key, not only by the legacy query.

### 2.4 Code source
Re-cut the fork's reviewed modules, without VAT mode, instead of re-implementing them:
- `domain/money.ts`, `invoiceMath.ts`, `invoiceNumber.ts`, `invariants.ts` (`phone.ts` landed in A);
- `server/ledger/{ledger,corrections,routes,schemas,errors,port,memoryStore,adminStore,shared}.ts`;
- the fork's in-memory and property tests.

The following are dropped:
- `fiscalYear.ts`, `vatRegistered` and the FY counters;
- App Check, Cloud Run flags, `SHONCHOY_TRUST_PROXY_HOPS` and `/readyz`.

The fork's per-IP `/api` limiter is replaced by §7. The fork's key hashing is aligned to main's (the fork omits `.slice(0,128)` for invoices).

## 3. Stock movements and audit events (every money or stock change)
- `stockMovements/{id}`: `{ ownerId, itemId, kind: sale|cancel|adjust|opening|restore, from, to, delta, ref: invoiceId|creditNoteId|null, reason?, createdAt }`.
- `auditEvents/{id}`: `{ ownerId, action: sale|payment|cancel|stock-adjust|item-create|item-archive|customer-archive|restore, ref, summary (no customer PII beyond the invoice number), createdAt }`.
- Both are written **in the same transaction** as the change they explain. Both are denied to client writes; owner reads are allowed.
- **Invariant:** for every item, the latest movement's `to` equals the item's `quantity`. `domain/invariants.ts` checks this, together with totals, receipts summing to `amountPaid`, no overpayment, the counter not behind the highest number, and no negative stock.
- **Export gap (stated):** PR B doesn't put movements and audit events in the export. A restored shop's history starts with an `opening` movement per item. Restore writes those movements and a `restore` audit event.

## 4. Numbered credit notes (D3)

### 4.1 Rule
`POST …/cancel` is the only way to undo an invoice. It never deletes. The same transaction does all of the following:
1. It reads the invoice, its receipts and the CN counter `users/{uid}/counters/creditNote`.
2. It allocates `CN-${1000 + n}`. The counter seeds from `max(existing CN numbers)` in the same way as the invoice counter (§12 covers its concurrency).
3. It writes the credit note: `{ ownerId, number, invoiceId, invoiceNumber, customerName, total, collected, refundMethod (required if collected > 0), reason, lines, createdAt }`.
4. It sets the invoice to `cancelled: true`, `cancelledAt`, `creditNoteNumber`. Invoice numbers keep no gaps.
5. It restocks each line with a `cancel` movement. A concurrent sale sees either the pre-cancel or the post-cancel stock.
6. It keeps every receipt.

A second cancel is refused (`shonchoy/invoice-cancelled`), and a payment on a cancelled invoice is refused too. This closes issue #28: a cancelled unpaid sale of 2 of 5 brings stock back to 5.

### 4.2 Client
The invoice list shows **Cancel invoice** instead of Delete. The modal says, in English and Bangla, that a credit note is issued, the items go back into stock, and nothing is deleted. For an invoice with money collected, it asks for the refund method. `deleteInvoiceWithoutPayments` is removed.

### 4.3 Day-end and dues (the minimum, no new features)
- Cancelled invoices are out of dues and out of `remainingOnDayInvoices`.
- `salesTotal` stays gross for the day, with a separate "cancelled" line.
- A credit note's refund counts against collections on the **credit-note day**, in its refund method.
- **Fahad confirms this presentation at checkpoint 1.** The rule (D3) is not reopened. Audit R9 (`salesTotal` including cancelled invoices) is answered by the separate line.

## 5. Items and customers after PR B (D4)

| Field or action | Browser | Server |
| --- | --- | --- |
| Item `name`, `category`, `price`, `lowStockThreshold` | may edit (rules-validated). A price change affects future sales only, because past invoices store their line prices. | (none) |
| Item `quantity` (create **and** update) | **denied** | `items` create (opening) and `stock-adjustments` write a movement |
| Item delete | **denied** | `items/:id/archive` |
| Customer contact fields (`name`, `phone`, `email`, address history) | may edit (rules-validated) | the sale route updates them too |
| Customer delete | **denied** | `customers/:id/archive` (dues and invoices stay) |
| Customer create from the Customers screen | allowed (no money) | (none) |

## 6. Rules lockdown (exact, B-2)
- **`create, update, delete: if false` for clients**, with owner-scoped `get` and `list` kept, on:
  - `invoices`, `payments`, `creditNotes`, `stockMovements`, `auditEvents`;
  - `users/{uid}/counters/*`;
  - `users/{uid}/invoiceKeys`, `paymentKeys`, `cancelKeys` and `stockKeys`;
  - `rateLimits` (no client read at all).
- **`items`:**
  - `create` is denied. Items are created by the server route.
  - `update` may change only `name`, `category`, `price`, `lowStockThreshold` and `updatedAt`. `quantity` and `archived` are immutable from clients.
  - `delete` is denied.
- **`customers`:** the existing create and update are kept, but `archived` is immutable from clients. `delete` is denied.
- **Removed helpers:** `isValidInvoice`, `isValidPayment`, `installmentMatches` and `matchesNewReceipt` are removed once they're unused (`npm run lint:rules` is the authority).
- **Red checks:** each new deny assertion fails against `6bd3355` rules.

## 7. Rate limiting (Firestore design kept; answers #29)
- **Mechanism.** A fixed-window counter in Firestore: `rateLimits/{uid}_{scope}_{floor(now/window)}` with `{ count, expiresAt }`, incremented in a short Admin transaction. It's shared across Vercel instances and cold starts, keyed per verified `uid` (never per IP), and adds no new paid service.
- **TTL.** The TTL on `expiresAt` is a **manual Firebase-console step in the staging project**. It's listed in the approved staging steps (`docs/STAGING_FIREBASE.md`), not in `firestore.indexes.json`. Until it's set, the buckets just accumulate, and they're tiny.
- **Cost.** One read and one write per limited call, within the free tier at pilot volume.

| Scope | Endpoint | Limit | If the limiter's Firestore call fails |
| --- | --- | --- | --- |
| `sale` | `/ledger/sales` | 120 per minute | **Fail open**, logged as `ratelimit-unavailable`. Blocking the till is worse than a missing limit, and the sale itself is still validated and idempotent. |
| `payment` | `/ledger/payments` | 120 per minute | **Fail open** with a log (same reason: money is being taken at the counter). |
| `correction` | `/ledger/invoices/:id/cancel`, `/stock-adjustments`, archives | 60 per minute | **Fail open** with a log. These are owner corrections, rare, and audited. |
| `item-create` | `/ledger/items` | 300 per 10 minutes (CSV import) | **Fail open** with a log. |
| `restore` | `/api/v1/restore` | 5 per 10 minutes | **Fail closed** (`503`). It's rare, large, writes a whole ledger, and can wait. |
| `advisor` | `/api/v1/assistant` (off) | 20 per hour | **Fail closed** (`503`). It's optional and sends data outside. |

A refused call returns `429` with `Retry-After` and `shonchoy/rate-limited`, with en/bn copy. The in-memory limiter from PR A is removed.

**Tests** (an injected clock and two limiter instances sharing the emulator):
- the 6th restore inside the window is refused after a simulated restart;
- a sale still succeeds when the limiter store throws (fail open);
- a restore gets `503` when it throws (fail closed).

## 8. Server-down behaviour (D6: message only, no queue)
- **Message.** A ledger call that times out (10 s), can't connect, or gets a 5xx shows a persistent banner in the form, in English and Bangla: **"Not recorded yet. Nothing was saved. Check the connection and press Retry."** It never shows success.
- **Form state.** The form keeps every input and its `requestId`. **Retry** resends the same `requestId`: a sale that actually committed is returned rather than duplicated, and one that didn't commit is made once.
- **No queue.** There's no background queue, no localStorage outbox and no automatic resend (those are PR C). The failure state stays visible until the owner retries or clears the form. A cash sale handed over can't silently vanish, because it was never shown as recorded.
- **Session expired.** A `401` shows "Your session has expired. Sign in again", and the form state is kept.
- **Old client.** After the cutover, an old cached client gets `permission-denied` on a locked write and shows "Update the app (reload)". This is never a silent failure.
- **Health check.** `GET /api/health` lets the owner or an operator check the function.
- **Runbook note** (`docs/OPERATOR_GUIDE.md`):
  - If the function or Firestore is down, write the sale on paper and enter it when the service is back.
  - Use Vercel instant rollback to the previous deployment.
  - Rules and server move together (§10).

## 9. Export and restore
- **Export** adds a schema version (`2`), `creditNotes`, the `cancelled`, `cancelledAt` and `creditNoteNumber` fields, `archived` flags, and the CN counter value.
- **Restore** stays on the Admin SDK:
  - It accepts version 1 exports (no credit notes) and version 2 exports.
  - It writes an `opening` movement per item and a `restore` audit event.
  - It sets both counters from the restored numbers.
  - The existing empty-shop rule, the same-owner rule and the fingerprint no-op are kept.

## 10. Indexes and the single approved staging deploy
- **Indexes.** `firestore.indexes.json` keeps `invoices ownerId+invoiceNumber`. It adds only what PR B queries:
  - `payments ownerId+transactionId` (the legacy duplicate-ID check);
  - `creditNotes ownerId+number` (CN seeding).
  
  The `createdAt` paging indexes belong to PR C.
- **Deploy.** PR B deploys nothing. Later, one approved command targets **only** the isolated staging project, never `gen-lang-client-0316658005`:
  `npx firebase-tools@15.38.1 deploy --only firestore:rules,firestore:indexes --project <isolated-firebase-project>`.
  - It runs **together with** the first staging deployment of the PR B server and client. A new staging project has no old clients, so there's no window where locked rules meet an unlocked client.
  - Fahad (or PM with his approval) runs it as plan step 7. The TTL console step from §7 is listed beside it.

## 11. Split, test plans and rollback

Each step ends with `npm ci`, `npm run verify` and `scripts/test-firestore-ci.sh` (emulator v1.19.8, `127.0.0.1:8713`, `demo-shonchoy`, a fresh process per file) green on the exact head. There's no `firebase deploy`, `vercel` or `vercel env`. A merge needs Fahad's own go-ahead.

### PR B-1: server ledger, additive (browser writes and rules unchanged)
**Contents:**
- the ledger core (§2.4), all endpoints (§2.3), movements and audit events (§3), numbered credit notes (§4.1, server side);
- the Firestore rate limiter (§7);
- `createApp()`, `api/index.ts`, `vercel.json`, `/api/health`;
- the Auth-emulator CI step;
- the read-only invariant script (§13 step 1).

**Tests:**
- **Unit:** the fork's in-memory ledger tests and money property tests (without VAT), limiter window logic, and the **key-hash compatibility test** (main's `sha256Hex(requestId.trim().slice(0,128))` and the upper-cased `transactionId` equal the server's keys).
- **`tests/server-ledger.integration.mjs`** (emulator, Admin path):
  - one of two concurrent 4-of-5 sales commits, stock ends at 1, and the loser gets `shonchoy/insufficient-stock`;
  - a payment retry creates no duplicate receipt, and an overpayment is refused;
  - **three concurrent first sales, and a loop of 20 fresh shops, on a ledger holding 1001–1003 with no counter mint 1004–1006** (§12);
  - cancel unpaid and cancel paid both give stock back to 5, the invoice is kept and `cancelled`, a numbered CN exists, receipts are kept, and the refund method is recorded;
  - the same key with a different payload is refused;
  - each operation writes its movement and audit event, and the invariants hold.
- **`tests/auth-token.integration.mjs`** (**real tokens**):
  - The CI step starts the Auth emulator from pinned `firebase-tools@15.38.1` on loopback, with `FIREBASE_AUTH_EMULATOR_HOST` set and project `demo-shonchoy`.
  - The test creates two users through the emulator REST API, marks their email verified, signs in to get real ID tokens, and calls `/api/v1/ledger/sales` on the exported app.
  - A valid token gives `200`. A missing token gives `401`. A forged, expired or wrong-project token gives `401`. An unverified email gives `403`. Owner B's token can't sell A's item, pay A's invoice or cancel A's invoice (`shonchoy/not-found`, and nothing is written).
  - There's no hosted Auth.
- **`tests/rate-limit.integration.mjs`** covers §7.
- **Smoke:** the exported app serves `/`, a deep link, `/api/health`, a ledger `401`, and the headers.

**Gates:** the existing 15 cases are unchanged and must stay green. B-1 doesn't touch the browser path, so this claim holds for B-1 only.

**Rollback:** revert B-1. The endpoints aren't called by the client yet, so no data depends on them.

### Checkpoint 1 (PM review, before B-2 starts)
PM reviews the ledger semantics, the Auth test, the Vercel entry shape and the limiter policy. Fahad confirms the credit-note presentation (§4.3).

### PR B-2: cutover (client rewire, rules lockdown, close the gaps)
**Contents:**
- `services/ledgerApi.ts`, which attaches the ID token and keeps `requestId`. `firestoreStore.ts` write functions keep their signatures and call the API.
- Cancel replaces Delete. Stock edits and item create go through the API. Archive replaces delete for items and customers.
- Server-down UX (§8), the lockdown (§6), the indexes (§10), export and restore v2 (§9), the day-end minimum (§4.3).

**Tests:**
- The re-pointed files listed in §12.1, with the same assertions.
- `money-guards` is rewritten to assert a `permission-denied` on every locked write (and reads still work), the server-path cap, and archive instead of delete.
- `tests/export-restore.integration.mjs`: an Account export restores into an empty ledger and the totals reconcile. A repeat is a no-op, a v1 export still restores, and another owner is refused.
- A UI check of the server-down banner (en/bn) at phone width with a stopped server.

**Rollback:**
- Reverting B-2 restores browser writes and the old rules.
- Credit notes, movements and audit events already written by the server are additive and stay. Old code ignores them, but a **cancelled invoice would show as an open due in old code**.
- So a rollback after any server-side cancel needs the invariant check and a reconcile note, not a blind revert. On staging, the rules and server roll back together.

### 11.1 Out of scope for B-1 and B-2 (PR C or later)
- The offline outbox or Quick Sale queue (`saleOutbox`, `OutboxBanner`);
- receipt text, print and share;
- performance and code splitting;
- the `createdAt` paging indexes;
- VAT mode;
- the advisor (it stays off);
- Docker and deploy workflows, and the nightly production check;
- `docs/pilot/*` and any `docs/PILOT_READINESS.md` rewrite;
- Workspace screen changes;
- issue #30 (repeat-customer picker check with a real owner, a pilot-time gate).

**Allowed docs:** `security_spec.md`, a `CHANGELOG.md` line, the `STAGING_FIREBASE.md` TTL note, the `OPERATOR_GUIDE.md` server-down note, and, after tests pass, a dated evidence line in `PILOT_READINESS.md` in its existing format.

## 12. Existing emulator cases: what changes in B-2, and why

The rev-1 claim that "the existing 15 cases stay green" is withdrawn for B-2. After the lockdown, any test that writes through the browser store is denied by the rules. Those tests must be re-pointed at the server path (the exported app, through the ledger transport) **with the same assertions**. They must not be relaxed.

### 12.1 Per-file plan

| File (cases) | B-1 | B-2 | Why |
| --- | --- | --- | --- |
| `owner-ledger` (1) | green, unchanged | **re-pointed**: sales and payment retries go through the API, and the restore and cross-owner read/update denials are kept | It writes invoices and receipts from the browser. |
| `invoice-numbering` (1) | unchanged | **re-pointed** | concurrent browser sales |
| `invoice-form-sequence` (1) | unchanged | **re-pointed**: the same form-session `requestId` semantics go through the API | browser sales |
| `invoice-counter-recovery` (6) | unchanged | cases 1–3 and the post-restore sale are **re-pointed**. Cases 4–5 (restore) are unchanged. Case 6 keeps the cross-owner denials, and its "owner can't rewind its own counter" becomes "owner can't write its counter at all". | Counters are server-only. |
| `day-end-report` (1) | unchanged | **extended**: a cancelled invoice and a CN refund (§4.3). The existing assertions stay. | accounting minimum |
| `pilot-gates` (4) | unchanged | gate 1 and gate 2 are **re-pointed**. Gate 2's message assertion `/already marked as paid/` becomes the code `shonchoy/invoice-settled`. In gate 3, item creation goes through the API, and the cross-shop store calls now fail with `shonchoy/not-found` from the server instead of `permission-denied`. The direct-Firestore cross-shop denials are kept. Gate 4 restore is unchanged, and its follow-up sale is re-pointed. | browser writes are denied |
| `money-guards` (1) | unchanged | **rewritten**: its "allowed" control writes (a direct 40 installment, a direct paid-at-sale invoice, deleting an unpaid invoice) become `permission-denied` assertions. The cap moves to the server path. | PR A's client model is replaced |

### 12.2 The intermittent counter `PERMISSION_DENIED` (#31 push CI)
- **Where:** push run [47697355630](https://github.com/FahadIbrahim93/Shonchoy/actions/runs/47697355630) on `9205d21` (a docs-only commit), 6 Dec 20:24 UTC (7 Dec 02:24 Asia/Dhaka). The PR run on the same SHA passed. The artifact is `firestore-emulator-logs` (`invoice-counter-recovery-tests.log` and `-emulator.log`).
- **Which test:** `tests/invoice-counter-recovery.integration.mjs:124`, "concurrent first sales on a ledger that predates the counter do not collide". It runs three concurrent browser-transaction sales on a ledger holding 1001–1003 with no counter.
- **Error, quoted:**
  > `[Error [FirebaseError]: 7 PERMISSION_DENIED: false for 'update' @ L7, evaluation error at L297:24 for 'update' @ L297, false for 'create' @ L7, evaluation error at L317:24 for 'create' @ L317, false for 'update' @ L7, evaluation error at L322:24 for 'update' @ L322, false for 'update' @ L7, evaluation error at L264:24 for 'update' @ L264, false for 'create' @ L7, evaluation error at L342:24 for 'create' @ L342, false for 'update' @ L7, evaluation error at L350:24 for 'update' @ L350, …] { code: 'permission-denied' }`

  At `6bd3355`, L297 is the items update, L317 and L322 are the customers create and update, L264 is the counter update, and L342 and L350 are the invoices create and update. That's every document in one sale's commit.
- **What the emulator logged first:** two `Operation failed: the stored version (1796588683848716) does not match the required base version (1796588683700140)` warnings. These are the normal optimistic-concurrency conflicts, on which the SDK retries. Then the commit was rejected by rules with an evaluation error on every document in it, including the item update, which has no dependency on the counter.
- **Likely cause** (inferred from this evidence, not proven):
  - Under contention, the emulator evaluated the rules for a retried transaction commit against an inconsistent document state. The batch writes the counter as an *update* (another sale had created it), while `resource` evaluated as missing, which makes `existing()` an evaluation error.
  - It returned **PERMISSION_DENIED instead of ABORTED**. The Web SDK treats PERMISSION_DENIED as final, so the transaction isn't retried and the sale fails.
  - It's the same family as the flake noted on #13, and as the existing `permission-denied` fallback in `recordPaymentAtomic` ("a concurrent commit can create the marker before this transaction reaches its create-only write").
  - It's intermittent: the PM's 7 local reruns passed, and my 40-run loop on fresh emulators is recorded in the PR #31 body.
  - Nothing in #31 (a docs-only commit) caused it.
- **Plan:**
  1. **B-1 regression:** the server-path case in `server-ledger.integration.mjs` (three concurrent first sales on a counterless 1001–1003 ledger, repeated over 20 fresh shops per run) must mint exactly 1004–1006 each time. Admin SDK transactions aren't rule-evaluated and retry on ABORTED, so if this ever fails it's a real server bug, and the test keeps it visible.
  2. **Until B-2:** the client-path test stays as it is. It's not retried, skipped or relaxed, as `scripts/test-firestore-ci.sh` requires. Any recurrence is recorded with its run ID and artifact in the PR that saw it.
  3. **After B-2:** the client-transaction counter path no longer exists, because the rules deny client counter writes. Cases 1–3 move to the server path (§12.1), which removes this failure mode from production code rather than masking it.
  4. **No client workaround.** Retrying on `permission-denied` in `createInvoiceAtomic` would hide real denials. If the loop gives a reproducible rate, we file a minimal repro with the Firebase emulator issue tracker (synthetic data only), separately and with approval.

## 13. Migration plan for existing client-written data
All current data is synthetic. The staging project is new and empty. `gen-lang-client-0316658005` holds no real shop, and no real shop is onboarded without Fahad's explicit approval.
1. **Read-only invariant check first.** `scripts/check-invariants.ts` writes nothing. Per shop, it checks that:
   - each invoice total equals its recomputed poisha total;
   - receipts sum to `amountPaid`, with no overpayment;
   - the counter isn't behind the highest invoice number;
   - no stock is negative.
   
   Run it on the emulator fixtures in CI, and against staging only after approval. It reports only.
2. **Read compatibility.** A legacy invoice without `cancelled` is not cancelled. Legacy payments, `invoiceKeys` and `paymentKeys` stay valid, because the hashing is identical (§2.3, with a test).
3. **Stock history.** Existing items have no movements. On the server's first touch of an item, it writes an `opening` movement equal to the current quantity, inside that same transaction, so the chain is consistent. An approved one-time admin script can do the same for every item; it's not run by the PR.
4. **Cutover order.** Server and client first, then the rules lockdown. For the new staging project that's one approved deploy (§10). An old cached bundle gets "Update the app" (§8).
5. **Export compatibility.** v1 exports restore. v2 adds the schema version, credit notes and flags (§9).
6. **Rollback.** See §11 B-2: server-written credit notes, movements and audit events are additive. Rolling back after a cancel needs the invariant check and a reconcile note, never a blind revert.

## 14. What a tampered client can still do after B-2
- It can read its own ledger.
- It can edit its profile, item names, prices, categories and thresholds, and customer contact details, within the rules. A price change affects only future sales.
- It can call the API with any payload. The server re-validates ownership, stock, prices, totals, caps, keys and archive state.
- It can record a receipt for cash that never changed hands. The app records money; it can't prove a handover.
- It **can't** write invoices, receipts, credit notes, movements, audit events, counters, keys or rate-limit buckets. It can't set stock quantity, and it can't delete an item, customer, invoice or receipt.

## 15. Review checklist (PM review of 7 Dec, §4 items 1–10)

| # | Review item | Addressed in |
| --- | --- | --- |
| 1 | Host is Vercel: a function entry, the #25 guard and env names, `public/**`, the marker in the function, no auto-deploy; Render and the other hosts removed | §0 D1–D2, §2.1, §10 |
| 2 | Reverse the scope cut: stock quantity (including on create) and item and customer deletes | §0 D4, §2.3, §5, §6 |
| 3 | Never delete an invoice: numbered credit notes, refund method, #28 | §0 D3, §2.3, §4 |
| 4 | Stock movements and audit events in the same transaction | §2.3, §3 |
| 5 | Auth-emulator CI test with real tokens and a second owner, pinned `firebase-tools` | §0 D5, §11 B-1 |
| 6 | Server-down behaviour | §0 D6, §8 |
| 7 | Migration plan | §13 |
| 8 | Gates 2–4: which files move, the same assertions, three concurrent first sales, export→restore | §11, §12.1, §9 |
| 9 | Rules and keys: `cancelKeys`, `stockMovements`, `auditEvents`, `rateLimits` denied; hashing pinned; same key with a different payload refused | §2.3, §6 |
| 10 | Trim the scope creep; one approved staging deploy | §10, §11.1 (the rev 1 host and estimate sections are removed) |
| also | Token-only uid, `email_verified`, ownerId on every read | §2.2 |
| also | Per-endpoint rate limits and failure policy, TTL as a console step | §7 |
| also | B-1/B-2 split, each with its own tests and rollback | §11 |
| also | Re-cut the fork's code and tests rather than re-implement | §2.4 |
| also | The counter `PERMISSION_DENIED` flake | §12.2 |
