export type ModelId = 'deepseek-v4-pro-free';

export interface Rate {
  /** Nano-dollars (1e-9 USD) per input token. */
  inputNanosPerToken: number;
  /** Nano-dollars per output token. */
  outputNanosPerToken: number;
  /** Nano-dollars per cached input token. Recorded now, applied in a later revision. */
  cacheNanosPerToken: number;
}

/**
 * Rates published by Nara Router, converted from $/1M tokens to nano-dollars
 * per token: $0.40/1M => 400 nanos/token.
 *
 * These live in code rather than the database because they change rarely and
 * a code change gives us review and version history at no cost.
 */
export const MODEL_RATES: Record<ModelId, Rate> = {
  'deepseek-v4-pro-free': {
    inputNanosPerToken: 400,
    outputNanosPerToken: 1190,
    cacheNanosPerToken: 10,
  },
};

function assertTokenCount(value: number, label: string): void {
  if (!Number.isInteger(value)) {
    throw new Error(`${label} must be an integer, received ${value}`);
  }
  if (value < 0) {
    throw new Error(`${label} must be non-negative, received ${value}`);
  }
}

/**
 * Cost of one request in integer nano-dollars.
 *
 * Nano-dollars, not micro: at $0.40/1M an input token costs 0.4 micro-dollars,
 * which is fractional and would reintroduce rounding drift. In nanos every
 * per-token rate is a whole number, so totals are exact.
 */
export function costNanos(
  model: ModelId,
  inputTokens: number,
  outputTokens: number,
): number {
  const rate = MODEL_RATES[model];
  if (!rate) {
    throw new Error(`Unknown model: ${model}`);
  }
  assertTokenCount(inputTokens, 'inputTokens');
  assertTokenCount(outputTokens, 'outputTokens');

  return inputTokens * rate.inputNanosPerToken + outputTokens * rate.outputNanosPerToken;
}
