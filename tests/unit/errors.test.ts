import { describe, expect, it } from 'vitest';
import { describeError, isQuotaError } from '../../src/lib/errors';

describe('describeError', () => {
  it('explains a quota error with the limit and reset date', () => {
    const message = describeError(
      JSON.stringify({
        error: 'quota_exceeded',
        used: 100000,
        limit: 100000,
        periodEnd: '2026-09-21T19:37:57.570Z',
      }),
    );
    expect(message).toContain('100,000 tokens');
    expect(message).toContain('21 September 2026');
  });

  it('explains an expired session', () => {
    expect(describeError(JSON.stringify({ error: 'unauthorized' }))).toMatch(/session expired/i);
  });

  it('returns the raw text when the body is not JSON', () => {
    expect(describeError('upstream exploded')).toBe('upstream exploded');
  });

  it('returns the raw text for an unrecognised error code', () => {
    const raw = JSON.stringify({ error: 'something_new' });
    expect(describeError(raw)).toBe(raw);
  });

  it('falls back when a quota error is missing its period', () => {
    const raw = JSON.stringify({ error: 'quota_exceeded', limit: 100000 });
    expect(describeError(raw)).toBe(raw);
  });
});

describe('isQuotaError', () => {
  it('returns true for a quota_exceeded JSON payload', () => {
    expect(isQuotaError(JSON.stringify({ error: 'quota_exceeded' }))).toBe(true);
  });

  it('returns false for other error codes or non-JSON text', () => {
    expect(isQuotaError(JSON.stringify({ error: 'unauthorized' }))).toBe(false);
    expect(isQuotaError('network error')).toBe(false);
  });
});
