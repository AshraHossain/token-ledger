export interface QuotaErrorBody {
  error?: string;
  used?: number;
  limit?: number;
  periodEnd?: string;
}

export function isQuotaError(raw: string): boolean {
  try {
    return (JSON.parse(raw) as QuotaErrorBody).error === 'quota_exceeded';
  } catch {
    return false;
  }
}

/**
 * Turns an API error body into something a person can act on.
 *
 * The quota case is the one users actually hit, so it gets a real sentence
 * with the reset date rather than a raw payload. Anything unrecognised falls
 * through to the original text — an ugly message beats a swallowed one.
 */
export function describeError(raw: string): string {
  let body: QuotaErrorBody;
  try {
    body = JSON.parse(raw) as QuotaErrorBody;
  } catch {
    return raw;
  }

  if (body.error === 'quota_exceeded' && body.limit && body.periodEnd) {
    const resets = new Date(body.periodEnd).toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
    return `You have used all ${body.limit.toLocaleString()} tokens on the free plan. Your allowance resets on ${resets}.`;
  }

  if (body.error === 'unauthorized') {
    return 'Your session expired. Reload the page to sign in again.';
  }

  return raw;
}
