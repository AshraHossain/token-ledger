import { describe, expect, it } from 'vitest';
import { isAuthorizedCron } from '../../src/app/api/cron/auth';

describe('isAuthorizedCron', () => {
  it('accepts the correct bearer token', () => {
    expect(isAuthorizedCron('Bearer s3cret', 's3cret')).toBe(true);
  });

  it('rejects a wrong token', () => {
    expect(isAuthorizedCron('Bearer wrong', 's3cret')).toBe(false);
  });

  it('rejects a missing header', () => {
    expect(isAuthorizedCron(null, 's3cret')).toBe(false);
  });

  it('rejects a bare token with no scheme', () => {
    expect(isAuthorizedCron('s3cret', 's3cret')).toBe(false);
  });

  it('rejects when the configured secret is empty', () => {
    expect(isAuthorizedCron('Bearer ', '')).toBe(false);
  });
});
