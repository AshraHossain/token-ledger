import { beforeEach, describe, expect, it } from 'vitest';
import { periodTokens, recordUsage, type RecordUsageInput } from '../../src/billing/usage';
import { createUser, truncateAll } from '../helpers/db';

const MODEL = 'deepseek-v4-pro-free';

function event(
  userId: string,
  requestId: string,
  overrides: Partial<RecordUsageInput> = {},
): RecordUsageInput {
  return {
    userId,
    requestId,
    model: MODEL,
    promptTokens: 100,
    completionTokens: 50,
    costNanos: 100 * 400 + 50 * 1190,
    ...overrides,
  };
}

describe('recordUsage', () => {
  let userId: string;

  beforeEach(async () => {
    await truncateAll();
    userId = await createUser('ledger@example.com');
  });

  it('inserts a new event and reports that it did', async () => {
    expect(await recordUsage(event(userId, 'req-1'))).toBe(true);
  });

  it('is idempotent for a repeated request_id', async () => {
    expect(await recordUsage(event(userId, 'req-1'))).toBe(true);
    expect(await recordUsage(event(userId, 'req-1'))).toBe(false);

    const total = await periodTokens(
      userId,
      new Date('2026-01-01T00:00:00Z'),
      new Date('2027-01-01T00:00:00Z'),
    );
    expect(total).toBe(150);
  });

  it('does not overwrite the original row on a duplicate', async () => {
    await recordUsage(event(userId, 'req-1'));
    await recordUsage(event(userId, 'req-1', { promptTokens: 999_999, completionTokens: 0 }));

    const total = await periodTokens(
      userId,
      new Date('2026-01-01T00:00:00Z'),
      new Date('2027-01-01T00:00:00Z'),
    );
    expect(total).toBe(150);
  });

  it('survives concurrent inserts of the same request_id', async () => {
    const results = await Promise.all([
      recordUsage(event(userId, 'req-race')),
      recordUsage(event(userId, 'req-race')),
      recordUsage(event(userId, 'req-race')),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
  });
});

describe('periodTokens', () => {
  let userId: string;

  beforeEach(async () => {
    await truncateAll();
    userId = await createUser('period@example.com');
  });

  it('returns zero when the user has no events', async () => {
    const total = await periodTokens(
      userId,
      new Date('2026-01-01T00:00:00Z'),
      new Date('2026-02-01T00:00:00Z'),
    );
    expect(total).toBe(0);
  });

  it('sums prompt and completion tokens across events', async () => {
    await recordUsage(event(userId, 'a'));
    await recordUsage(event(userId, 'b', { promptTokens: 10, completionTokens: 5 }));

    const total = await periodTokens(
      userId,
      new Date('2026-01-01T00:00:00Z'),
      new Date('2027-01-01T00:00:00Z'),
    );
    expect(total).toBe(150 + 15);
  });

  it('excludes events outside the window and other users', async () => {
    const otherId = await createUser('other@example.com');
    await recordUsage(event(userId, 'inside'));
    await recordUsage(event(otherId, 'other-user'));

    const total = await periodTokens(
      userId,
      new Date('2030-01-01T00:00:00Z'),
      new Date('2030-02-01T00:00:00Z'),
    );
    expect(total).toBe(0);
  });

  it('treats the window as half-open', async () => {
    const at = new Date('2026-06-15T12:00:00Z');
    await recordUsage({ ...event(userId, 'boundary'), createdAt: at });

    const including = await periodTokens(userId, at, new Date('2026-07-15T12:00:00Z'));
    const excluding = await periodTokens(
      userId,
      new Date('2026-05-15T12:00:00Z'),
      at,
    );
    expect(including).toBe(150);
    expect(excluding).toBe(0);
  });
});
