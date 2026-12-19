import { hashOwnerId } from '../safeLog.ts';
export type LedgerLogOutcome =
  | 'ok'
  | 'replay'
  | 'client-error'
  | 'conflict'
  | 'forbidden'
  | 'unauthorized'
  | 'rate-limited'
  | 'error';

export type LedgerLogEvent = {
  route: string;
  uid?: string;
  requestId?: string;
  outcome: LedgerLogOutcome;
  ms: number;
  code?: string;
};

export type LedgerLogger = (event: LedgerLogEvent) => void;

/** Structured ledger request log. Never include raw owner uids, customer PII or tokens. */
export function createLedgerLogger(
  write: (line: string) => void = (line) => console.info(line)
): LedgerLogger {
  return (event) => {
    write(
      JSON.stringify({
        type: 'shonchoy.ledger',
        route: event.route,
        uidHash: hashOwnerId(event.uid),
        requestId: event.requestId ?? null,
        outcome: event.outcome,
        ms: Math.max(0, Math.round(event.ms)),
        code: event.code ?? null,
      })
    );
  };
}

export function outcomeForStatus(status: number, replayed = false): LedgerLogOutcome {
  if (replayed) return 'replay';
  if (status >= 200 && status < 300) return 'ok';
  if (status === 401) return 'unauthorized';
  if (status === 403) return 'forbidden';
  if (status === 429) return 'rate-limited';
  if (status === 409) return 'conflict';
  if (status >= 400 && status < 500) return 'client-error';
  return 'error';
}
