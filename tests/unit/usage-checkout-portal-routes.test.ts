import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  getUserById: vi.fn(),
  periodTokens: vi.fn(),
  ensureCustomer: vi.fn(),
  getCustomerId: vi.fn(),
  checkoutCreate: vi.fn(),
  portalCreate: vi.fn(),
}));

vi.mock('../../src/auth', () => ({ auth: mocks.auth }));
vi.mock('../../src/lib/user', () => ({ getUserById: mocks.getUserById }));
vi.mock('../../src/billing/usage', () => ({ periodTokens: mocks.periodTokens }));
vi.mock('../../src/billing/customer', () => ({ ensureCustomer: mocks.ensureCustomer }));
vi.mock('../../src/billing/subscription', () => ({ getCustomerId: mocks.getCustomerId }));
vi.mock('../../src/billing/stripe', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/billing/stripe')>();
  return {
    ...actual,
    stripe: () => ({
      checkout: { sessions: { create: mocks.checkoutCreate } },
      billingPortal: { sessions: { create: mocks.portalCreate } },
    }),
  };
});

import { GET as getUsage } from '../../src/app/api/usage/route';
import { POST as postCheckout } from '../../src/app/api/stripe/checkout/route';
import { POST as postPortal } from '../../src/app/api/stripe/portal/route';

const ENV_BACKUP = {
  APP_URL: process.env.APP_URL,
  STRIPE_PRO_PRICE_ID: process.env.STRIPE_PRO_PRICE_ID,
  STRIPE_OVERAGE_PRICE_ID: process.env.STRIPE_OVERAGE_PRICE_ID,
};

const freeUser = {
  id: 'u-1',
  email: 'u@example.com',
  plan: 'free' as const,
  createdAt: new Date('2026-01-01T00:00:00Z'),
};

describe('HTTP billing & usage routes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.APP_URL = 'http://localhost:3000';
    process.env.STRIPE_PRO_PRICE_ID = 'price_pro_test';
    process.env.STRIPE_OVERAGE_PRICE_ID = 'price_overage_test';
    mocks.auth.mockResolvedValue({ user: { id: freeUser.id } });
    mocks.getUserById.mockResolvedValue(freeUser);
    mocks.periodTokens.mockResolvedValue(420);
    mocks.ensureCustomer.mockResolvedValue('cus_123');
    mocks.getCustomerId.mockResolvedValue('cus_123');
    mocks.checkoutCreate.mockResolvedValue({ url: 'https://checkout.stripe.com/s/1' });
    mocks.portalCreate.mockResolvedValue({ url: 'https://billing.stripe.com/p/1' });
  });

  afterEach(() => {
    for (const [k, v] of Object.entries(ENV_BACKUP)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  describe('GET /api/usage', () => {
    it('returns 401 when unauthenticated', async () => {
      mocks.auth.mockResolvedValue(null);
      expect((await getUsage()).status).toBe(401);
    });

    it('returns current usage and plan limit for an authenticated user', async () => {
      const res = await getUsage();
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ used: 420, limit: 100_000 });
    });
  });

  describe('POST /api/stripe/checkout', () => {
    it('returns 401 when unauthenticated', async () => {
      mocks.auth.mockResolvedValue(null);
      expect((await postCheckout()).status).toBe(401);
    });

    it('returns 409 when user is already on pro', async () => {
      mocks.getUserById.mockResolvedValue({ ...freeUser, plan: 'pro' });
      const res = await postCheckout();
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: 'already_subscribed' });
      expect(mocks.checkoutCreate).not.toHaveBeenCalled();
    });

    it('returns 502 when Stripe omits the checkout URL', async () => {
      mocks.checkoutCreate.mockResolvedValue({ url: null });
      const res = await postCheckout();
      expect(res.status).toBe(502);
      expect(await res.json()).toEqual({ error: 'checkout_unavailable' });
    });

    it('creates a checkout session with an idempotency key for a free user', async () => {
      const res = await postCheckout();
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ url: 'https://checkout.stripe.com/s/1' });
      expect(mocks.checkoutCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          mode: 'subscription',
          customer: 'cus_123',
        }),
        { idempotencyKey: 'checkout:u-1:price_pro_test' },
      );
    });
  });

  describe('POST /api/stripe/portal', () => {
    it('returns 401 when unauthenticated', async () => {
      mocks.auth.mockResolvedValue(null);
      expect((await postPortal()).status).toBe(401);
    });

    it('returns 409 when the user has no Stripe customer', async () => {
      mocks.getCustomerId.mockResolvedValue(null);
      const res = await postPortal();
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: 'no_customer' });
      expect(mocks.portalCreate).not.toHaveBeenCalled();
    });

    it('returns the portal URL for a linked customer', async () => {
      const res = await postPortal();
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ url: 'https://billing.stripe.com/p/1' });
    });
  });
});
