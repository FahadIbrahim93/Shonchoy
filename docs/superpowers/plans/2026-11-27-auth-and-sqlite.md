# Operator auth and SQLite Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move the ledger into a SQLite transaction boundary and require an operator session on every data route.

**Architecture:** `Store` is the only persistence API routes call. `server/store/sqlite.ts` implements it with `node:sqlite` `DatabaseSync`. `server/auth/session.ts` signs an httpOnly cookie with `SESSION_SECRET`. The JSON loader remains as the one-time migration into SQLite, then requests stop writing `shonchoy-db.json`.

**Tech Stack:** Node 22 `node:sqlite` with `--experimental-sqlite`, Express 5, Vitest, `node:crypto` scrypt.

## Global Constraints

- Plan 1 is already merged and `npm test` is green.
- One operator. `OPERATOR_PASSWORD` and `SESSION_SECRET` are required. If either is missing, `startServer()` logs the missing name and exits 1. Tests set both.
- Cookie name is `shonchoy_session`. Attributes: `HttpOnly`, `SameSite=Lax`, `Path=/`. `Secure` when `NODE_ENV=production`.
- Session lifetime is 12 hours.
- Password compare uses `scrypt` via `node:crypto`. Do not store the password in the database.
- Paisa columns are integers. API JSON is still taka.
- `createInvoice` and `recordPayment` each run inside `db.exec('BEGIN')` / `COMMIT`, with `ROLLBACK` on failure.
- List methods take `{ limit, cursor }` and reject `limit` above 200. Default `limit` is 50.
- Start scripts pass `--experimental-sqlite` on Node 22. `dev` uses `NODE_OPTIONS='--experimental-sqlite' tsx server.ts`. `start` and `test` set the same flag.
- Do not edit the scorecard inside implementation commits.

---

### Task 1: Store interface

**Files:**

- Create: `server/store/types.ts`
- Create: `tests/store-contract.test.ts`

**Interfaces:**

- Produces the `Store` type below. Later tasks implement it. The contract test uses a memory implementation only as a type-check fixture; the SQLite task re-runs the same assertions against `openDatabase(':memory:')`.

```ts
export interface Page<T> {
  data: T[];
  nextCursor: string | null;
}

export interface ListQuery {
  limit?: number;
  cursor?: string | null;
}

export interface NewInvoiceLine {
  itemId: string;
  quantity: number;
}

export interface CreateInvoiceInput {
  customerId?: string;
  customerName: string;
  customerPhone?: string;
  customerAddress?: string;
  lines: NewInvoiceLine[];
  vatRate: number;
  notePayment?: { method: 'bkash' | 'nagad' | 'cash'; transactionId: string };
}

export interface RecordPaymentInput {
  invoiceId: string;
  method: 'bkash' | 'nagad' | 'cash';
  transactionId: string;
  amountTaka: number;
}

export interface Store {
  listItems(query: ListQuery): Page<import('../../types').InventoryItem>;
  listCustomers(query: ListQuery): Page<import('../../types').Customer>;
  listInvoices(query: ListQuery): Page<import('../../types').Invoice>;
  listPayments(query: ListQuery): Page<import('../../types').Payment>;
  createInvoice(input: CreateInvoiceInput): import('../../types').Invoice;
  recordPayment(input: RecordPaymentInput): import('../../types').Payment;
  close(): void;
}
```

- [ ] **Step 1: Add `server/store/types.ts` with the interfaces above.**
- [ ] **Step 2: Run `npx tsc --noEmit`. Expected: exit 0.**
- [ ] **Step 3: Commit `feat: define the ledger store interface`.**

---

### Task 2: SQLite schema and migration

**Files:**

- Create: `server/store/sqlite.ts`
- Create: `tests/sqlite-ledger.test.ts`
- Modify: `package.json` scripts to set `NODE_OPTIONS=--experimental-sqlite`

**Schema:**

```sql
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE items (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  sku TEXT NOT NULL UNIQUE,
  category TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity >= 0),
  price_paisa INTEGER NOT NULL CHECK (price_paisa > 0),
  low_stock_threshold INTEGER NOT NULL CHECK (low_stock_threshold >= 1),
  updated_at TEXT NOT NULL
);
CREATE TABLE customers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  current_address TEXT NOT NULL DEFAULT '',
  address_history_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE invoices (
  id TEXT PRIMARY KEY,
  invoice_number TEXT NOT NULL UNIQUE,
  customer_id TEXT NOT NULL,
  customer_name TEXT NOT NULL,
  customer_phone TEXT,
  customer_address TEXT,
  subtotal_paisa INTEGER NOT NULL,
  vat_rate REAL NOT NULL,
  vat_paisa INTEGER NOT NULL,
  total_paisa INTEGER NOT NULL,
  paid INTEGER NOT NULL CHECK (paid IN (0, 1)),
  payment_method TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE invoice_lines (
  invoice_id TEXT NOT NULL,
  line_no INTEGER NOT NULL,
  item_id TEXT NOT NULL,
  name TEXT NOT NULL,
  sku TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  price_paisa INTEGER NOT NULL CHECK (price_paisa > 0),
  PRIMARY KEY (invoice_id, line_no)
);
CREATE TABLE payments (
  id TEXT PRIMARY KEY,
  invoice_id TEXT NOT NULL,
  invoice_number TEXT NOT NULL,
  customer_name TEXT NOT NULL,
  method TEXT NOT NULL CHECK (method IN ('bkash', 'nagad', 'cash')),
  transaction_id TEXT NOT NULL UNIQUE,
  amount_paisa INTEGER NOT NULL CHECK (amount_paisa > 0),
  status TEXT NOT NULL CHECK (status = 'completed'),
  created_at TEXT NOT NULL
);
```

`meta.nextInvoiceSeq` is the sequence from plan 1.

- [ ] **Step 1: Write `tests/sqlite-ledger.test.ts`.** Open a temp file database. Insert the rice fixture at quantity 42 and price 345000 paisa. Create an invoice for quantity 5. Expect quantity 37 and line `price_paisa` 345000. Record a payment of 1 taka. Expect `paid` 0. Record the remaining outstanding. Expect `paid` 1. A second payment throws `ValidationError`. A `bitcoin` method never reaches SQL because `parsePaymentMethod` throws first. `listInvoices({ limit: 1 })` returns one row and a non-null `nextCursor`. `listInvoices({ limit: 201 })` throws `ValidationError`.
- [ ] **Step 2: Run `npx vitest run tests/sqlite-ledger.test.ts`. Expected: FAIL.**
- [ ] **Step 3: Implement `openDatabase(filename: string): Store`.** Enable foreign keys. `recordPayment` and `createInvoice` use a transaction. Map rows back to the existing `types.ts` interfaces in taka so the React client does not change.
- [ ] **Step 4: Add `migrateJsonFile(jsonPath: string, db: Store)`.** Read the fixture once. If `meta.migratedFromJson` is already `1`, do nothing. Convert prices with `takaToPaisa`. If any amount is non-finite, throw and do not commit.
- [ ] **Step 5: Run the test. Expected: PASS.**
- [ ] **Step 6: Commit `feat: store the ledger in SQLite`.**

---

### Task 3: Routes use the store

**Files:**

- Create: `server/app.ts`
- Create: `server/routes/items.ts`
- Create: `server/routes/customers.ts`
- Create: `server/routes/invoices.ts`
- Create: `server/routes/payments.ts`
- Create: `server/routes/forecast.ts`
- Modify: `server.ts` so it only loads env, calls `startServer`, and listens
- Modify: the HTTP tests from plan 1 to keep passing against the new app

**Interfaces:**

- Consumes: `Store`, `domain/money.ts`, `domain/payment.ts`, `domain/forecast.ts`
- Produces: `createApp(store: Store): express.Express`

- [ ] **Step 1: Move each route group into its file.** Handlers read `req.query.limit` and `req.query.cursor` and pass them to the store. They do not import `fs`.
- [ ] **Step 2: Point plan 1 HTTP tests at a temp SQLite file via `SHONCHOY_DB`.**
- [ ] **Step 3: Run `npm test`. Expected: PASS, including partial payment, `bitcoin`, `1e309`, quantity `"nope"`, duplicate transaction id, and catalog price.**
- [ ] **Step 4: Commit `refactor: move route handlers onto the store`.**

`server.ts` after this task is the process entry: env, open database, migrate JSON if the sqlite file is new, `createApp`, listen on `0.0.0.0`. Seed data moves to `server/store/seed.ts` and runs only when the sqlite file is created and the JSON fixture is absent.

---

### Task 4: Operator session

**Files:**

- Create: `server/auth/session.ts`
- Create: `server/auth/gate.ts`
- Create: `tests/auth.test.ts`
- Modify: `server/app.ts` to mount the gate
- Modify: `.env.example`

**Interfaces:**

- Consumes: `OPERATOR_PASSWORD`, `SESSION_SECRET`
- Produces:
  - `POST /api/v1/session` body `{ password: string }` sets the cookie and returns `{ ok: true }`
  - `POST /api/v1/session/logout` clears the cookie
  - `requireOperator` returns 401 `{ error: 'Sign in required.' }` when the cookie is missing or invalid
  - `GET /api/v1/health` stays public

- [ ] **Step 1: Write `tests/auth.test.ts`.** With the env vars set: `GET /api/v1/customers` is 401; `POST /api/v1/payments` is 401; `POST /api/v1/session` with the wrong password is 401 and sets no cookie; the right password then allows `GET /api/v1/customers` to return 200. A tampered cookie is 401.
- [ ] **Step 2: Run `npx vitest run tests/auth.test.ts`. Expected: FAIL.**
- [ ] **Step 3: Implement the cookie.** HMAC-SHA256 over `exp` and a random id, secret from `SESSION_SECRET`. Compare passwords with `crypto.scrypt` and `timingSafeEqual`. The gate wraps every `/api/v1` router except health and session login.
- [ ] **Step 4: Add `.env.example` lines `OPERATOR_PASSWORD=` and `SESSION_SECRET=`. Remove `HIGH_STOCK_THRESHOLD`.**
- [ ] **Step 5: Run `npm test`. Expected: PASS.** The UI task is separate and does not block the API score. Add a minimal sign-in form in `App.tsx` that posts to `/api/v1/session` and reloads data. Credentials: `same-origin` is the default for `fetch` on this origin; set `credentials: 'include'` in `services/api.ts` `request()`.
- [ ] **Step 6: Commit `feat: require an operator session on data routes`.**

---

### Task 5: Request log

**Files:**

- Modify: `server/app.ts`
- Create: `tests/request-log.test.ts`

- [ ] **Step 1: Test that a health request causes one log line matching `^request method=GET path=/api/v1/health status=200 durationMs=\d+$`. The test spies on `console.log`. Post a payment and assert the log line does not contain the transaction id or the body.**
- [ ] **Step 2: Implement the middleware and run the test. Expected: PASS.**
- [ ] **Step 3: Commit `feat: log request method path status and duration`.**

---

### Task 6: Phase evidence

- [ ] **Run `npm test`, `npm run lint`, and `NODE_ENV=production node --experimental-sqlite server.ts` against a temp database long enough to `curl` `/api/v1/health` and confirm HTTP 200, then stop it.**
- [ ] **Verifier writes `docs/evidence/<date>-auth-sqlite.md`.**
- [ ] **Scorer may set Code Quality, Readability, Performance, Architecture, and Security to 8 when the evidence shows the unauthenticated customer probe is 401, the settlement tests pass, list limit 201 is rejected, and `server.ts` no longer contains `createSeedData` or `generateContent`.** Standards can be 8 when the SQLite checks reject non-integer paisa. Business stays below 8 until the advisor plan removes the remaining “AI forecast” marketing if any remains, and until the chart label test from plan 1 is still green. Team stays 3 or 6. Extra can move to 7. It reaches 8 only with CI in the program plan.
