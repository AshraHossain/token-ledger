import { describe, expect, it } from 'vitest';
import { resolveUsage } from '../../src/app/api/chat/usage-guard';

describe('resolveUsage', () => {
  it('returns both counts when the provider reports them', () => {
    expect(resolveUsage({ inputTokens: 10, outputTokens: 20 })).toEqual({
      inputTokens: 10,
      outputTokens: 20,
    });
  });

  it('returns null when input tokens are missing', () => {
    expect(resolveUsage({ inputTokens: undefined, outputTokens: 20 })).toBeNull();
  });

  it('returns null when output tokens are missing', () => {
    expect(resolveUsage({ inputTokens: 10, outputTokens: undefined })).toBeNull();
  });

  it('returns null when usage is absent entirely', () => {
    expect(resolveUsage(undefined)).toBeNull();
  });

  it('accepts zero as a real count rather than treating it as missing', () => {
    expect(resolveUsage({ inputTokens: 0, outputTokens: 0 })).toEqual({
      inputTokens: 0,
      outputTokens: 0,
    });
  });
});
