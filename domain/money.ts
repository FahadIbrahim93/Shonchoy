export class ValidationError extends Error {
  readonly status = 400;
  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

export function takaToPaisa(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new ValidationError(`${field} must be a finite number.`);
  }
  const paisa = Math.round(value * 100);
  if (!Number.isSafeInteger(paisa)) {
    throw new ValidationError(`${field} is out of range.`);
  }
  return paisa;
}

export function paisaToTaka(paisa: number): number {
  return paisa / 100;
}

export function requirePositivePaisa(value: unknown, field: string): number {
  const paisa = takaToPaisa(value, field);
  if (paisa <= 0) {
    throw new ValidationError(`${field} must be greater than zero.`);
  }
  return paisa;
}

export const PAYMENT_METHODS = ['bkash', 'nagad', 'cash'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export function parsePaymentMethod(value: unknown): PaymentMethod {
  if (typeof value !== 'string' || !(PAYMENT_METHODS as readonly string[]).includes(value)) {
    throw new ValidationError('Payment method must be bkash, nagad, or cash.');
  }
  return value as PaymentMethod;
}

export function parseVatRate(value: unknown): number {
  if (value === undefined || value === null || value === '') return 5;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100) {
    throw new ValidationError('VAT rate must be a finite number from 0 to 100.');
  }
  return value;
}

export function parseQuantity(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
    throw new ValidationError('Quantity must be a positive integer.');
  }
  return value;
}
