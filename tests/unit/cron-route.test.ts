import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  billableRows: [] as Array<{ userId: string; customerId: string; createdAt: Date }>,
  syncMeterEvents: vi.fn(),
  reconcileCustomer: vi.fn(),
  stripe: vi.fn(() => ({})),
}));

vi.mock('../../src/db', () => ({
  db: {
    select: () => ({
      from: () => ({
        innerJoin: async () => mocks.billableRows,
      }),
    }),
  },
}));
vi.mock('../../src/billing/meter-sync', () => ({
  syncMeterEvents: mocks.syncMeterEvents,
}));
vi.mock('../../src/billing/reconcile', () => ({
  reconcileCustomer: mocks.reconcileCustomer,
}));
vi.mock('../../src/billing/stripe', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/billing/stripe')>();
  return { ...actual, stripe: mocks.stripe };
});

import { GET } from '../../src/app/api/cron/route';

const ORIGINAL_CRON_SECRET = process.env.CRON_SECRET;

describe('GET /api/cron', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.CRON_SECRET = 'cron-secret-test';
    mocks.billableRows = [];
    mocks.syncMeterEvents.mockResolvedValue({ synced: 2, skipped: 0, failed: 0 });
  });

  afterEach(() => {
    if (ORIGINAL_CRON_SECRET === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = ORIGINAL_CRON_SECRET;
  });

  it('returns 401 when CRON_SECRET is unset (fails closed)', async () => {
    delete process.env.CRON_SECRET;
    const res = await GET(
      new Request('http://localhost/api/cron', {
        headers: { authorization: 'Bearer anything' },
      }),
    );
    expect(res.status).toBe(401);
    expect(mocks.syncMeterEvents).not.toHaveBeenCalled();
  });

  it('returns 401 for an invalid bearer token', async () => {
    const res = await GET(
      new Request('http://localhost/api/cron', {
        headers: { authorization: 'Bearer wrong' },
      }),
    );
    expect(res.status).toBe(401);
  });

  it('isolates per-customer reconciliation failures and continues checking remaining customers', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    mocks.billableRows = [
      { userId: 'u1', customerId: 'cus_fail', createdAt: new Date('2026-01-01T00:00:00Z') },
      { userId: 'u2', customerId: 'cus_drift', createdAt: new Date('2026-01-01T00:00:00Z') },
    ];
    mocks.reconcileCustomer
      .mockRejectedValueOnce(new Error('stripe timeout'))
      .mockResolvedValueOnce({
        customerId: 'cus_drift',
        localTokens: 500,
        stripeTokens: 400,
        differenceTokens: 100,
        inSync: false,
      });

    const res = await GET(
      new Request('http://localhost/api/cron', {
        headers: { authorization: 'Bearer cron-secret-test' },
      }),
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      sync: { synced: 2, skipped: 0, failed: 0 },
      checked: 2,
      failed: 1,
      drifts: [
        {
          customerId: 'cus_drift',
          localTokens: 500,
          stripeTokens: 400,
          differenceTokens: 100,
          inSync: false,
        },
      ],
    });
    expect(mocks.reconcileCustomer).toHaveBeenCalledTimes(2);
    errSpy.mockRestore();
  });
});
