import { beforeEach, describe, expect, it, vi } from 'vitest';
import { and, eq, isNull } from 'drizzle-orm';
import { db } from '../../src/db';
import { usageEvents } from '../../src/db/schema';
import { syncMeterEvents } from '../../src/billing/meter-sync';
import { recordUsage } from '../../src/billing/usage';
import { linkCustomer } from '../../src/billing/subscription';
import { createUser, truncateAll } from '../helpers/db';

const MODEL = 'deepseek-v4-pro-free';

function meterClient(behaviour: 'ok' | 'fail' = 'ok') {
  const create = vi.fn(
    async (
      _params: { event_name: string; payload: { stripe_customer_id: string; value: string } },
      _options: { idempotencyKey: string },
    ) => {
      if (behaviour === 'fail') throw new Error('stripe unavailable');
      return { identifier: 'mev_1' };
    },
  );
  return { client: { billing: { meterEvents: { create } } }, create };
}

async function unsyncedCount(): Promise<number> {
  const rows = await db
    .select({ id: usageEvents.id })
    .from(usageEvents)
    .where(isNull(usageEvents.syncedAt));
  return rows.length;
}

describe('syncMeterEvents', () => {
  let userId: string;

  beforeEach(async () => {
    await truncateAll();
    userId = await createUser('meter@example.com');
    await linkCustomer(userId, 'cus_123');
    await recordUsage({
      userId,
      requestId: 'req-1',
      model: MODEL,
      promptTokens: 100,
      completionTokens: 50,
      costNanos: 100 * 400 + 50 * 1190,
    });
  });

  it('sends one meter event per unsynced row', async () => {
    const { client, create } = meterClient();
    const result = await syncMeterEvents(client as never);

    expect(result.synced).toBe(1);
    expect(create).toHaveBeenCalledOnce();
    expect(create.mock.calls[0][0]).toMatchObject({
      event_name: 'chat_tokens',
      payload: { stripe_customer_id: 'cus_123', value: '150' },
    });
  });

  it('keys the Stripe call on request_id so a retry cannot double-bill', async () => {
    const { client, create } = meterClient();
    await syncMeterEvents(client as never);
    expect(create.mock.calls[0][1]).toMatchObject({ idempotencyKey: 'meter:req-1' });
  });

  it('stamps synced_at so the row is not sent twice', async () => {
    const { client } = meterClient();
    await syncMeterEvents(client as never);
    expect(await unsyncedCount()).toBe(0);

    const second = meterClient();
    const result = await syncMeterEvents(second.client as never);
    expect(result.synced).toBe(0);
    expect(second.create).not.toHaveBeenCalled();
  });

  it('leaves the row unsynced when Stripe fails, so the next pass retries', async () => {
    const { client } = meterClient('fail');
    const result = await syncMeterEvents(client as never);

    expect(result.failed).toBe(1);
    expect(result.synced).toBe(0);
    expect(await unsyncedCount()).toBe(1);
  });

  it('skips rows whose user has no Stripe customer', async () => {
    const orphanId = await createUser('orphan@example.com');
    await recordUsage({
      userId: orphanId,
      requestId: 'req-orphan',
      model: MODEL,
      promptTokens: 10,
      completionTokens: 10,
      costNanos: 10 * 400 + 10 * 1190,
    });

    const { client } = meterClient();
    const result = await syncMeterEvents(client as never);

    expect(result.synced).toBe(1);
    expect(result.skipped).toBe(1);

    const [orphanRow] = await db
      .select({ syncedAt: usageEvents.syncedAt })
      .from(usageEvents)
      .where(and(eq(usageEvents.requestId, 'req-orphan'), isNull(usageEvents.syncedAt)));
    expect(orphanRow).toBeDefined();
  });

  it('prioritizes linked customers ahead of unlinked free rows so small batch limits never starve billing', async () => {
    await truncateAll();
    const freeUserId = await createUser('free@example.com');
    await recordUsage({
      userId: freeUserId,
      requestId: 'req-free-1',
      model: MODEL,
      promptTokens: 10,
      completionTokens: 10,
      costNanos: 10 * 400 + 10 * 1190,
      createdAt: new Date('2026-01-01T00:00:00Z'),
    });
    await recordUsage({
      userId: freeUserId,
      requestId: 'req-free-2',
      model: MODEL,
      promptTokens: 10,
      completionTokens: 10,
      costNanos: 10 * 400 + 10 * 1190,
      createdAt: new Date('2026-01-01T00:01:00Z'),
    });

    const proUserId = await createUser('pro@example.com');
    await linkCustomer(proUserId, 'cus_pro');
    await recordUsage({
      userId: proUserId,
      requestId: 'req-pro-1',
      model: MODEL,
      promptTokens: 50,
      completionTokens: 25,
      costNanos: 50 * 400 + 25 * 1190,
      createdAt: new Date('2026-01-01T00:02:00Z'),
    });

    const { client, create } = meterClient();
    const result = await syncMeterEvents(client as never, 1);

    expect(result.synced).toBe(1);
    expect(result.skipped).toBe(0);
    expect(create).toHaveBeenCalledOnce();
    expect(create.mock.calls[0][1]).toMatchObject({ idempotencyKey: 'meter:req-pro-1' });
  });
});
