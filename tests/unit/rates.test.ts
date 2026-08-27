import { describe, expect, it } from 'vitest';
import { costNanos, MODEL_RATES } from '../../src/billing/rates';

const MODEL = 'deepseek-v4-pro-free';

describe('costNanos', () => {
  it('is zero for zero tokens', () => {
    expect(costNanos(MODEL, 0, 0)).toBe(0);
  });

  it('charges one million input tokens at forty cents', () => {
    expect(costNanos(MODEL, 1_000_000, 0)).toBe(400_000_000);
  });

  it('charges one million output tokens at $1.19', () => {
    expect(costNanos(MODEL, 0, 1_000_000)).toBe(1_190_000_000);
  });

  it('sums input and output', () => {
    expect(costNanos(MODEL, 1_000, 500)).toBe(1_000 * 400 + 500 * 1190);
  });

  it('returns an integer for awkward token counts', () => {
    const result = costNanos(MODEL, 7, 13);
    expect(Number.isInteger(result)).toBe(true);
    expect(result).toBe(7 * 400 + 13 * 1190);
  });

  it('rejects negative token counts', () => {
    expect(() => costNanos(MODEL, -1, 0)).toThrow(/non-negative/);
  });

  it('rejects fractional token counts', () => {
    expect(() => costNanos(MODEL, 1.5, 0)).toThrow(/integer/);
  });

  it('rejects an unknown model', () => {
    // @ts-expect-error deliberately passing an unknown model at runtime
    expect(() => costNanos('gpt-nonexistent', 1, 1)).toThrow(/Unknown model/);
  });
});

describe('MODEL_RATES', () => {
  it('publishes whole-number nano rates for every model', () => {
    for (const rate of Object.values(MODEL_RATES)) {
      expect(Number.isInteger(rate.inputNanosPerToken)).toBe(true);
      expect(Number.isInteger(rate.outputNanosPerToken)).toBe(true);
      expect(Number.isInteger(rate.cacheNanosPerToken)).toBe(true);
    }
  });
});

describe('qwen-3.8-max-free', () => {
  const MODEL = 'qwen-3.8-max-free';

  it('charges one million input tokens at ten cents', () => {
    expect(costNanos(MODEL, 1_000_000, 0)).toBe(100_000_000);
  });

  it('charges one million output tokens at thirty cents', () => {
    expect(costNanos(MODEL, 0, 1_000_000)).toBe(300_000_000);
  });

  it('keeps the retired deepseek rate priceable for historical rows', () => {
    expect(costNanos('deepseek-v4-pro-free', 1_000, 500)).toBe(1_000 * 400 + 500 * 1190);
  });
});
