export function allocateInvoiceNumber(
  lastSeq: number,
  createdAt: Date
): {
  seq: number;
  invoiceNumber: string;
} {
  const seq = lastSeq + 1;
  const year = createdAt.getUTCFullYear();
  return { seq, invoiceNumber: `INV-${year}-${seq}` };
}

export function inferInvoiceSeq(invoiceNumbers: string[]): number {
  let max = 1000;
  for (const invoiceNumber of invoiceNumbers) {
    const match = /^INV-\d+-(\d+)$/.exec(invoiceNumber);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return max;
}
