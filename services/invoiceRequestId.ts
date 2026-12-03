/**
 * Invoice creation is idempotent per request id: the store returns the invoice
 * already created for a repeated id instead of allocating a new number. Retries
 * of one submission must reuse the id, but two separate sales must never share
 * it, so the form rotates the id as soon as an invoice exists. Opening the form
 * again (a fresh mount) starts a new session with a new id.
 */
export interface InvoiceFormSession {
  requestId: string;
}

export const newInvoiceRequestId = (): string => crypto.randomUUID();

export const openInvoiceForm = (): InvoiceFormSession => ({
  requestId: newInvoiceRequestId(),
});

/**
 * Consume the session's id after a created invoice. The next submission from
 * the same form is a new sale, not a retry of the one just created.
 */
export const invoiceFormAfterCreate = (): InvoiceFormSession => openInvoiceForm();
