import { describe, expect, it } from 'vitest';
import { ValidationError } from '../domain/money';
import { settle } from '../domain/payment';

describe('settle', () => {
  const total = 2_268_000;

  it('keeps the invoice open when the payment is partial', () => {
    expect(settle(total, 0, 100)).toEqual({ outstandingAfter: 2_267_900, paid: false });
  });

  it('marks the invoice paid only when the balance reaches zero', () => {
    expect(settle(total, 2_267_900, 100)).toEqual({ outstandingAfter: 0, paid: true });
  });

  it('rejects overpayment and a second payment on a settled invoice', () => {
    expect(() => settle(total, 0, total + 1)).toThrow(ValidationError);
    expect(() => settle(total, total, 100)).toThrow(ValidationError);
  });
});
