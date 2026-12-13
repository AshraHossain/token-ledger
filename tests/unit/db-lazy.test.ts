import { afterEach, describe, expect, it, vi } from 'vitest';

const ORIGINAL_DATABASE_URL = process.env.DATABASE_URL;

afterEach(() => {
  if (ORIGINAL_DATABASE_URL === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = ORIGINAL_DATABASE_URL;
  vi.resetModules();
});

describe('db lazy initialization', () => {
  it('imports without throwing when DATABASE_URL is absent', async () => {
    delete process.env.DATABASE_URL;
    vi.resetModules();

    const mod = await import('../../src/db');
    expect(mod.db).toBeDefined();
  });

  it('throws a named error on first query when DATABASE_URL is absent', async () => {
    delete process.env.DATABASE_URL;
    vi.resetModules();

    const { db } = await import('../../src/db');
    expect(() => db.select()).toThrow(/DATABASE_URL/);
  });
});
