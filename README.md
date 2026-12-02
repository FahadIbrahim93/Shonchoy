# Shonchoy Invoice Manager

An invoice, inventory, customer ledger, bKash/Nagad/Cash payment tracking, and AI sales forecasting application built for growing businesses, with full English (`en`) and Bangla (`bn`) support.

## Features

- **Overview Dashboard**: Live KPI summary (collected revenue, unpaid dues, inventory valuation, low-stock alerts), 7-day sales & forecast chart, recent invoices, and quick `+10 Stock` replenishment actions.
- **Invoices & Date-Range Filtering**: Create multi-item invoices with automatic customer linking/creation, custom invoice numbering prefixes, configurable VAT rates, printable/PDF-ready invoice sheets, date-range + quick-preset (`Today`, `Last 7d`, `Last 30d`) filtering, and formula-safe CSV export.
- **Customer Ledger & Address History**: Manage customer contacts with chronological address change tracking and linked invoice/unpaid-balance summaries.
- **Inventory Management**: Track SKUs, unit pricing, low-stock alert thresholds, category dropdown filtering, stock status tabs, and quick quantity adjustments.
- **Payments Ledger**: Record and filter bKash, Nagad, and Cash transactions tied atomically to invoices (`paid: true` once settled).
- **Business Onboarding & Account Management**: Post-signup business profile setup and a dedicated **Business & Account** view for company details (business name, category, phone, email, address, VAT BIN/Trade License), invoicing defaults (invoice prefix, default VAT %, bKash/Nagad wallet numbers, footer note), owner display name updates, full store JSON backup export, and sign-out.
- **Analytics & AI Business Advisor**: Inventory valuation charts, 7-day revenue projection, voice input (Web Speech API where supported), and an authenticated server-side Gemini business advisor endpoint.
- **Bilingual Interface**: Instant switching between English and বাংলা (`i18n.ts`).

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite 6, Tailwind CSS v4, Lucide Icons, Recharts
- **Backend Proxy**: Node.js (`v22+`), Express 5, `@google/genai`, `firebase-admin/auth`
- **Database & Authentication**: Firebase Authentication (Google Sign-In) & Cloud Firestore with strict tenant-isolated security rules

## Project Structure

```text
.
├── App.tsx                               # Main application shell, navigation, auth/store lifecycle
├── server.ts                             # Express server (Vite middleware in dev, dist/ in prod, AI proxy)
├── types.ts                              # Domain TypeScript types
├── i18n.ts                               # English & Bangla translations + BDT currency formatter
├── firestore.rules                       # Tenant-isolated Firestore security rules
├── firebase-blueprint.json               # Canonical Firestore entity schemas
├── firebase-applet-config.json           # Firebase web app configuration
├── security_spec.md                      # Firestore & API security invariants
├── services/
│   ├── firebase.ts                       # Firebase client initialization & structured error wrapper
│   ├── firestoreStore.ts                 # Firestore seeding, realtime listeners, & atomic batch mutations
│   ├── api.ts                            # Authenticated client wrapper for /api/v1/assistant
│   └── forecast.ts                       # 7-day sales & projection builder
└── components/
    ├── AuthGate.tsx                      # Google Sign-In screen
    ├── BusinessOnboardingModal.tsx       # Post-signup business setup modal
    ├── AccountView.tsx                   # Company profile, invoicing defaults, JSON backup, & sign-out
    ├── OverviewView.tsx                  # KPI cards, forecast chart, recent activity
    ├── InvoicesView.tsx                  # Invoice table, date/status filters, CSV export
    ├── CustomersView.tsx                 # Customer directory & address history modal
    ├── InventoryView.tsx                 # Inventory table, category dropdown, quick stock controls
    ├── PaymentsView.tsx                  # bKash / Nagad / Cash transaction ledger
    ├── AnalyticsView.tsx                 # Valuation charts & Gemini AI business advisor UI
    ├── Modals.tsx                        # Invoice creation, printable detail, item, payment, customer modals
    └── ErrorBoundary.tsx                 # Top-level React error boundary
```

## Getting Started

### Prerequisites

- Node.js `22+` (or `tsx` for dev)
- A Firebase project with Authentication (Google provider enabled) and Cloud Firestore configured in `firebase-applet-config.json`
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
- **Schema & Invariants**: See `firebase-blueprint.json` and `security_spec.md` for full entity definitions and adversarial test cases.

## Pushing Local Changes to GitHub (Keep AI Studio Version on Conflict)

If your remote repository has diverged and you want to preserve this AI Studio workspace as the authoritative branch:

```bash
git remote add origin <your-github-repo-url>
git branch -M main
git push -u origin main --force-with-lease
```
