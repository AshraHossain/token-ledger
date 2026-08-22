import { describe, expect, it } from 'vitest';
import { requireEnv } from '../../src/billing/stripe';

describe('requireEnv', () => {
  it('returns a set value', () => {
    process.env.TEST_SAMPLE_VAR = 'present';
    expect(requireEnv('TEST_SAMPLE_VAR')).toBe('present');
  });

  it('throws a named error when the variable is missing', () => {
    delete process.env.TEST_MISSING_VAR;
    expect(() => requireEnv('TEST_MISSING_VAR')).toThrow(/TEST_MISSING_VAR/);
  });

  it('throws when the variable is present but empty', () => {
    process.env.TEST_EMPTY_VAR = '';
    expect(() => requireEnv('TEST_EMPTY_VAR')).toThrow(/TEST_EMPTY_VAR/);
  });
});
