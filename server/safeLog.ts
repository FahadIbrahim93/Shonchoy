import { createHash } from 'node:crypto';

/**
 * Stable, one-way owner id for logs. The same uid always maps to the same
 * 16-hex-character value, so requests can still be correlated, but the raw
 * owner uid never reaches the log output.
 */
export function hashOwnerId(uid: string | null | undefined): string | null {
  if (!uid) return null;
  return createHash('sha256').update(`shonchoy-log:${uid}`).digest('hex').slice(0, 16);
}

const SAFE_LABEL = /^[A-Za-z0-9][A-Za-z0-9/_.:-]{0,79}$/;

/**
 * A log-safe label for an unknown error: its code when that is a short
 * identifier, otherwise its name, otherwise the primitive type. Never the
 * error object, its message, or its stack, which can carry request data.
 */
export function safeErrorLabel(error: unknown): string {
  if (error && typeof error === 'object') {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string' && SAFE_LABEL.test(code)) return code;
    if (typeof code === 'number' && Number.isFinite(code)) return String(code);
    const name = (error as { name?: unknown }).name;
    if (typeof name === 'string' && SAFE_LABEL.test(name)) return name;
    return 'unknown';
  }
  return typeof error;
}
