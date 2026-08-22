import { describe, expect, it } from 'vitest';
import { isOverQuota, isPlan, PLAN_LIMITS } from '../../src/billing/quota';

describe('isOverQuota', () => {
  it('allows a free user below the limit', () => {
    expect(isOverQuota('free', 99_999)).toBe(false);
  });

  it('blocks a free user exactly at the limit', () => {
    expect(isOverQuota('free', PLAN_LIMITS.free)).toBe(true);
  });

  it('blocks a free user above the limit', () => {
    expect(isOverQuota('free', 100_001)).toBe(true);
  });

  it('allows a free user who has used nothing', () => {
    expect(isOverQuota('free', 0)).toBe(false);
  });

  it('never blocks a pro user, even far above the included allowance', () => {
    expect(isOverQuota('pro', PLAN_LIMITS.pro * 10)).toBe(false);
  });
});

describe('isPlan', () => {
  it('accepts known plans', () => {
    expect(isPlan('free')).toBe(true);
    expect(isPlan('pro')).toBe(true);
  });

  it('rejects anything else', () => {
    expect(isPlan('enterprise')).toBe(false);
    expect(isPlan('')).toBe(false);
  });
});
