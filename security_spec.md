# Shonchoy Security Specification

## 1. Core Data & API Invariants

1. **Strict Tenant Isolation**: Every user profile (`/users/{uid}`), inventory item (`/items/{itemId}`), customer (`/customers/{customerId}`), invoice (`/invoices/{invoiceId}`), and payment (`/payments/{paymentId}`) belongs strictly to a single verified store owner (`ownerId == request.auth.uid` with `request.auth.token.email_verified == true` for writes).
2. **PII & Profile Protection**: Customer phone numbers, email addresses, physical addresses, and address histories are never readable or listable by any user other than their `ownerId`. `/users` cannot be listed (`allow list: if false`) and profile updates are restricted to explicit mutable business/account fields (`affectedKeys().hasOnly(...)` excluding immutable `uid`, `role`, `createdAt`).
3. **Immutable Ownership & Timestamps**: `ownerId` and `createdAt` are immutable after document creation. All `createdAt` and `updatedAt` timestamps on write must equal `request.time`.
4. **Relational & Atomic Integrity**:
   - An invoice cannot be created without a valid `customerId` whose document exists (or is created in the same atomic batch) and is owned by `request.auth.uid`.
   - A payment cannot be created without an existing/batch-created invoice owned by `request.auth.uid` whose post-write state has `paid == true`.
5. **Terminal State Locking**:
   - Once an invoice reaches `paid == true`, it cannot be modified or reverted to unpaid.
   - Once a payment is created, updates are forbidden (`allow update: if false`).
6. **Anti-Shadow-Field & Size Bounds**: Every collection enforces `keys().hasAll(...) && keys().hasOnly(...)` on creation (with backward-compatible optional `email` up to 254 chars on `/customers`), `affectedKeys().hasOnly(...)` on every update action, strict string length limits (including all 25 `UserProfile` customization & Workspace-link fields), bounded arrays (`items.size() <= 50`, `addressHistory.size() <= 50`), and path ID regex validation (`^[a-zA-Z0-9_-]+$`, max 128 chars).
7. **Server-Side AI Proxy Auth & Secrets**: `GEMINI_API_KEY` stays strictly server-side in `server.ts`. `POST /api/v1/assistant` enforces `Bearer <Firebase ID Token>` verification via `firebase-admin/auth`, sets `X-Content-Type-Options: nosniff` and `Referrer-Policy`, and caps request payloads at `100kb`.
8. **Formula-Safe Exports & Workspace Boundaries**: `InvoicesView` and 5-tab Google Sheets ledger sync neutralize leading `=`, `+`, `-`, `@`, `\t`, and `\r` characters to mitigate spreadsheet formula injection; `gmailInvoiceService.ts` strips `\r`/`\n` from `To`, `Reply-To`, and `Subject` headers and sanitizes PDF attachment filenames; `workspaceApi.ts` cleans up temporary Google Docs created solely for Unicode PDF export; `googleWorkspaceAuth.ts` defines the canonical 6-scope Workspace allowlist while `firebase.ts` holds OAuth access tokens strictly in JS memory and clears them on sign-out, with explicit `WorkspaceConfirmModal` confirmation before every Workspace write, restore, email send, or delete.

## 2. Adversarial Rules Verification Matrix

1. **Unauthenticated Write**: Creating `/items/itm-x` with `request.auth == null` -> `PERMISSION_DENIED`.
2. **Unverified Email Write**: Creating `/customers/cust-x` with `email_verified: false` -> `PERMISSION_DENIED`.
3. **Identity Spoofing on Create**: Creating `/invoices/inv-x` with `ownerId: "victim-uid"` while signed in as `"attacker-uid"` -> `PERMISSION_DENIED`.
4. **Cross-Tenant List Scraping**: Querying `/customers` without `where('ownerId', '==', auth.uid)` -> `PERMISSION_DENIED`.
5. **Cross-Tenant PII Get**: Reading `/customers/victim-cust-1` owned by another UID -> `PERMISSION_DENIED`.
6. **Shadow Field / Privilege Escalation**: Creating or updating `/users/{uid}` with `isAdmin: true` or mutating `role: "admin"` -> `PERMISSION_DENIED`.
7. **Timestamp Forgery**: Creating `/invoices/inv-x` with backdated client `createdAt` instead of `request.time` -> `PERMISSION_DENIED`.
8. **ID Poisoning**: Writing to `/items/` with a 500-character or `$invalid!` document ID -> `PERMISSION_DENIED`.
9. **Oversized Array / Payload Poisoning**: Creating `/invoices/inv-x` with 51+ line items or empty `items: []` -> `PERMISSION_DENIED`.
10. **Orphaned / Cross-Owner Payment**: Creating `/payments/pay-x` referencing an invoice owned by another user or where invoice remains `paid: false` -> `PERMISSION_DENIED`.
11. **Terminal State Tampering**: Updating a paid invoice (`existing.paid == true`) back to `paid: false` -> `PERMISSION_DENIED`.
12. **Immutable Field Mutation**: Updating `/items/{id}` to reassign `ownerId` or modify `createdAt` -> `PERMISSION_DENIED`.
