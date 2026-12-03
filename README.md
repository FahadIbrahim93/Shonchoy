# Shonchoy Invoice Manager

An invoice, inventory, customer ledger, bKash/Nagad/Cash payment tracking, Google Workspace ecosystem, and AI sales forecasting application built for growing businesses, with full English (`en`) and Bangla (`bn`) support.

## Features

- **Overview Dashboard**: Live KPI summary (collected revenue, unpaid dues, inventory valuation, low-stock alerts), 7-day sales & forecast chart, recent invoices, and quick `+10 Stock` replenishment actions.
- **Invoices, PDF Export & Date-Range Filtering**: Create multi-item invoices with automatic customer linking/creation, optional customer email auto-fill, immediate post-save preview + Workspace actions, custom invoice numbering prefixes, configurable tax/VAT labels & rates, downloadable PDF (`%PDF-1.4`) generation (`invoicePdf.ts`) plus Unicode/Bangla Rich PDF export via Google Docs, printable invoice sheets, date-range + quick-preset (`Today`, `Last 7d`, `Last 30d`) filtering, and formula-safe CSV export.
- **Customer Ledger & Address History**: Manage customer contacts (phone, optional validated email, chronological address history) and linked invoice/unpaid-balance summaries, plus bulk import from Google Sheets or Drive backups.
- **Inventory Management**: Track SKUs, unit pricing, low-stock alert thresholds, category dropdown filtering, stock status tabs, bulk import from Google Sheets or Drive backups, quick `+10 Stock` restocks, and 1-click `+ Task` Google Tasks creation for low-stock alerts.
- **Payments Ledger**: Record and filter bKash, Nagad, and Cash transactions tied atomically to invoices (`paid: true` once settled), with optional immediate paid-receipt modal launch for emailing confirmations.
- **Google Workspace Ecosystem Integration**:
  - **OAuth2 Scopes & Action-Triggered Sessions (`services/googleWorkspaceAuth.ts`, `services/firebase.ts`)**: Least-privilege Workspace OAuth2 scope catalog (`drive.file`, `spreadsheets`, `documents`, `gmail.send`, `calendar.events`, `tasks`) with strict in-memory session token management (never persisted to `localStorage`/`sessionStorage`), action-triggered reconnect via `ensureWorkspaceSessionToken()`, and explicit user confirmation modals (`WorkspaceConfirmModal.tsx`) before every write, send, restore, or delete operation.
  - **Gmail PDF Invoice Dispatch & Overdue Queue (`services/gmailInvoiceService.ts` + `services/invoicePdf.ts`)**: Sends invoices and bulk unpaid reminders directly as `application/pdf` RFC 2822 `multipart/mixed` attachments via Gmail with validated `Reply-To` headers, bilingual (`en`/`bn`) templates, automatic customer email population, and automatic Unicode-safe Rich PDF rendering via Google Docs when Bangla/non-ASCII characters are present.
  - **Formatted 5-Tab Google Sheets & Google Drive Upsert/Restore (`services/workspaceInvoiceSync.ts`, `services/workspaceApi.ts`)**: Syncs `Summary` (live KPIs & category totals), `Invoices`, `Inventory`, `Customers` (including email), and `Payments` tabs with styled frozen headers and auto-resized columns; supports importing both `Inventory` and `Customers` tabs; upserts same-day JSON backups & archived invoice PDFs into `"Shonchoy Business Records"` on Drive; and provides a Snapshot Inspector to restore non-duplicate customers or inventory SKUs safely.
  - **Google Docs, Calendar & Tasks (`services/workspaceApi.ts`)**: Export formatted Google Doc invoices & business performance reports, convert Unicode/Bangla invoices cleanly to PDF, schedule payment due reminders on Google Calendar, and queue collection/restock checklists in Google Tasks with lazy per-tab Workspace loading.
- **Business Onboarding, Customization & Account Management**: Post-signup business profile setup and a dedicated **Business & Account** view for company details, brand accent color (`emerald`, `blue`, `indigo`, `slate`, `amber`), invoice template style (`classic`, `compact`, `detailed`), payment terms, invoicing defaults, linked Workspace IDs, JSON export, and sign-out.
- **Analytics & AI Business Advisor**: Inventory valuation charts, 7-day revenue projection, voice input (Web Speech API where supported), and an authenticated server-side Gemini business advisor endpoint.
- **Bilingual Interface**: Instant switching between English and বাংলা (`i18n.ts`).

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite 6, Tailwind CSS v4, Lucide Icons, Recharts
- **Backend Proxy**: Node.js (`v22+`), Express 5, `@google/genai`, `firebase-admin/auth`
- **Database & Authentication**: Firebase Authentication (Google Sign-In + Workspace OAuth scopes) & Cloud Firestore with strict tenant-isolated security rules
- **Google Workspace APIs (Client-Side Bearer Calls)**: Gmail API (`v1`), Google Drive API (`v3`), Google Sheets API (`v4`), Google Docs API (`v1`), Google Calendar API (`v3`), Google Tasks API (`v1`)

## Project Structure

```text
.
├── App.tsx                               # Main application shell, navigation, auth/store lifecycle
├── server.ts                             # Express server (Vite middleware in dev, dist/ in prod, AI proxy)
├── types.ts                              # Domain TypeScript types (UserProfile, Invoice, InventoryItem, etc.)
├── i18n.ts                               # English & Bangla translations + BDT currency formatter
├── firestore.rules                       # Tenant-isolated Firestore security rules (25-field UserProfile + ledger)
├── firebase-blueprint.json               # Canonical Firestore entity schemas
├── firebase-applet-config.json           # Firebase web app & provisioned Firestore database configuration
├── security_spec.md                      # Firestore, Gmail MIME, Workspace & API security invariants
├── services/
│   ├── googleWorkspaceAuth.ts            # Canonical Google Workspace OAuth2 scope catalog & workflow helpers
│   ├── firebase.ts                       # Firebase Auth/Firestore init, in-memory Workspace token cache & error wrapper
│   ├── firestoreStore.ts                 # Empty-shop initialization, realtime listeners, transactional sales and payments & deduped imports
│   ├── invoicePdf.ts                     # Pure-TypeScript multi-page PDF 1.4 generator, Unicode detector & downloader
│   ├── gmailInvoiceService.ts            # Gmail API multipart/mixed MIME builder (bilingual drafts, Reply-To, bulk reminders)
│   ├── workspaceInvoiceSync.ts           # Unified 5-tab Google Sheets sync, Drive JSON upsert & snapshot parser
│   ├── workspaceApi.ts                   # Client-side Drive (binary/upsert/export), Sheets (5-tab/formatting), Docs, Calendar & Tasks wrappers
│   ├── api.ts                            # Authenticated client wrapper for /api/v1/assistant
│   ├── forecast.ts                       # 7-day sales & projection builder
│   └── theme.ts                          # Brand accent theme tokens
└── components/
    ├── AuthGate.tsx                      # Official-style Google Sign-In screen
    ├── BusinessOnboardingModal.tsx       # Post-signup business profile onboarding modal
    ├── AccountView.tsx                   # Company profile, brand customization, defaults, JSON export, & sign-out
    ├── OverviewView.tsx                  # KPI cards, forecast chart, recent activity
    ├── InvoicesView.tsx                  # Invoice table, date/status filters, CSV export
    ├── CustomersView.tsx                 # Customer directory & chronological address history modal
    ├── InventoryView.tsx                 # Inventory table, category dropdown, quick stock controls
    ├── PaymentsView.tsx                  # bKash / Nagad / Cash transaction ledger
    ├── AnalyticsView.tsx                 # Valuation charts & Gemini AI business advisor UI
    ├── WorkspaceView.tsx                 # Google Workspace Hub (Sheets/Drive sync, Docs, Gmail PDF, Calendar, Tasks)
    ├── WorkspaceConfirmModal.tsx         # Explicit confirmation modal before Workspace mutations
    ├── GoogleSignInButton.tsx            # Official-style Google Sign-In button component
    ├── Modals.tsx                        # Invoice creation, printable/PDF detail + Gmail drawer, item, payment, customer modals
    └── ErrorBoundary.tsx                 # Top-level React error boundary
```

## Getting Started

### Prerequisites

- Node.js `22+` (or `tsx` for dev)
- A Firebase project with Authentication (Google provider enabled), Cloud Firestore configured in `firebase-applet-config.json`, and Google Workspace OAuth consent enabled for Gmail, Drive, Sheets, Docs, Calendar, and Tasks scopes
- A Gemini API key (`GEMINI_API_KEY`) for the AI business advisor

### Environment Variables

Copy `.env.example` to `.env.local` and set your secrets (never commit `.env.local`):

```bash
cp .env.example .env.local
```

| Variable | Required | Description |
| :--- | :---: | :--- |
| `GEMINI_API_KEY` | Yes (for AI advisor) | Server-side API key used by `POST /api/v1/assistant` in `server.ts`. |
| `PORT` | No | HTTP server port (defaults to `3000`). |

### Installation & Commands

```bash
npm install

# Start development server (Express + Vite middleware on port 3000)
npm run dev

# Type-check TypeScript
npm run lint

# Validate Firestore security rules
npm run lint:rules

# Build production frontend bundle into dist/
npm run build

# Run production server (serves dist/ + /api/v1/assistant)
NODE_ENV=production npm start
```

## Security & Data Model

- **Multi-Tenant Isolation**: All Firestore collections (`/users/{userId}`, `/items`, `/customers`, `/invoices`, `/payments`) enforce verified email ownership (`ownerId == request.auth.uid`) and strict schema/size checks in `firestore.rules`.
- **Authenticated AI Proxy**: Client requests to `POST /api/v1/assistant` send a Firebase ID token (`Authorization: Bearer <token>`), verified on the server with `firebase-admin/auth` before calling `@google/genai`.
- **Workspace Token & Header Hygiene**: Workspace OAuth access tokens stay strictly in JavaScript memory (`services/firebase.ts`), spreadsheets neutralize formula-injection prefixes (`=`, `+`, `-`, `@`, `\t`, `\r`), Gmail headers strip `\r`/`\n`, and attachment filenames are sanitized before MIME assembly.
- **Schema & Invariants**: See `firebase-blueprint.json` and `security_spec.md` for full entity definitions and adversarial test cases.

## Pushing This AI Studio Version to GitHub (Override Conflicts with AI Studio)

If pushing from a fresh export or overwriting an older remote branch so that this AI Studio project remains authoritative:

```bash
git init
git add .
git commit -m "Sync authoritative AI Studio Shonchoy build with Workspace PDF & backup services"
git branch -M main
git remote add origin <your-github-repo-url>
git push -u origin main --force-with-lease
```

### Connecting Google Workspace

Sign in to Shonchoy with Google, open **Google Workspace**, and use the connect button with the same account. Basic sign-in requests identity access. Connecting Workspace requests the six scopes listed in `services/googleWorkspaceAuth.ts`. After a reload, reconnect when using a Workspace action. The Google access token stays in memory.

For the project identified by `projectId` in `firebase-applet-config.json`, the project administrator can verify the following settings:

1. In Firebase Authentication, enable the Google sign-in provider and check that the app hostname is in Authorized domains. Match the web OAuth client to this Firebase project. For the checked-in Firebase auth domain, the OAuth redirect URI is `https://gen-lang-client-0316658005.firebaseapp.com/__/auth/handler`.
2. In Google Cloud, enable the Drive, Sheets, Docs, Gmail, Calendar and Tasks APIs used by the Workspace hub. In Google Auth Platform, configure Branding, Audience and Data Access for the matching OAuth client. For an external app in Testing, add the intended test account to Test users.
3. In the app, connect with the test account and open Sheets/Drive to list app files. An empty list on a new account is expected. Verify Calendar and Tasks through the communications tab. Sending an email or creating a file requires a separate user action.

[Firebase Google sign-in setup](https://firebase.google.com/docs/auth/web/google-signin) · [Workspace OAuth consent setup](https://developers.google.com/workspace/guides/configure-oauth-consent)

### Local release checks and ledger recovery

Use Node 24 and npm. Run `npm ci` and `npm run verify` for type checks, rules lint, regression tests, production build and startup smoke tests. The Engineering checks workflow also runs `npm run test:emulator` with Firestore rules loaded into a disposable loopback emulator.

New merchant accounts start with empty books. In Google Workspace, inspect the original shop's JSON backup and choose **Restore full ledger** to recover stock, customers, invoices and receipts together. The server verifies the Firebase user and backup owner and requires an empty destination. It preserves record IDs and historical invoice/payment dates. A repeated successful request returns the previous result. The restore endpoint accepts JSON up to 4 MB and requires the server's Firebase Admin identity to have access to the configured named Firestore database.
