import { beforeEach, describe, expect, it, vi } from 'vitest';
import { reconcileCustomer } from '../../src/billing/reconcile';
import { recordUsage } from '../../src/billing/usage';
import { linkCustomer } from '../../src/billing/subscription';
import { createUser, truncateAll } from '../helpers/db';

process.env.STRIPE_METER_ID = 'mtr_test';

const MODEL = 'deepseek-v4-pro-free';
const START = new Date('2026-08-01T00:00:00Z');
const END = new Date('2026-09-01T00:00:00Z');

function summaryClient(total: number) {
  return {
    billing: {
      meters: {
        listEventSummaries: vi.fn(async () => ({
          data: [{ aggregated_value: total }],
        })),
      },
    },
  };
}

describe('reconcileCustomer', () => {
  let userId: string;

  beforeEach(async () => {
    await truncateAll();
    userId = await createUser('recon@example.com');
    await linkCustomer(userId, 'cus_123');
    await recordUsage({
      userId,
      requestId: 'req-1',
      model: MODEL,
      promptTokens: 100,
      completionTokens: 50,
      costNanos: 100 * 400 + 50 * 1190,
      createdAt: new Date('2026-08-15T00:00:00Z'),
    });
  });

  const args = () => ({ customerId: 'cus_123', userId, start: START, end: END });

  it('reports in sync when the totals agree', async () => {
    const drift = await reconcileCustomer(summaryClient(150) as never, args());
    expect(drift).toMatchObject({
      localTokens: 150,
      stripeTokens: 150,
      differenceTokens: 0,
      inSync: true,
    });
  });

  it('reports drift when Stripe is behind', async () => {
    const drift = await reconcileCustomer(summaryClient(100) as never, args());
    expect(drift.differenceTokens).toBe(50);
    expect(drift.inSync).toBe(false);
  });

  it('reports drift when Stripe is ahead', async () => {
    const drift = await reconcileCustomer(summaryClient(200) as never, args());
    expect(drift.differenceTokens).toBe(-50);
    expect(drift.inSync).toBe(false);
  });

  it('counts only usage inside the window', async () => {
    await recordUsage({
      userId,
      requestId: 'req-outside',
      model: MODEL,
      promptTokens: 1000,
      completionTokens: 0,
      costNanos: 1000 * 400,
      createdAt: new Date('2026-07-15T00:00:00Z'),
    });

    const drift = await reconcileCustomer(summaryClient(150) as never, args());
    expect(drift.localTokens).toBe(150);
    expect(drift.inSync).toBe(true);
  });

  it('treats an empty Stripe summary as zero rather than throwing', async () => {
    const client = {
      billing: { meters: { listEventSummaries: vi.fn(async () => ({ data: [] })) } },
    };
    const drift = await reconcileCustomer(client as never, args());
    expect(drift.stripeTokens).toBe(0);
    expect(drift.differenceTokens).toBe(150);
  });
});
