import type { Customer } from '../types';

// Customers are identified by an explicit choice, a phone number or an email
// address. A name alone never links a sale to an existing customer: two shop
// customers can share a common name, and silently merging them moves one
// person's dues onto another person's account.

export type CustomerMatchCode =
  | 'shonchoy/customer-missing'
  | 'shonchoy/customer-phone-conflict'
  | 'shonchoy/customer-email-conflict'
  | 'shonchoy/customer-name-ambiguous';

export class CustomerMatchError extends Error {
  readonly code: CustomerMatchCode;
  readonly customerId?: string;
  constructor(code: CustomerMatchCode, message: string, customerId?: string) {
    super(message);
    this.name = 'CustomerMatchError';
    this.code = code;
    this.customerId = customerId;
  }
}

export { normalizePhone } from '../domain/phone.ts';
import { normalizePhone } from '../domain/phone.ts';

/** The shared customer that Quick Sale records walk-in cash sales against. */
export const WALK_IN_CUSTOMER_NAME = 'Walk-in cash sale (Quick Sale)';

const sameName = (a: string, b: string) =>
  a.trim().toLowerCase() === b.trim().toLowerCase();

export function resolveInvoiceCustomer(
  customers: Customer[],
  input: { customerId?: string; name: string; phone: string; email: string }
): Customer | undefined {
  if (input.customerId) {
    const chosen = customers.find((c) => c.id === input.customerId);
    if (!chosen) {
      throw new CustomerMatchError(
        'shonchoy/customer-missing',
        'The selected customer no longer exists. Choose the customer again.'
      );
    }
    return chosen;
  }

  const phone = normalizePhone(input.phone);
  if (phone) {
    const byPhone = customers.find((c) => normalizePhone(c.phone) === phone);
    if (byPhone) {
      if (!sameName(byPhone.name, input.name)) {
        throw new CustomerMatchError(
          'shonchoy/customer-phone-conflict',
          `This phone number belongs to ${byPhone.name}. Choose them from the customer list, or check the number.`,
          byPhone.id
        );
      }
      return byPhone;
    }
  }

  const email = input.email.trim().toLowerCase();
  if (email) {
    const byEmail = customers.find((c) => (c.email || '').trim().toLowerCase() === email);
    if (byEmail) {
      if (!sameName(byEmail.name, input.name)) {
        throw new CustomerMatchError(
          'shonchoy/customer-email-conflict',
          `This email belongs to ${byEmail.name}. Choose them from the customer list, or check the address.`,
          byEmail.id
        );
      }
      return byEmail;
    }
  }

  // Walk-in sales all belong to the one shared walk-in record, so queued
  // offline sales made before it existed still land on it.
  if (sameName(input.name, WALK_IN_CUSTOMER_NAME) && !phone && !email) {
    return customers.find((c) => sameName(c.name, WALK_IN_CUSTOMER_NAME) && !c.phone && !c.email);
  }

  // Neither phone nor email matched. A same-name customer with a different
  // phone on file is a different person. Otherwise a same-name customer may be
  // the same person or not, so ask instead of guessing.
  const byName = customers.find(
    (c) => sameName(c.name, input.name) && !(phone && normalizePhone(c.phone))
  );
  if (byName) {
    throw new CustomerMatchError(
      'shonchoy/customer-name-ambiguous',
      `A customer named ${byName.name} already exists. Choose them from the customer list, or add a phone number to record a different customer.`,
      byName.id
    );
  }
  return undefined;
}
