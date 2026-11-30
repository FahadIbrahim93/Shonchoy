import { ValidationError } from './money.ts';

export function outstandingPaisa(totalPaisa: number, completedPaisa: number): number {
  return totalPaisa - completedPaisa;
}

export function settle(
  totalPaisa: number,
  completedPaisa: number,
  amountPaisa: number
): {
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
