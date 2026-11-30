# Agent orchestration

Shonchoy has two agent systems. They do not share a runtime. The advisor answers a shop question from store data. The repository agents change the codebase and are the only ones allowed to move `docs/SCORECARD.md`.

Both are specified here so an implementer does not invent a multi-agent loop, a second model vendor, or a score.

## 1. Shop advisor

### What it replaces

`POST /api/v1/assistant` in `server.ts` builds one JSON snapshot (revenue, unpaid customer names, low stock, recent payment amounts) and sends that string plus the raw question to `gemini-4-hydrogen`. There is no tool boundary, no grounding check, and no answer when the API key is missing. The chart forecast is a separate heuristic (`buildForecast`) that the model never sees, while the UI calls the chart series `AI Forecast`.

### Agents

| Agent | Runtime | Job | May call the model |
|---|---|---|---|
| Policy | Local function | Reject empty questions and questions over 1000 characters. Record locale `en` or `bn`. | No |
| Router | Local function | Map the question to a set of specialists. | No |
| Inventory specialist | Store query | Low-stock rows: name, sku, quantity, threshold, price in taka. | No |
| Receivables specialist | Store query | Unpaid invoices: invoice number, customer name, outstanding taka. | No |
| Forecast specialist | Pure function | Next 7 heuristic points plus the named factors. | No |
| Payments specialist | Store query | Counts and sums by `bkash`, `nagad`, and `cash` for the latest 50 completed payments. | No |
| Synthesizer | One Gemini call | Write the answer from the specialist memos only. | Yes, one call |
| Grounding | Local function | Every number in the answer must appear in the memos. | No |
| Briefing | Local template | Answer from the memos when the key is missing, the model errors, or grounding fails. | No |

The router is not a model. The question is short and the tool set has four specialists. A keyword map is testable without a network. An LLM router would add a call that the grounding layer cannot check.

### Router map

Lowercase the question. Strip nothing else.

| If the question contains any of | Specialists |
|---|---|
| `stock`, `inventory`, `sku`, `reorder`, `স্টক`, `মজুদ` | Inventory |
| `unpaid`, `due`, `invoice`, `receivable`, `বকেয়া`, `ইনভয়েস` | Receivables |
| `forecast`, `projection`, `next week`, `পূর্বাভাস` | Forecast |
| `bkash`, `nagad`, `cash`, `payment`, `collection`, `বিকাশ`, `নগদ` | Payments |
| none of the above | All four |

A question can match more than one row. The union is the set that runs. Specialists run sequentially on the store connection. They do not call each other.

### Memo shape

```ts
export type SpecialistName =
  | 'inventory'
  | 'receivables'
  | 'forecast'
  | 'payments';

export interface AdvisorMemo {
  specialist: SpecialistName;
  generatedAt: string;
  facts: Record<string, unknown>;
}

export interface AdvisorAnswer {
  answer: string;
  locale: 'en' | 'bn';
  source: 'model' | 'briefing';
  specialists: SpecialistName[];
  grounded: boolean;
}
```

`facts` must be JSON-serializable numbers and strings from the allowlist below. The synthesizer receives `JSON.stringify(memos)` and the question. It does not receive the store.

### Allowlist

Included:

- item name, sku, quantity, threshold, unit price in taka
- invoice number, customer display name, outstanding taka, invoice total taka
- forecast date, heuristic taka, and the four named factor constants
- payment method and the sum and count for that method

Excluded, including from logs of the model request:

- phone
- street address and address history
- transaction id
- raw payment row
- API key
- the operator session cookie

Customer display name stays because the receivables screen already shows it to the operator, and the operator is the only caller once session auth exists. Phone and address do not help the advice.

### Synthesizer

One call. Model id comes from `GEMINI_MODEL`, defaulting to the current literal only until the owner sets a model that the provider accepts. This spec does not claim `gemini-4-hydrogen` is a valid model. The 2026-11-27 probe never reached `generateContent`.

System instruction, both locales:

> You are the Shonchoy shop advisor. Use only numbers and names that appear in SPECIALIST MEMOS. If a memo is missing, say you do not have that figure. Do not invent stock, balances, or forecast values. The forecast memo is a heuristic, and you must call it a heuristic. Reply in English or Bengali as LANGUAGE says. Use ৳ for amounts. Keep the reply under 180 words.

Request contents:

```text
LANGUAGE: en|bn
SPECIALIST MEMOS:
<json>
QUESTION:
<question>
```

Timeout: 20 seconds. On timeout, HTTP error, empty text, or missing key, `source` is `briefing` and the handler still returns 200 with the template. A missing key is not a 503 once this ships. The current 503 that mentions `Settings > Secrets` goes away.

### Grounding

Extract every number from the model text, including integers and decimals. Ignore the year if it equals the memo's forecast year, and ignore 7 when the forecast memo is present (the window length). Every other number must match a number in the memo JSON after both sides are rounded to 2 decimal places. A mismatch sets `grounded` false and replaces the text with the briefing. The briefing is a fixed template:

- English: one sentence per specialist that ran, using the memo fields by name.
- Bengali: the same sentences from `i18n.ts` templates with the same fields interpolated. Templates live in code, not in the model.

The briefing never uses the words `AI forecast`.

### HTTP

`POST /api/v1/assistant` stays the client contract: body `{ question, locale }`, response `{ answer, source }` where `source` is `model` or `briefing`. Existing `api.askAssistant` callers that only read `answer` keep working. The analytics view may show `source` later; that is not required for the score of 8.

The route requires an operator session, same as the other data routes. Rate limit: 20 calls per session per 10 minutes, HTTP 429 after that. The limiter is in-memory and is documented as single-process.

### Logs

One line per ask: `advisor specialist=inventory,receivables source=briefing grounded=true durationMs=12`. Do not log the question or the memo body.

### Tests that do not need a network

1. Question `Which items need restocking urgently?` selects only inventory.
2. Question `Summarize unpaid customer invoices` selects only receivables.
3. A memo fixture that contains a phone number fails the allowlist assertion before any model call.
4. Model text `Reorder 40 units` when the memo quantity is `8` is replaced by the briefing.
5. Model text that repeats `8` and the sku is kept, with `source: "model"`.
6. No API key returns 200 and `source: "briefing"`.
7. Forecast memo includes `method: "heuristic"` and the factors `0.035` and `0.08`.

The model is a stub in tests. The stub is injected as `complete(prompt) => string`. Production passes a function that calls `@google/genai`.

### What this system will not do

- It will not post payments, edit stock, or create invoices. Write tools are out of the advisor until the ledger rules have tests and a session. Adding write tools before that recreates the unauthenticated mutation problem inside a prompt.
- It will not loop. One route, one model call, one grounding check.
- It will not call the model to decide the forecast. The forecast specialist is the same function the chart uses.

```mermaid
flowchart TD
  question[Operator question] --> policy[Policy]
  policy --> router[Router]
  router --> inventory[Inventory specialist]
  router --> receivables[Receivables specialist]
  router --> forecast[Forecast specialist]
  router --> payments[Payments specialist]
  inventory --> memos[Memos]
  receivables --> memos
  forecast --> memos
  payments --> memos
  memos --> key{GEMINI_API_KEY set?}
  key -->|yes| synthesizer[Synthesizer one call]
  key -->|no| briefing[Briefing template]
  synthesizer --> grounding[Grounding]
  grounding -->|numbers match| answer[Answer source model]
  grounding -->|mismatch or error| briefing
  briefing --> fallback[Answer source briefing]
```

## 2. Repository agents

These agents implement `docs/superpowers/plans/`. They are Cursor agents following `AGENTS.md`. They are not Gemini specialists and they do not run inside `server.ts`.

### Roles

| Role | Reads | May write | Must not |
|---|---|---|---|
| Planner | Audit, rubric, code | Plan files under `docs/superpowers/plans/` | Product code, scorecard scores |
| Implementer | One task in one plan | Files named in that task | Scorecard scores, unrelated refactors |
| Verifier | The task's commands | `docs/evidence/<date>-<task-id>.md` | Product code |
| Scorer | Rubric plus evidence files | `docs/SCORECARD.md` only | Product code, and any score the evidence does not meet |
| Security reviewer | Payment, session, and advisor diffs | A note in the evidence file: `security: pass` or `security: block` with the failing probe | Raising a score |

### Handoff

One task is in flight. The Implementer commits with the message in the task. The Verifier runs the command printed in the task and pastes the exit code. If the exit code differs from the task, the task is open and the Scorer does nothing. The Security reviewer runs after the auth phase and the advisor phase before those scores can reach 8.

The Scorer updates a dimension only when the rubric bar for 8 is fully met, or when a lower bar is the honest one. A green unit test for money parsing does not by itself make Security an 8. The scorecard's "evidence required" column is the checklist.

### Evidence file shape

```markdown
# Evidence: <task id>

- Commit: <sha>
- Command: `<exact command>`
- Exit code: <n>
- Result: pass or fail
- Notes: <response bodies or assertion names that failed>
```

### Completion

The program is complete when `docs/SCORECARD.md` shows 8 or above on every dimension and each of those cells links an evidence file. Team Readiness stays below 8 until the branch API reports `"protected": true`. On 2026-11-30 that API reported `"protected": true` for `main`, and the scorecard minimum is 8.

## 3. Order

Repository agents ship the ledger and session rules before the advisor can call a model with live data. The advisor plan's tests use fixtures until `POST /api/v1/payments` rejects the 2026-11-27 probes and data routes require a session. That order is the orchestration. A model wrapped around the current payment route would automate the bug the audit found.
