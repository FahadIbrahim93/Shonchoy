import { describe, expect, it } from 'vitest';
import {
  parsePaymentMethod,
  parseQuantity,
  parseVatRate,
  requirePositivePaisa,
  ValidationError,
} from '../domain/money';

describe('money parsers', () => {
  it('converts taka to paisa', () => {
    expect(requirePositivePaisa(22680, 'amount')).toBe(2_268_000);
    expect(requirePositivePaisa(1, 'amount')).toBe(100);
  });

  it('rejects non-finite amounts', () => {
    expect(() => requirePositivePaisa(Number.POSITIVE_INFINITY, 'amount')).toThrow(ValidationError);
    expect(() => requirePositivePaisa(Number.NaN, 'amount')).toThrow(ValidationError);
    expect(() => requirePositivePaisa('1', 'amount')).toThrow(ValidationError);
  });

  it('rejects unknown methods and non-integer quantities', () => {
    expect(() => parsePaymentMethod('bitcoin')).toThrow(ValidationError);
    expect(parsePaymentMethod('bkash')).toBe('bkash');
    expect(() => parseQuantity('nope')).toThrow(ValidationError);
    expect(() => parseQuantity(1.5)).toThrow(ValidationError);
    expect(parseQuantity(2)).toBe(2);
  });

  it('defaults omitted VAT to 5 and bounds it', () => {
    expect(parseVatRate(undefined)).toBe(5);
    expect(() => parseVatRate(101)).toThrow(ValidationError);
    expect(() => parseVatRate(Number.NaN)).toThrow(ValidationError);
  });
});
