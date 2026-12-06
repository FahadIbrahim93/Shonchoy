export type LedgerErrorCode =
  | 'shonchoy/invalid-request'
  | 'shonchoy/not-found'
  | 'shonchoy/insufficient-stock'
  | 'shonchoy/quick-sale-stock-changed'
  | 'shonchoy/quick-sale-total-changed'
  | 'shonchoy/vat-rate-changed'
  | 'shonchoy/invalid-price'
  | 'shonchoy/payment-exceeds-due'
  | 'shonchoy/payment-conflict'
  | 'shonchoy/key-conflict'
  | 'shonchoy/invoice-settled'
  | 'shonchoy/invoice-cancelled'
  | 'shonchoy/invoice-number-exhausted'
  | 'shonchoy/item-archived'
  | 'shonchoy/sku-taken'
  | 'shonchoy/customer-missing'
  | 'shonchoy/customer-phone-conflict'
  | 'shonchoy/customer-email-conflict'
  | 'shonchoy/customer-name-ambiguous'
  | 'shonchoy/refund-method-required'
  | 'shonchoy/stock-changed'
  | 'shonchoy/stock-below-zero';

const STATUS: Partial<Record<LedgerErrorCode, number>> = {
  'shonchoy/invalid-request': 400,
  // Another shop's record is reported as missing, never as forbidden, so its
  // existence cannot be probed.
  'shonchoy/not-found': 404,
};

export class LedgerError extends Error {
  readonly code: LedgerErrorCode;
  readonly status: number;
  readonly details?: Record<string, unknown>;
  constructor(code: LedgerErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'LedgerError';
    this.code = code;
    this.status = STATUS[code] ?? 409;
    this.details = details;
  }
}
