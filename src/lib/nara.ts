import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { ModelId } from '../billing/rates';

const baseURL = process.env.NARA_BASE_URL;
const apiKey = process.env.NARA_API_KEY;

if (!baseURL) throw new Error('NARA_BASE_URL is not set');
if (!apiKey) throw new Error('NARA_API_KEY is not set');

export const nara = createOpenAICompatible({ name: 'nara', baseURL, apiKey });

export const CHAT_MODEL: ModelId = 'deepseek-v4-pro-free';

/**
 * Upper bound on tokens generated per request. This is also the bound on
 * how far a single request can carry a user past their quota, because
 * enforcement happens before the stream rather than during it.
 */
export const MAX_OUTPUT_TOKENS = 2_048;
