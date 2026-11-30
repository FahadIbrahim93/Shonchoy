import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'crypto';

const COOKIE = 'shonchoy_session';
const TWELVE_HOURS_MS = 12 * 60 * 60 * 1000;

export function sessionCookieName(): string {
  return COOKIE;
}

export function passwordMatches(password: string): boolean {
  const expected = process.env.OPERATOR_PASSWORD ?? '';
  const secret = process.env.SESSION_SECRET || 'shonchoy-session';
  const salt = scryptSync(secret, 'shonchoy-operator-salt', 16);
  const actual = scryptSync(String(password), salt, 32);
  const wanted = scryptSync(expected, salt, 32);
  return timingSafeEqual(actual, wanted) && expected.length > 0;
}

export function issueSession(): { token: string; id: string; maxAgeMs: number } {
  const secret = process.env.SESSION_SECRET;
  if (!secret) throw new Error('SESSION_SECRET is required.');
  const exp = Date.now() + TWELVE_HOURS_MS;
  const id = randomBytes(16).toString('hex');
  const body = `${exp}.${id}`;
  const sig = createHmac('sha256', secret).update(body).digest('base64url');
  return { token: `${body}.${sig}`, id, maxAgeMs: TWELVE_HOURS_MS };
}

export function readSession(token: string | undefined | null): { id: string } | null {
  if (!token || !process.env.SESSION_SECRET) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [exp, id, sig] = parts;
  if (!exp || !id || !sig) return null;
  const expected = createHmac('sha256', process.env.SESSION_SECRET)
    .update(`${exp}.${id}`)
    .digest('base64url');
  const actualBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expected);
  if (actualBuf.length !== expectedBuf.length || !timingSafeEqual(actualBuf, expectedBuf)) return null;
  if (!Number.isFinite(Number(exp)) || Number(exp) <= Date.now()) return null;
  return { id };
}

export function readCookie(header: string | undefined, name = COOKIE): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const trimmed = part.trim();
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    if (trimmed.slice(0, eq) !== name) continue;
    return decodeURIComponent(trimmed.slice(eq + 1));
  }
  return null;
}
