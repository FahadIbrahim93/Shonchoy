# Financial integrity Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the 2026-11-27 payment, quantity, production-boot, and corrupt-store probes fail closed, and add `npm test` that encodes those probes.

**Architecture:** Pure functions in `domain/` own money, settlement, invoice numbers, and the forecast formula. `server.ts` calls them and stops overwriting a bad JSON file. The store remains JSON until the SQLite plan. Tests import `domain/` directly and boot `createApp()` against `SHONCHOY_DATA_DIR`.

**Tech Stack:** TypeScript, Express 5, Vitest, Supertest. No new database.

## Global Constraints

- HTTP taka values have two decimal places. Internal arithmetic for these rules uses integer paisa.
- Methods are `bkash`, `nagad`, `cash`.
- A payment larger than outstanding is HTTP 400. A smaller payment stays `paid: false`.
- Quantity is a positive integer. Line price is copied from the catalog item.
- VAT, when present, is a finite number from 0 through 100. Omitted VAT stays 5.
- Seed a missing file. On a corrupt file, rename it to `shonchoy-db.json.broken-<epochMs>` and exit 1 outside tests.
- Forecast labels are heuristics in English and Bangla.
- `npm start` and `npm run dev` keep working with `NODE_ENV` unset.
- Do not edit `docs/SCORECARD.md` in these commits.

---

### Task 1: Test runner and app factory

**Files:**

- Create: `vitest.config.ts`
- Create: `tests/health.test.ts`
- Modify: `package.json`
- Modify: `server.ts` (export `createApp` and `startServer`; gate `startServer()` so tests do not listen)

**Interfaces:**

- Consumes: nothing
- Produces:
  - `createApp(): express.Express`
  - `startServer(): Promise<void>`
  - `storePath(): string` reading `process.env.SHONCHOY_DATA_DIR` or `path.resolve(process.cwd(), 'data')`
  - Listen only when `process.env.SHONCHOY_DISABLE_LISTEN !== '1'`

- [ ] **Step 1: Add Vitest and write the failing health test**

`package.json` scripts gain `"test": "vitest run"`. Dev dependency: `vitest` and `supertest` plus `@types/supertest` matching the current major of Express 5's Node.

`vitest.config.ts`:

```ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    env: { SHONCHOY_DISABLE_LISTEN: '1' },
    fileParallelism: false,
  },
});
```

`tests/health.test.ts`:

```ts
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';

describe('GET /api/v1/health', () => {
  let app: import('express').Express;

  beforeAll(async () => {
    process.env.SHONCHOY_DATA_DIR = mkdtempSync(path.join(tmpdir(), 'shonchoy-'));
    const { createApp } = await import('../server');
    app = await createApp();
  });

  it('returns ok', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
  });
});
```

- [ ] **Step 2: Run the test and confirm it fails**

Run: `npx vitest run tests/health.test.ts`

Expected: FAIL because `createApp` is not exported and `/api/v1/health` does not exist.

- [ ] **Step 3: Split listen from the app**

Rename the current `startServer` body to `createApp`. `createApp` builds Express, registers routes, and returns the app. It does not call `listen`. The new `startServer` is:

```ts
export async function startServer() {
  const app = await createApp();
  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Shonchoy server running on http://0.0.0.0:${port}`);
  });
}

if (process.env.SHONCHOY_DISABLE_LISTEN !== '1') {
  startServer();
}
```

Add this route before the Vite/static branch:

```ts
app.get('/api/v1/health', (_req, res) => {
  res.json({ ok: true });
});
```

Replace the module-level `DATA_DIR` constant with:

```ts
export function storePath(): string {
  const dir = process.env.SHONCHOY_DATA_DIR
    ? path.resolve(process.env.SHONCHOY_DATA_DIR)
    : path.resolve(process.cwd(), 'data');
  return path.join(dir, 'shonchoy-db.json');
}
```

`readStore` and `writeStore` call `storePath()` on each use so tests can set the directory before import. `createApp` must call `readStore()` lazily on requests, which it already does.

`createApp` is async today because Vite is imported dynamically. Keep it async. The health test awaits it.

- [ ] **Step 4: Run the test and confirm it passes**

Run: `npx vitest run tests/health.test.ts`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add package.json package-lock.json vitest.config.ts tests/health.test.ts server.ts
git commit -m "test: add an app factory and a health route"
```

If `package-lock.json` does not exist yet, generate it with `npm install` and include it.

---

### Task 2: Money and payment method parsers

**Files:**

- Create: `domain/money.ts`
- Create: `tests/money.test.ts`

**Interfaces:**

- Consumes: nothing
- Produces:
  - `class ValidationError extends Error` with `status = 400`
  - `takaToPaisa(value: unknown, field: string): number`
  - `paisaToTaka(paisa: number): number`
  - `requirePositivePaisa(value: unknown, field: string): number`
  - `parsePaymentMethod(value: unknown): 'bkash' | 'nagad' | 'cash'`
  - `parseVatRate(value: unknown): number`
  - `parseQuantity(value: unknown): number`

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, expect, it } from 'vitest';
import {
  parsePaymentMethod,
  parseQuantity,
  parseVatRate,
  requirePositivePaisa,
  ValidationError,
} from '../domain/money';

describe('money parsers', () => {
  it('converts taka to paisa', () => {
    expect(requirePositivePaisa(22680, 'amount')).toBe(2_268_000);
    expect(requirePositivePaisa(1, 'amount')).toBe(100);
  });

  it('rejects non-finite amounts', () => {
    expect(() => requirePositivePaisa(Number.POSITIVE_INFINITY, 'amount')).toThrow(ValidationError);
    expect(() => requirePositivePaisa(Number.NaN, 'amount')).toThrow(ValidationError);
    expect(() => requirePositivePaisa('1', 'amount')).toThrow(ValidationError);
  });

  it('rejects unknown methods and non-integer quantities', () => {
    expect(() => parsePaymentMethod('bitcoin')).toThrow(ValidationError);
    expect(parsePaymentMethod('bkash')).toBe('bkash');
    expect(() => parseQuantity('nope')).toThrow(ValidationError);
    expect(() => parseQuantity(1.5)).toThrow(ValidationError);
    expect(parseQuantity(2)).toBe(2);
  });

  it('defaults omitted VAT to 5 and bounds it', () => {
    expect(parseVatRate(undefined)).toBe(5);
    expect(() => parseVatRate(101)).toThrow(ValidationError);
    expect(() => parseVatRate(Number.NaN)).toThrow(ValidationError);
  });
});
```

- [ ] **Step 2: Run `npx vitest run tests/money.test.ts` and confirm FAIL (`domain/money` missing).**

- [ ] **Step 3: Implement `domain/money.ts`**

```ts
export class ValidationError extends Error {
  readonly status = 400;
  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

export function takaToPaisa(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new ValidationError(`${field} must be a finite number.`);
  }
  const paisa = Math.round(value * 100);
  if (!Number.isSafeInteger(paisa)) {
    throw new ValidationError(`${field} is out of range.`);
  }
  return paisa;
}

export function paisaToTaka(paisa: number): number {
  return paisa / 100;
}

export function requirePositivePaisa(value: unknown, field: string): number {
  const paisa = takaToPaisa(value, field);
  if (paisa <= 0) {
    throw new ValidationError(`${field} must be greater than zero.`);
  }
  return paisa;
}

export const PAYMENT_METHODS = ['bkash', 'nagad', 'cash'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export function parsePaymentMethod(value: unknown): PaymentMethod {
  if (typeof value !== 'string' || !(PAYMENT_METHODS as readonly string[]).includes(value)) {
    throw new ValidationError('Payment method must be bkash, nagad, or cash.');
  }
  return value as PaymentMethod;
}

export function parseVatRate(value: unknown): number {
  if (value === undefined || value === null || value === '') return 5;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100) {
    throw new ValidationError('VAT rate must be a finite number from 0 to 100.');
  }
  return value;
}

export function parseQuantity(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
    throw new ValidationError('Quantity must be a positive integer.');
  }
  return value;
}
```

- [ ] **Step 4: Run `npx vitest run tests/money.test.ts`. Expected: PASS.**

- [ ] **Step 5: Commit**

```bash
git add domain/money.ts tests/money.test.ts
git commit -m "feat: parse finite taka amounts and payment methods"
```

---

### Task 3: Settlement rule

**Files:**

- Create: `domain/payment.ts`
- Create: `tests/payment.test.ts`
- Modify: `server.ts` payment route (`app.post('/api/v1/payments'...)`)

**Interfaces:**

- Consumes: `requirePositivePaisa`, `parsePaymentMethod`, `paisaToTaka`, `ValidationError`
- Produces:
  - `outstandingPaisa(totalPaisa: number, completedPaisa: number): number`
  - `settle(totalPaisa: number, completedPaisa: number, amountPaisa: number): { outstandingAfter: number; paid: boolean }`

- [ ] **Step 1: Write the failing unit test**

```ts
import { describe, expect, it } from 'vitest';
import { ValidationError } from '../domain/money';
import { settle } from '../domain/payment';

describe('settle', () => {
  const total = 2_268_000;

  it('keeps the invoice open when the payment is partial', () => {
    expect(settle(total, 0, 100)).toEqual({ outstandingAfter: 2_267_900, paid: false });
  });

  it('marks the invoice paid only when the balance reaches zero', () => {
    expect(settle(total, 2_267_900, 100)).toEqual({ outstandingAfter: 0, paid: true });
  });

  it('rejects overpayment and a second payment on a settled invoice', () => {
    expect(() => settle(total, 0, total + 1)).toThrow(ValidationError);
    expect(() => settle(total, total, 100)).toThrow(ValidationError);
  });
});
```

- [ ] **Step 2: Run `npx vitest run tests/payment.test.ts`. Expected: FAIL.**

- [ ] **Step 3: Implement `domain/payment.ts`**

```ts
import { ValidationError } from './money';

export function outstandingPaisa(totalPaisa: number, completedPaisa: number): number {
  return totalPaisa - completedPaisa;
}

export function settle(totalPaisa: number, completedPaisa: number, amountPaisa: number): {
  outstandingAfter: number;
  paid: boolean;
} {
  const outstanding = outstandingPaisa(totalPaisa, completedPaisa);
  if (outstanding <= 0) {
    throw new ValidationError('This invoice has no outstanding balance.');
  }
  if (amountPaisa > outstanding) {
    throw new ValidationError('Amount exceeds the outstanding balance.');
  }
  const outstandingAfter = outstanding - amountPaisa;
  return { outstandingAfter, paid: outstandingAfter === 0 };
}
```

Wire the payment route:

- Parse `amount` with `requirePositivePaisa(amount, 'amount')`.
- Parse `method` with `parsePaymentMethod(method)`.
- Sum existing payments for that invoice whose `status === 'completed'` by converting each stored taka amount with `takaToPaisa`. If a stored amount is not a finite number, respond 500 and do not write.
- Call `settle(takaToPaisa(invoice.total, 'invoice total'), completed, amountPaisa)`.
- Persist `amount` as `paisaToTaka(amountPaisa)`.
- Set `invoice.paid` from `settle(...).paid`.
- Set `invoice.paymentMethod` only when `paid` is true.
- Map `ValidationError` to `res.status(400).json({ error: error.message })`.
- Keep the duplicate transaction-id check and its HTTP 409.

- [ ] **Step 4: Add `tests/payments.http.test.ts`**

```ts
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';

describe('POST /api/v1/payments', () => {
  let app: import('express').Express;

  beforeAll(async () => {
    process.env.SHONCHOY_DATA_DIR = mkdtempSync(path.join(tmpdir(), 'shonchoy-pay-'));
    const { createApp } = await import('../server');
    app = await createApp();
  });

  it('records 1 taka without marking INV-2026-1003 paid', async () => {
    const created = await request(app).post('/api/v1/payments').send({
      invoiceId: 'inv-1003',
      method: 'cash',
      transactionId: 'AUDIT-PARTIAL-1',
      amount: 1,
    });
    expect(created.status).toBe(201);
    expect(created.body.data.amount).toBe(1);
    const invoices = await request(app).get('/api/v1/invoices');
    const invoice = invoices.body.data.find((row: { id: string }) => row.id === 'inv-1003');
    expect(invoice.paid).toBe(false);
    expect(invoice.total).toBe(22680);
  });

  it('rejects an unknown method and a non-finite amount', async () => {
    const method = await request(app).post('/api/v1/payments').send({
      invoiceId: 'inv-1005',
      method: 'bitcoin',
      transactionId: 'AUDIT-BITCOIN-1',
      amount: 10,
    });
    expect(method.status).toBe(400);
    const infinite = await request(app)
      .post('/api/v1/payments')
      .set('Content-Type', 'application/json')
      .send('{"invoiceId":"inv-1005","method":"cash","transactionId":"AUDIT-INF-1","amount":1e309}');
    expect(infinite.status).toBe(400);
  });

  it('rejects a repeated transaction id', async () => {
    const again = await request(app).post('/api/v1/payments').send({
      invoiceId: 'inv-1005',
      method: 'cash',
      transactionId: 'AUDIT-PARTIAL-1',
      amount: 1,
    });
    expect(again.status).toBe(409);
  });
});
```

- [ ] **Step 5: Run `npx vitest run tests/payment.test.ts tests/payments.http.test.ts`. Expected: PASS.**

- [ ] **Step 6: Commit**

```bash
git add domain/payment.ts tests/payment.test.ts tests/payments.http.test.ts server.ts
git commit -m "fix: settle invoices from outstanding balance"
```

---

### Task 4: Invoice lines, catalog price, and sequence

**Files:**

- Create: `domain/invoiceNumber.ts`
- Create: `tests/invoice.test.ts`
- Modify: `server.ts` `POST /api/v1/invoices` and the seed writer so the store keeps `nextInvoiceSeq`

**Interfaces:**

- Consumes: `parseQuantity`, `parseVatRate`, `takaToPaisa`, `paisaToTaka`
- Produces: `allocateInvoiceNumber(lastSeq: number, createdAt: Date): { seq: number; invoiceNumber: string }`

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, expect, it } from 'vitest';
import { allocateInvoiceNumber } from '../domain/invoiceNumber';

describe('allocateInvoiceNumber', () => {
  it('uses the UTC year and the next sequence', () => {
    const allocated = allocateInvoiceNumber(1005, new Date('2027-01-02T00:00:00.000Z'));
    expect(allocated).toEqual({ seq: 1006, invoiceNumber: 'INV-2027-1006' });
  });

  it('does not derive the sequence from a list length', () => {
    const first = allocateInvoiceNumber(1005, new Date('2026-11-27T00:00:00.000Z'));
    const second = allocateInvoiceNumber(first.seq, new Date('2026-11-27T00:00:00.000Z'));
    expect(second.invoiceNumber).toBe('INV-2026-1007');
  });
});
```

Add an HTTP test that posts a line `{ itemId: 'itm-1', quantity: 'nope', price: 1 }` and expects 400, then reads the item and expects quantity `42` (the fixture value). Post a valid line with `price: 1` and expect the stored line price to equal the catalog price `3450`, not `1`.

- [ ] **Step 2: Run `npx vitest run tests/invoice.test.ts`. Expected: FAIL.**

- [ ] **Step 3: Implement**

```ts
export function allocateInvoiceNumber(lastSeq: number, createdAt: Date): {
  seq: number;
  invoiceNumber: string;
} {
  const seq = lastSeq + 1;
  const year = createdAt.getUTCFullYear();
  return { seq, invoiceNumber: `INV-${year}-${seq}` };
}
```

On store load, if `nextInvoiceSeq` is missing, set it to the maximum numeric suffix of existing `INV-*-*` numbers, or `1000` when there are none, and persist that field. `createSeedData` sets `nextInvoiceSeq` to `1005`.

Invoice line loop:

```ts
const qty = parseQuantity(line.quantity);
const invItem = store.items.find((it) => it.id === line.itemId);
if (!invItem) {
  return res.status(400).json({ error: 'Invalid line item or quantity.' });
}
if (invItem.quantity < qty) {
  return res.status(400).json({
    error: `Insufficient stock for ${invItem.name} (available: ${invItem.quantity}).`,
  });
}
```

Use `invItem.price` as the line price. Ignore `line.price`. Compute subtotal, VAT, and total in paisa, then convert back with `paisaToTaka`. Decrement stock only after every line has passed validation, then call `allocateInvoiceNumber(store.nextInvoiceSeq, new Date())` and store the new sequence before `writeStore`.

`parseQuantity` throws `ValidationError`. The route catches it and returns 400 without `writeStore`.

- [ ] **Step 4: Run `npx vitest run tests/invoice.test.ts`. Expected: PASS.**

- [ ] **Step 5: Commit**

```bash
git add domain/invoiceNumber.ts tests/invoice.test.ts server.ts types.ts
git commit -m "fix: validate invoice lines and allocate invoice numbers"
```

Add `nextInvoiceSeq: number` to the store type in `server.ts`. Do not put it on the public invoice type.

---

### Task 5: Corrupt store and production boot

**Files:**

- Modify: `server.ts` `readStore` catch block and the `app.get('*')` production fallback
- Create: `tests/store.test.ts`
- Create: `tests/production-boot.test.ts`

**Interfaces:**

- Consumes: `storePath()`
- Produces: `loadStore(): ShonchoyStore` which throws `StoreCorruptError` after renaming the file. `createApp()` does not register `app.get('*')`.

- [ ] **Step 1: Write the failing tests**

Store test: write `{ this is not json` to the file from `storePath()`, call `readStore()`, expect `StoreCorruptError`, expect the original path to be absent, expect exactly one `shonchoy-db.json.broken-*` file whose contents are the bad text. A second test points `SHONCHOY_DATA_DIR` at an empty directory, calls `readStore()`, and expects a JSON document with item `itm-1`. The corrupt test must not leave a new seed at the original path.

Production test: set `NODE_ENV=production`, point static files at a temp `dist` that contains `index.html`, call `createApp()`, expect it to resolve. `supertest` `GET /api/v1/health` returns 200. `GET /` returns the temp HTML.

- [ ] **Step 2: Run both tests. Expected: FAIL. The current catch writes seed JSON. `createApp()` throws `Missing parameter name` when `NODE_ENV=production`.**

- [ ] **Step 3: Implement**

```ts
export class StoreCorruptError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'StoreCorruptError';
  }
}

function preserveAndThrow(error: unknown): never {
  const file = storePath();
  const broken = `${file}.broken-${Date.now()}`;
  fs.renameSync(file, broken);
  throw new StoreCorruptError(`Unable to read store data from ${file}. Preserved as ${broken}.`, {
    cause: error,
  });
}
```

`readStore` uses `preserveAndThrow` in the catch. It does not call `createSeedData` there. Startup does:

```ts
try {
  readStore();
} catch (error) {
  console.error(error);
  if (process.env.SHONCHOY_DISABLE_LISTEN === '1') throw error;
  process.exit(1);
}
```

Replace `app.get('*', ...)` with:

```ts
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Not found.' });
});
app.use(express.static(distPath));
app.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  res.sendFile(path.join(distPath, 'index.html'));
});
```

Register the API 404 after the API routes and before the static files.

- [ ] **Step 4: Run `npx vitest run tests/store.test.ts tests/production-boot.test.ts`. Expected: PASS.**

- [ ] **Step 5: Commit**

```bash
git add server.ts tests/store.test.ts tests/production-boot.test.ts
git commit -m "fix: keep corrupt store files and boot on Express 5"
```

---

### Task 6: Heuristic forecast copy

**Files:**

- Create: `domain/forecast.ts`
- Create: `tests/forecast.test.ts`
- Modify: `server.ts` `buildForecast` to call `domain/forecast.ts`
- Modify: `i18n.ts` keys `projectedForecast`
- Modify: `index.html` description and og:description
- Modify: `metadata.json` description

**Interfaces:**

- Consumes: invoice totals and dates
- Produces: `FORECAST_BASELINE_TAKA`, `FORECAST_DAILY_TREND` (0.035), `FORECAST_WEEKDAY_AMPLITUDE` (0.08), `FORECAST_WEEKDAY_FREQUENCY` (1.1), `FORECAST_METHOD = 'heuristic'`, `buildForecast(invoices): ForecastPoint[]`

- [ ] **Step 1: Write a test that builds a forecast from an empty invoice list and expects the day-1 projected value to equal `Math.round(12000 * (1 + 0.035) * (1 + Math.sin(1.1) * 0.08))`. Assert the constants export `FORECAST_METHOD` as `heuristic`.**

- [ ] **Step 2: Run `npx vitest run tests/forecast.test.ts`. Expected: FAIL.**

- [ ] **Step 3: Move the current formula into `domain/forecast.ts` unchanged, with the constants named.** The comment above the formula states it is an uncalibrated demo curve, not a fitted model. `GET /api/v1/forecast` response gains `"method": "heuristic"` beside `data`.

  Set copy:

  - `i18n.ts` English `projectedForecast`: `Heuristic forecast`
  - `i18n.ts` Bangla `projectedForecast`: `আনুমানিক পূর্বাভাস`
  - `index.html` and `metadata.json`: describe a heuristic sales chart and a separate AI advisor. Remove the phrase `AI sales forecasting`.

- [ ] **Step 4: Run `npx vitest run tests/forecast.test.ts` and `npx tsc --noEmit`. Expected: both exit 0.**

- [ ] **Step 5: Commit**

```bash
git add domain/forecast.ts tests/forecast.test.ts server.ts i18n.ts index.html metadata.json
git commit -m "fix: label the sales chart as a heuristic forecast"
```

---

### Task 7: Phase evidence

- [ ] **Run `npm test` and `npm run lint`.** Expected: exit 0.
- [ ] **Verifier writes `docs/evidence/<date>-financial-integrity.md` with those exit codes and the names of the probe tests.**
- [ ] **Scorer may raise Standards to 7, Business to 6, Tests to 6, and Extra to 5.** Security stays 2. The minimum stays 2 until the auth plan. Do not set any dimension to 8 in this phase. SQLite, sessions, and CI are still absent, so the 8 bars in the rubric are not met.
