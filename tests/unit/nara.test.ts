import { afterEach, describe, expect, it, vi } from 'vitest';

const ORIGINAL_BASE_URL = process.env.NARA_BASE_URL;
const ORIGINAL_API_KEY = process.env.NARA_API_KEY;

afterEach(() => {
  if (ORIGINAL_BASE_URL === undefined) delete process.env.NARA_BASE_URL;
  else process.env.NARA_BASE_URL = ORIGINAL_BASE_URL;

  if (ORIGINAL_API_KEY === undefined) delete process.env.NARA_API_KEY;
  else process.env.NARA_API_KEY = ORIGINAL_API_KEY;

  vi.resetModules();
});

describe('nara provider', () => {
  it('imports without throwing when Nara credentials are absent', async () => {
    delete process.env.NARA_BASE_URL;
    delete process.env.NARA_API_KEY;
    vi.resetModules();

    const mod = await import('../../src/lib/nara');
    expect(mod.CHAT_MODEL).toBe('qwen-3.8-max-free');
    expect(mod.MAX_OUTPUT_TOKENS).toBe(2_048);
    expect(mod.CHAT_TIMEOUT_MS).toBeGreaterThan(0);
  });

  it('throws a named error when invoked without NARA_BASE_URL', async () => {
    delete process.env.NARA_BASE_URL;
    process.env.NARA_API_KEY = 'test-key';
    vi.resetModules();

    const { nara, CHAT_MODEL } = await import('../../src/lib/nara');
    expect(() => nara(CHAT_MODEL)).toThrow(/NARA_BASE_URL/);
  });

  it('throws a named error when invoked without NARA_API_KEY', async () => {
    process.env.NARA_BASE_URL = 'https://router.bynara.id/v1';
    delete process.env.NARA_API_KEY;
    vi.resetModules();

    const { nara, CHAT_MODEL } = await import('../../src/lib/nara');
    expect(() => nara(CHAT_MODEL)).toThrow(/NARA_API_KEY/);
  });

  it('returns a model handle when credentials are set', async () => {
    process.env.NARA_BASE_URL = 'https://router.bynara.id/v1';
    process.env.NARA_API_KEY = 'test-key';
    vi.resetModules();

    const { nara, CHAT_MODEL } = await import('../../src/lib/nara');
    const model = nara(CHAT_MODEL);
    expect(model.modelId).toBe(CHAT_MODEL);
  });
});
