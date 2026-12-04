// Calendar day (YYYY-MM-DD) used by the Invoices date filter and CSV export.
export function toLocalDateString(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// Value of the CSV "Date" column for an invoice: the same local day the date
// filter uses, not the UTC date (which is the day before from 00:00 to 05:59 in Dhaka).
export function invoiceCsvDate(createdAt: string): string {
  return toLocalDateString(new Date(createdAt));
}
