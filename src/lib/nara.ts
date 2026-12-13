import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { ModelId } from '../billing/rates';
import { requireEnv } from '../billing/stripe';

let provider: ReturnType<typeof createOpenAICompatible> | null = null;

/**
 * Lazily constructs the Nara OpenAI-compatible provider so builds and offline
 * tests can import modules that reference `nara` without live credentials.
 */
export function nara(modelId: ModelId) {
  if (!provider) {
    provider = createOpenAICompatible({
      name: 'nara',
      baseURL: requireEnv('NARA_BASE_URL'),
      apiKey: requireEnv('NARA_API_KEY'),
    });
  }
  return provider(modelId);
}

export const CHAT_MODEL: ModelId = 'qwen-3.8-max-free';

/**
 * Upper bound on tokens generated per request. This is also the bound on
 * how far a single request can carry a user past their quota, because
 * enforcement happens before the stream rather than during it.
 */
export const MAX_OUTPUT_TOKENS = 2_048;

/** Upper bound on upstream LLM streaming duration per request. */
export const CHAT_TIMEOUT_MS = 60_000;
