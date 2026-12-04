// Calendar day (YYYY-MM-DD) used by the Invoices date filter and CSV export.
export function toLocalDateString(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// Value of the CSV "Date" column for an invoice.
export function invoiceCsvDate(createdAt: string): string {
  return new Date(createdAt).toISOString().slice(0, 10);
}
