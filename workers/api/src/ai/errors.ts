/**
 * Which limit of the free quota refused the call: the calls of the day (back the next morning) or
 * those of the minute (back a minute later).
 */
export type QuotaPeriod = 'day' | 'minute';

/** The provider refused the call because the free quota is used up. */
export class AiQuotaError extends Error {
  readonly period: QuotaPeriod;

  constructor(period: QuotaPeriod = 'day') {
    super(period === 'minute' ? 'Quota IA de la minute atteint' : 'Quota IA atteint');
    this.name = 'AiQuotaError';
    this.period = period;
  }
}

/** Any other provider failure. The message never contains the API key. */
export class AiProviderError extends Error {
  readonly status: number | undefined;

  constructor(message: string, status?: number) {
    super(message);
    this.name = 'AiProviderError';
    this.status = status;
  }
}

/** Statuses Google gives for a passing failure (overload, timeout): a new attempt usually works. */
export const TRANSIENT_STATUSES: ReadonlySet<number> = new Set([500, 503, 504]);

/** A failure that says nothing about the request: the provider was busy, or too slow. */
export function isTransientAiError(error: unknown): boolean {
  return (
    error instanceof AiProviderError &&
    error.status !== undefined &&
    TRANSIENT_STATUSES.has(error.status)
  );
}
