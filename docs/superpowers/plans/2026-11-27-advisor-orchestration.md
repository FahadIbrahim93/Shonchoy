# Advisor orchestration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the single-shot store snapshot in `POST /api/v1/assistant` with the router, specialists, synthesizer, and grounding check in `docs/AGENT_ORCHESTRATION.md`.

**Architecture:** Specialists read the `Store` and return memos. A stubbable `complete()` function is the only model call. Grounding either keeps that text or swaps in the briefing. The route is behind the operator gate from the auth plan.

**Tech Stack:** Existing `@google/genai` client, Vitest, the SQLite store.

## Global Constraints

- Plans 1 and 2 are green.
- No write tools. The advisor cannot call `createInvoice` or `recordPayment`.
- One model call per request. Timeout 20 seconds.
- Memo JSON includes no phone, street address, address history, or transaction id.
- Missing API key, model error, timeout, and grounding failure return HTTP 200 with `source: "briefing"`.
- `GEMINI_MODEL` overrides the model id. The default stays the current source literal `gemini-4-hydrogen` until the owner sets a model the provider accepts. Tests do not call the network, so they do not certify that id.
- Rate limit: 20 assistant calls per session per 10 minutes, then HTTP 429.
- Log `advisor specialist=... source=... grounded=... durationMs=...` and nothing else from the request.
- Chart copy remains the heuristic labels from plan 1.

---

### Task 1: Router

**Files:**

- Create: `server/advisor/router.ts`
- Create: `tests/advisor-router.test.ts`

**Interfaces:**

- Produces: `routeQuestion(question: string): Array<'inventory' | 'receivables' | 'forecast' | 'payments'>`

- [ ] **Step 1: Write the failing tests from the orchestration spec.**

```ts
import { describe, expect, it } from 'vitest';
import { routeQuestion } from '../server/advisor/router';

describe('routeQuestion', () => {
  it('sends restock questions to inventory only', () => {
    expect(routeQuestion('Which items need restocking urgently?')).toEqual(['inventory']);
  });

  it('sends unpaid questions to receivables only', () => {
    expect(routeQuestion('Summarize unpaid customer invoices')).toEqual(['receivables']);
  });

  it('unions overlapping keywords', () => {
    expect(routeQuestion('unpaid invoices and low stock')).toEqual(['inventory', 'receivables']);
  });

  it('runs every specialist when nothing matches', () => {
    expect(routeQuestion('How is the shop doing?')).toEqual([
      'inventory',
      'receivables',
      'forecast',
      'payments',
    ]);
  });
});
```

- [ ] **Step 2: Run `npx vitest run tests/advisor-router.test.ts`. Expected: FAIL.**

- [ ] **Step 3: Implement the keyword table in `docs/AGENT_ORCHESTRATION.md`.** Match on the lowercased question. Preserve the specialist order inventory, receivables, forecast, payments.

- [ ] **Step 4: Re-run the test. Expected: PASS.**

- [ ] **Step 5: Commit `feat: route advisor questions to specialists`.**

---

### Task 2: Specialists and the allowlist

**Files:**

- Create: `server/advisor/specialists.ts`
- Create: `server/advisor/allowlist.ts`
- Create: `tests/advisor-memos.test.ts`

**Interfaces:**

- Consumes: `Store`, `buildForecast`
- Produces: `buildMemos(store: Store, names: SpecialistName[], now: Date): AdvisorMemo[]` and `assertMemoAllowed(memo: AdvisorMemo): void`

- [ ] **Step 1: Write tests.**

  A fixture store with one low-stock item, one unpaid invoice that has a phone and a street address on the customer record, and one payment with a transaction id.

  - Inventory memo facts are `name`, `sku`, `quantity`, `threshold`, `priceTaka` only.
  - Receivables facts are `invoiceNumber`, `customerName`, `outstandingTaka` only.
  - Forecast facts include `method: 'heuristic'`, `dailyTrend: 0.035`, `weekdayAmplitude: 0.08`.
  - Payments facts are `{ method, count, sumTaka }` buckets.
  - `assertMemoAllowed` throws if any memo JSON contains the fixture phone, the street, or the transaction id.

- [ ] **Step 2: Run `npx vitest run tests/advisor-memos.test.ts`. Expected: FAIL.**

- [ ] **Step 3: Implement the specialists as straight queries.** Forecast calls `buildForecast` and adds the named constants. `assertMemoAllowed` walks the JSON and throws if a key is `phone`, `address`, `currentAddress`, `transactionId`, or `transaction_id`, or if a string value equals a banned field the caller passes in. The memo builder calls `assertMemoAllowed` before returning.

- [ ] **Step 4: Re-run the test. Expected: PASS.**

- [ ] **Step 5: Commit `feat: build redacted advisor memos`.**

---

### Task 3: Grounding and briefing

**Files:**

- Create: `server/advisor/grounding.ts`
- Create: `server/advisor/briefing.ts`
- Create: `tests/advisor-grounding.test.ts`

**Interfaces:**

- Consumes: `AdvisorMemo[]`
- Produces:
  - `groundAnswer(text: string, memos: AdvisorMemo[]): { grounded: boolean; answer: string }`
  - `renderBriefing(memos: AdvisorMemo[], locale: 'en' | 'bn'): string`

- [ ] **Step 1: Write the tests from the spec.** Text `Reorder 40 units` with memo quantity `8` returns `grounded: false` and the briefing text. Text that contains `8` and the sku returns `grounded: true` and the original text. The briefing for a forecast memo contains `heuristic` in English and `আনুমানিক` in Bengali, and does not contain `AI forecast`.

- [ ] **Step 2: Run `npx vitest run tests/advisor-grounding.test.ts`. Expected: FAIL.**

- [ ] **Step 3: Implement number extraction with `/-?\d+(?:\.\d+)?/g`.** Compare each number to the numbers found in `JSON.stringify(memos)` after rounding both to 2 decimal places. Ignore `7` when a forecast memo is present. On failure, `answer` is `renderBriefing(...)`.

  English briefing, one sentence per memo, in specialist order:

  - inventory: `Low stock: <name> (<sku>) has <quantity> on hand, threshold <threshold>.`
  - receivables: `<invoiceNumber> for <customerName> has ৳<outstandingTaka> outstanding.`
  - forecast: `Heuristic forecast for <date> is ৳<forecastRevenue>.`
  - payments: `<method> completed payments: <count>, total ৳<sumTaka>.`

  Bengali uses the same fields with these templates:

  - inventory: `কম মজুদ: <name> (<sku>) হাতে <quantity>, সীমা <threshold>।`
  - receivables: `<invoiceNumber>, <customerName>, বকেয়া ৳<outstandingTaka>।`
  - forecast: `<date> তারিখের আনুমানিক পূর্বাভাস ৳<forecastRevenue>।`
  - payments: `<method> সম্পন্ন পেমেন্ট: <count>টি, মোট ৳<sumTaka>।`

- [ ] **Step 4: Re-run the test. Expected: PASS.**

- [ ] **Step 5: Commit `feat: ground advisor numbers against specialist memos`.**

---

### Task 4: Route wiring

**Files:**

- Create: `server/advisor/run.ts`
- Create: `server/routes/assistant.ts`
- Create: `tests/advisor-route.test.ts`
- Modify: `server/app.ts` to mount the route behind `requireOperator`
- Modify: `services/api.ts` only if the response type needs `source`
- Delete the inline assistant handler from `server.ts` if any of it remains

**Interfaces:**

- Consumes: router, memos, grounding, briefing
- Produces: `runAdvisor(input: { question: string; locale: 'en' | 'bn'; complete?: (prompt: string) => Promise<string> }): Promise<AdvisorAnswer>`

```ts
export async function runAdvisor(input: {
  question: string;
  locale: 'en' | 'bn';
  store: Store;
  now: Date;
  complete?: (prompt: string) => Promise<string>;
}): Promise<AdvisorAnswer>
```

When `complete` is omitted, the production function calls `@google/genai` with `process.env.GEMINI_MODEL || 'gemini-4-hydrogen'` and the system instruction in `docs/AGENT_ORCHESTRATION.md`. When `GEMINI_API_KEY` is unset, skip `complete` and return the briefing.

- [ ] **Step 1: Write `tests/advisor-route.test.ts`.**

  - Signed-in session, no API key: HTTP 200, `source` is `briefing`, body has no phone string from the fixture.
  - Stub `complete` that returns `Reorder 40 units`: HTTP 200, `source` is `briefing`, `grounded` is false.
  - Stub `complete` that repeats the fixture quantity: `source` is `model`.
  - Question of 1001 characters: HTTP 400.
  - 21st call in the window: HTTP 429.
  - No session: HTTP 401.

- [ ] **Step 2: Run `npx vitest run tests/advisor-route.test.ts`. Expected: FAIL.**

- [ ] **Step 3: Implement `runAdvisor` and the route.** Catch model errors and return the briefing. Enforce the 20-call limiter in a `Map` keyed by session id.

- [ ] **Step 4: Run `npm test`. Expected: PASS.**

- [ ] **Step 5: Commit `feat: orchestrate the shop advisor through specialist memos`.**

---

### Task 5: Phase evidence

- [ ] **Run `npm test`.** Expected: exit 0. The suite includes the router, allowlist, grounding, and route tests.
- [ ] **Verifier writes `docs/evidence/<date>-advisor.md` and records `security: pass` only if the memo test still rejects phone, address, and transaction id.**
- [ ] **Scorer sets Business Alignment to 8 when plan 1’s heuristic labels are still in `i18n.ts` and this phase’s tests pass.** The advisor does not lift Security on its own if plan 2 already set Security to 8; if a memo test fails, Security goes back to 7 until it passes.
