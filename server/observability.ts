import { randomUUID } from 'node:crypto';
import type { ErrorRequestHandler, NextFunction, Request, RequestHandler, Response } from 'express';

/**
 * Error tracking and request logging for the Shonchoy API.
 *
 * Every report is written to stdout as one JSON line (`type: shonchoy.error`),
 * which Vercel and Google Cloud Logging both collect. When SENTRY_DSN is set,
 * the same report is also sent to Sentry through its HTTP envelope endpoint,
 * so no SDK is bundled and nothing leaves the server unless an operator opts in.
 *
 * Reports never carry customer names, phone numbers, amounts, tokens or request
 * bodies. Only the error's type, message, stack, route, status and ids go out.
 */

export type ErrorSource = 'server' | 'client';

export type ErrorReport = {
  source: ErrorSource;
  name: string;
  message: string;
  stack?: string;
  route?: string;
  status?: number;
  requestId?: string;
  uid?: string;
  release?: string;
  tags?: Record<string, string>;
};

export type SentryTarget = {
  envelopeUrl: string;
  publicKey: string;
  dsn: string;
};

export type ObservabilityConfig = {
  release: string;
  environment: string;
  sentry: SentryTarget | null;
  /** Fraction of client reports forwarded to Sentry (0 to 1). Server errors are always sent. */
  clientSampleRate: number;
};

type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<{ ok: boolean; status: number }>;

const MAX_MESSAGE = 500;
const MAX_STACK = 4000;

/** Parse a Sentry DSN of the form https://<publicKey>@<host>/<projectId>. Returns null when unset or malformed. */
export function parseSentryDsn(dsn: string | undefined): SentryTarget | null {
  const raw = (dsn ?? '').trim();
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  const publicKey = decodeURIComponent(url.username);
  const segments = url.pathname.split('/').filter(Boolean);
  const projectId = segments.pop();
  if (!publicKey || !projectId || !/^\d+$/.test(projectId)) return null;
  const prefix = segments.length ? `/${segments.join('/')}` : '';
  return {
    envelopeUrl: `${url.protocol}//${url.host}${prefix}/api/${projectId}/envelope/`,
    publicKey,
    dsn: raw,
  };
}

export function resolveObservabilityConfig(env: NodeJS.ProcessEnv): ObservabilityConfig {
  const rate = Number(env.SHONCHOY_CLIENT_ERROR_SAMPLE_RATE ?? '1');
  return {
    release:
      env.SHONCHOY_RELEASE ||
      env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12) ||
      'dev',
    environment:
      env.SHONCHOY_ENVIRONMENT ||
      env.VERCEL_ENV ||
      (env.NODE_ENV === 'production' ? 'production' : 'development'),
    sentry: parseSentryDsn(env.SENTRY_DSN),
    clientSampleRate: Number.isFinite(rate) ? Math.min(1, Math.max(0, rate)) : 1,
  };
}

// Patterns that could carry personal or secret data inside an error message.
const SCRUBBERS: Array<[RegExp, string]> = [
  [/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [redacted]'],
  [/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/g, '[jwt]'],
  [/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]'],
  // Bangladeshi and international phone numbers: 8 or more digits, optional + and separators.
  [/\+?\d[\d\s-]{7,}\d/g, '[number]'],
  [/([?&](?:token|key|code|auth|apikey|api_key|access_token|id_token)=)[^&\s]+/gi, '$1[redacted]'],
];

export function scrubText(value: unknown, max: number): string {
  let text = String(value ?? '');
  for (const [pattern, replacement] of SCRUBBERS) text = text.replace(pattern, replacement);
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/** Drop query strings and fragments so a URL in a report never carries ids or tokens. */
export function scrubUrl(value: unknown): string {
  const text = String(value ?? '').slice(0, 300);
  return text.split(/[?#]/)[0];
}

export function toErrorReport(
  error: unknown,
  context: Omit<ErrorReport, 'name' | 'message' | 'stack'> & { name?: string }
): ErrorReport {
  const err =
    error instanceof Error
      ? error
      : new Error(typeof error === 'string' ? error : 'Non-error value thrown');
  return {
    ...context,
    name: scrubText(context.name ?? err.name ?? 'Error', 80),
    message: scrubText(err.message, MAX_MESSAGE),
    stack: err.stack ? scrubText(err.stack, MAX_STACK) : undefined,
    route: context.route ? scrubUrl(context.route) : undefined,
  };
}

function parseStack(stack: string | undefined) {
  if (!stack) return undefined;
  const frames = stack
    .split('\n')
    .slice(1, 40)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const match = /^at\s+(?:(.*?)\s+\()?(.*?):(\d+):(\d+)\)?$/.exec(line) || /^(.*?)@(.*?):(\d+):(\d+)$/.exec(line);
      if (!match) return { function: line.slice(0, 200) };
      return {
        function: match[1] || '?',
        filename: scrubUrl(match[2]),
        lineno: Number(match[3]),
        colno: Number(match[4]),
      };
    })
    .reverse(); // Sentry wants the oldest frame first.
  return frames.length ? { frames } : undefined;
}

/** Build a Sentry envelope (one event item) for a report. Exported for tests. */
export function buildSentryEnvelope(
  report: ErrorReport,
  config: ObservabilityConfig,
  eventId: string,
  now: Date
): string {
  const sentAt = now.toISOString();
  const event = {
    event_id: eventId,
    timestamp: now.getTime() / 1000,
    platform: report.source === 'client' ? 'javascript' : 'node',
    level: 'error',
    logger: `shonchoy.${report.source}`,
    release: report.release || config.release,
    environment: config.environment,
    transaction: report.route,
    // Sentry groups by user id; we send only the opaque Firebase uid, never email or name.
    user: report.uid ? { id: report.uid } : undefined,
    tags: {
      source: report.source,
      ...(report.status ? { status: String(report.status) } : {}),
      ...(report.requestId ? { request_id: report.requestId } : {}),
      ...(report.tags ?? {}),
    },
    exception: {
      values: [
        {
          type: report.name,
          value: report.message,
          stacktrace: parseStack(report.stack),
        },
      ],
    },
  };
  const header = { event_id: eventId, sent_at: sentAt, dsn: config.sentry?.dsn };
  const itemHeader = { type: 'event', content_type: 'application/json' };
  return `${JSON.stringify(header)}\n${JSON.stringify(itemHeader)}\n${JSON.stringify(event)}\n`;
}

export type ErrorReporter = {
  readonly config: ObservabilityConfig;
  report(report: ErrorReport): Promise<void>;
  captureException(error: unknown, context: Omit<ErrorReport, 'name' | 'message' | 'stack'>): Promise<void>;
};

export function createErrorReporter(options: {
  config: ObservabilityConfig;
  fetch?: FetchLike;
  write?: (line: string) => void;
  random?: () => number;
  timeoutMs?: number;
}): ErrorReporter {
  const { config } = options;
  const write = options.write ?? ((line: string) => console.error(line));
  const doFetch: FetchLike | undefined =
    options.fetch ?? (typeof fetch === 'function' ? (fetch as unknown as FetchLike) : undefined);
  const random = options.random ?? Math.random;
  const timeoutMs = options.timeoutMs ?? 2500;

  async function report(input: ErrorReport): Promise<void> {
    const eventId = randomUUID().replace(/-/g, '');
    write(
      JSON.stringify({
        type: 'shonchoy.error',
        eventId,
        source: input.source,
        name: input.name,
        message: input.message,
        route: input.route ?? null,
        status: input.status ?? null,
        requestId: input.requestId ?? null,
        uid: input.uid ?? null,
        release: input.release ?? config.release,
        stack: input.stack ?? null,
      })
    );
    if (!config.sentry || !doFetch) return;
    if (input.source === 'client' && random() >= config.clientSampleRate) return;
    const controller = typeof AbortController === 'function' ? new AbortController() : undefined;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : undefined;
    try {
      const response = await doFetch(config.sentry.envelopeUrl, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-sentry-envelope',
          'x-sentry-auth': `Sentry sentry_version=7, sentry_key=${config.sentry.publicKey}, sentry_client=shonchoy/1.0`,
        },
        body: buildSentryEnvelope(input, config, eventId, new Date()),
        signal: controller?.signal,
      });
      if (!response.ok) {
        write(JSON.stringify({ type: 'shonchoy.error-forward', ok: false, status: response.status }));
      }
    } catch {
      // Error tracking must never break a request or crash the process.
      write(JSON.stringify({ type: 'shonchoy.error-forward', ok: false, status: 0 }));
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  return {
    config,
    report,
    captureException: (error, context) => report(toErrorReport(error, context)),
  };
}

let activeReporter: ErrorReporter = createErrorReporter({
  config: resolveObservabilityConfig({}),
  fetch: undefined,
});

/** Set the process-wide reporter. Called once by createApp. */
export function setErrorReporter(reporter: ErrorReporter): void {
  activeReporter = reporter;
}

export function getErrorReporter(): ErrorReporter {
  return activeReporter;
}

/** Report an unexpected server error without awaiting delivery. */
export function captureServerError(
  error: unknown,
  context: { route?: string; status?: number; requestId?: string; uid?: string; tags?: Record<string, string> } = {}
): void {
  void activeReporter.captureException(error, { source: 'server', ...context }).catch(() => undefined);
}

// ---------------------------------------------------------------------------
// Express middleware
// ---------------------------------------------------------------------------

export type ObservedRequest = Request & {
  requestId?: string;
  user?: { uid?: string };
};

const REQUEST_ID_PATTERN = /^[A-Za-z0-9._:-]{8,128}$/;

/**
 * Give each request an id (reusing a well-formed X-Request-Id from the caller or
 * Vercel), echo it in the response, and write one JSON access line per /api call.
 */
export function requestContext(options: { write?: (line: string) => void; now?: () => number } = {}): RequestHandler {
  const write = options.write ?? ((line: string) => console.info(line));
  const now = options.now ?? (() => Date.now());
  return (req: Request, res: Response, next: NextFunction) => {
    const observed = req as ObservedRequest;
    const incoming = String(req.headers['x-request-id'] ?? req.headers['x-vercel-id'] ?? '');
    const requestId = REQUEST_ID_PATTERN.test(incoming) ? incoming : randomUUID();
    observed.requestId = requestId;
    res.setHeader('X-Request-Id', requestId);
    const started = now();
    const path = scrubUrl(req.originalUrl ?? req.url);
    if (path.startsWith('/api/')) {
      res.on('finish', () => {
        write(
          JSON.stringify({
            type: 'shonchoy.http',
            method: req.method,
            path,
            status: res.statusCode,
            ms: Math.max(0, Math.round(now() - started)),
            requestId,
            uid: observed.user?.uid ?? null,
          })
        );
      });
    }
    next();
  };
}

/** Final Express error handler: report, then answer with a generic JSON 500. */
export function errorHandler(): ErrorRequestHandler {
  return (error, req, res, next) => {
    const observed = req as ObservedRequest;
    const rawStatus = Number((error as { status?: unknown; statusCode?: unknown })?.status ?? (error as { statusCode?: unknown })?.statusCode);
    const status = Number.isInteger(rawStatus) && rawStatus >= 400 && rawStatus < 600 ? rawStatus : 500;
    if (status >= 500) {
      captureServerError(error, {
        route: observed.originalUrl ?? observed.url,
        status,
        requestId: observed.requestId,
        uid: observed.user?.uid,
      });
    }
    if (res.headersSent) return next(error);
    const message =
      status === 413
        ? 'The request is too large.'
        : status >= 500
          ? 'Something went wrong on the server. Please try again.'
          : 'The request could not be read.';
    return res.status(status).json({ error: message, requestId: observed.requestId });
  };
}

// ---------------------------------------------------------------------------
// Browser error intake
// ---------------------------------------------------------------------------

export type ClientErrorPayload = {
  name: string;
  message: string;
  stack?: string;
  url?: string;
  release?: string;
  kind: 'error' | 'unhandledrejection' | 'react';
};

const CLIENT_KINDS = new Set(['error', 'unhandledrejection', 'react']);

/** Validate and scrub a browser error report. Returns null when it should be ignored. */
export function parseClientErrorPayload(body: unknown): ClientErrorPayload | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const raw = body as Record<string, unknown>;
  const message = scrubText(raw.message, MAX_MESSAGE).trim();
  if (!message) return null;
  const kind = CLIENT_KINDS.has(String(raw.kind)) ? (String(raw.kind) as ClientErrorPayload['kind']) : 'error';
  // Noise that says nothing about Shonchoy itself.
  if (/ResizeObserver loop|Script error\.?$|chrome-extension:|moz-extension:/i.test(`${message} ${String(raw.stack ?? '')}`)) {
    return null;
  }
  return {
    kind,
    name: scrubText(raw.name || 'Error', 80),
    message,
    stack: raw.stack ? scrubText(raw.stack, MAX_STACK) : undefined,
    url: raw.url ? scrubUrl(raw.url) : undefined,
    release: raw.release ? scrubText(raw.release, 40) : undefined,
  };
}

/**
 * In-memory limiter for the unauthenticated client-error intake. Reports may
 * arrive before sign-in, so this is keyed by IP and kept per instance: losing
 * some reports during a flood is acceptable, a database write per report is not.
 */
export function createIntakeLimiter(options: { windowMs: number; max: number; now?: () => number }) {
  const now = options.now ?? (() => Date.now());
  const hits = new Map<string, { count: number; resetAt: number }>();
  return (key: string): boolean => {
    const t = now();
    if (hits.size > 5000) {
      for (const [k, v] of hits) if (v.resetAt <= t) hits.delete(k);
    }
    const entry = hits.get(key);
    if (!entry || entry.resetAt <= t) {
      hits.set(key, { count: 1, resetAt: t + options.windowMs });
      return true;
    }
    if (entry.count >= options.max) return false;
    entry.count += 1;
    return true;
  };
}

/**
 * Best-effort client address for per-IP limits. Vercel sets x-vercel-forwarded-for
 * and x-real-ip itself; a caller-supplied x-forwarded-for is only used last
 * because anyone can send one.
 */
export function clientIp(req: Request): string {
  const header = (name: string) => {
    const value = req.headers[name];
    return (Array.isArray(value) ? value[0] : value)?.split(',')[0]?.trim();
  };
  return (
    header('x-vercel-forwarded-for') ||
    header('x-real-ip') ||
    req.socket?.remoteAddress ||
    header('x-forwarded-for') ||
    'unknown'
  ).slice(0, 64);
}

export function clientErrorIntake(options: {
  reporter?: () => ErrorReporter;
  allow?: (key: string) => boolean;
} = {}): RequestHandler {
  const reporter = options.reporter ?? getErrorReporter;
  const allow = options.allow ?? createIntakeLimiter({ windowMs: 60_000, max: 20 });
  return (req: Request, res: Response) => {
    if (!allow(clientIp(req))) {
      return res.status(429).json({ error: 'Too many error reports.' });
    }
    const payload = parseClientErrorPayload(req.body);
    if (payload) {
      void reporter()
        .report({
          source: 'client',
          name: payload.name,
          message: payload.message,
          stack: payload.stack,
          route: payload.url,
          release: payload.release,
          requestId: (req as ObservedRequest).requestId,
          tags: { kind: payload.kind },
        })
        .catch(() => undefined);
    }
    // 202 either way, so the browser never retries or learns what was filtered.
    return res.status(202).json({ ok: true });
  };
}

let processHandlersInstalled = false;

/**
 * Report promise rejections nobody handled and exceptions that would crash the
 * process. An uncaught exception still ends the process afterwards, because its
 * state can no longer be trusted; the platform then starts a fresh instance.
 */
export function installProcessHandlers(proc: NodeJS.Process = process): void {
  if (processHandlersInstalled) return;
  processHandlersInstalled = true;
  proc.on('unhandledRejection', (reason) => {
    captureServerError(reason, { route: 'process:unhandledRejection' });
  });
  proc.on('uncaughtException', (error) => {
    void getErrorReporter()
      .captureException(error, { source: 'server', route: 'process:uncaughtException' })
      .finally(() => proc.exit(1));
  });
}

// ---------------------------------------------------------------------------
// Content-Security-Policy violation reports
// ---------------------------------------------------------------------------

export type CspViolation = {
  directive: string;
  blocked: string;
  page: string;
  disposition: string;
};

function originOnly(value: unknown): string {
  const text = String(value ?? '').slice(0, 300);
  if (!text) return '';
  if (/^(inline|eval|data|blob|self|wasm-eval|trusted-types-sink)$/i.test(text)) return text.toLowerCase();
  try {
    return new URL(text).origin;
  } catch {
    return scrubUrl(text).slice(0, 100);
  }
}

/**
 * Accept both report formats: the legacy `{ "csp-report": {...} }` body
 * (report-uri) and the Reporting API array of `{ type: "csp-violation", body }`.
 * Only the directive, the blocked origin and the page path are kept.
 */
export function parseCspReports(body: unknown): CspViolation[] {
  const raw: Array<Record<string, unknown>> = [];
  if (Array.isArray(body)) {
    for (const entry of body.slice(0, 20)) {
      if (entry && typeof entry === 'object' && (entry as { type?: unknown }).type === 'csp-violation') {
        const b = (entry as { body?: unknown }).body;
        if (b && typeof b === 'object') raw.push(b as Record<string, unknown>);
      }
    }
  } else if (body && typeof body === 'object') {
    const legacy = (body as Record<string, unknown>)['csp-report'];
    if (legacy && typeof legacy === 'object') raw.push(legacy as Record<string, unknown>);
  }
  return raw
    .map((r) => ({
      directive: scrubText(r['effective-directive'] ?? r.effectiveDirective ?? r['violated-directive'] ?? '', 60),
      blocked: originOnly(r['blocked-uri'] ?? r.blockedURL ?? ''),
      page: scrubUrl(String(r['document-uri'] ?? r.documentURL ?? '').replace(/^https?:\/\/[^/]+/, '')),
      disposition: scrubText(r.disposition ?? 'report', 10),
    }))
    .filter((v) => v.directive);
}

export function cspReportIntake(options: {
  write?: (line: string) => void;
  allow?: (key: string) => boolean;
} = {}): RequestHandler {
  const write = options.write ?? ((line: string) => console.warn(line));
  const allow = options.allow ?? createIntakeLimiter({ windowMs: 60_000, max: 30 });
  return (req: Request, res: Response) => {
    if (allow(clientIp(req))) {
      for (const violation of parseCspReports(req.body)) {
        write(JSON.stringify({ type: 'shonchoy.csp', ...violation }));
      }
    }
    return res.status(204).end();
  };
}
