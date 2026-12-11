export type LedgerErrorCode =
  | 'shonchoy/invalid-request'
  | 'shonchoy/unauthorized'
  | 'shonchoy/forbidden'
  | 'shonchoy/not-found'
  | 'shonchoy/key-conflict'
  | 'shonchoy/payment-conflict'
  | 'shonchoy/insufficient-stock'
  | 'shonchoy/invoice-cancelled'
  | 'shonchoy/invoice-settled'
  | 'shonchoy/payment-exceeds-due'
  | 'shonchoy/item-archived'
  | 'shonchoy/sku-conflict'
  | 'shonchoy/rate-limited'
  | 'shonchoy/rate-limit-unavailable'
  | 'shonchoy/customer-missing'
  | 'shonchoy/customer-phone-conflict'
  | 'shonchoy/customer-email-conflict'
  | 'shonchoy/customer-name-ambiguous'
  | 'shonchoy/quick-sale-total-changed'
  | 'shonchoy/quick-sale-stock-changed'
  | 'shonchoy/invalid-invoice-state'
  | 'shonchoy/invalid-inventory-state'
  | 'shonchoy/sale-total-limit'
  | 'shonchoy/stock-conflict'
  | 'shonchoy/refund-method-required'
  | 'shonchoy/already-archived';

export type LedgerErrorDetails = Record<string, unknown> | undefined;

export class LedgerError extends Error {
  readonly code: LedgerErrorCode;
  readonly status: number;
  readonly details: LedgerErrorDetails;

  constructor(
    code: LedgerErrorCode,
    message: string,
    status = 409,
    details?: LedgerErrorDetails
  ) {
    super(message);
    this.name = 'LedgerError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export function isLedgerError(error: unknown): error is LedgerError {
  return error instanceof LedgerError;
}

export function assertNever(value: never, message = 'Unhandled union member'): never {
  throw new Error(`${message}: ${String(value)}`);
}
