/**
 * Browser error reporting. Sends crashes to the Shonchoy API
 * (/api/v1/client-errors), which logs them and forwards them to Sentry when
 * the server has SENTRY_DSN set. The browser never talks to a third party, so
 * the Content-Security-Policy stays 'self' only.
 *
 * Only the error's name, message, stack and the page path go out. No form
 * values, customer data or tokens. The server scrubs again before forwarding.
 */

export type ClientErrorKind = 'error' | 'unhandledrejection' | 'react';

export type ClientErrorBody = {
  kind: ClientErrorKind;
  name: string;
  message: string;
  stack?: string;
  url?: string;
  release?: string;
};

type Sender = (url: string, body: string) => void;

const ENDPOINT = '/api/v1/client-errors';
const MAX_REPORTS_PER_PAGE = 10;

function releaseId(): string {
  try {
    return typeof __SHONCHOY_RELEASE__ === 'string' ? __SHONCHOY_RELEASE__ : 'dev';
  } catch {
    return 'dev';
  }
}

export function describeError(value: unknown): { name: string; message: string; stack?: string } {
  if (value instanceof Error) {
    return { name: value.name || 'Error', message: value.message || String(value), stack: value.stack };
  }
  if (value && typeof value === 'object' && 'message' in value) {
    const v = value as { name?: unknown; message?: unknown; stack?: unknown };
    return {
      name: typeof v.name === 'string' ? v.name : 'Error',
      message: String(v.message),
      stack: typeof v.stack === 'string' ? v.stack : undefined,
    };
  }
  return { name: 'Error', message: typeof value === 'string' ? value : 'Non-error value thrown' };
}

function defaultSender(url: string, body: string): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      const sent = navigator.sendBeacon(url, new Blob([body], { type: 'application/json' }));
      if (sent) return;
    }
    if (typeof fetch === 'function') {
      void fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
        keepalive: true,
        credentials: 'omit',
      }).catch(() => undefined);
    }
  } catch {
    // Reporting must never throw into the app.
  }
}

export function createClientErrorReporter(options: { send?: Sender; path?: () => string; max?: number } = {}) {
  const send = options.send ?? defaultSender;
  const pathOf =
    options.path ??
    (() => (typeof location !== 'undefined' ? location.pathname : ''));
  const max = options.max ?? MAX_REPORTS_PER_PAGE;
  const seen = new Set<string>();
  let sent = 0;

  return function reportClientError(error: unknown, kind: ClientErrorKind = 'error'): boolean {
    const info = describeError(error);
    const fingerprint = `${kind}|${info.name}|${info.message}`.slice(0, 300);
    if (seen.has(fingerprint) || sent >= max) return false;
    seen.add(fingerprint);
    sent += 1;
    const body: ClientErrorBody = {
      kind,
      name: info.name.slice(0, 80),
      message: info.message.slice(0, 500),
      stack: info.stack?.slice(0, 4000),
      url: pathOf().slice(0, 200),
      release: releaseId(),
    };
    send(ENDPOINT, JSON.stringify(body));
    return true;
  };
}

let reporter: ReturnType<typeof createClientErrorReporter> | null = null;

export function reportClientError(error: unknown, kind: ClientErrorKind = 'error'): void {
  reporter ??= createClientErrorReporter();
  reporter(error, kind);
}

let installed = false;

/** Listen for uncaught errors and unhandled promise rejections for the page's lifetime. */
export function installGlobalErrorReporting(target: Window = window): void {
  if (installed) return;
  installed = true;
  target.addEventListener('error', (event) => {
    // Resource load failures (an <img> 404) have no error object; skip them.
    if (!(event instanceof ErrorEvent)) return;
    reportClientError(event.error ?? event.message, 'error');
  });
  target.addEventListener('unhandledrejection', (event) => {
    reportClientError(event.reason, 'unhandledrejection');
  });
}
