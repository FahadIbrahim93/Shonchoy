// Bangladeshi mobile numbers are written as 01XXXXXXXXX, +8801XXXXXXXXX or
// 8801XXXXXXXXX, with any spacing or dashes. All three forms compare equal.
export function normalizePhone(value: string | undefined): string {
  const digits = String(value || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('880') && digits.length === 13) return '0' + digits.slice(3);
  return digits;
}
