import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '../../src/db';
import { users } from '../../src/db/schema';
import { planForStatus } from '../../src/billing/webhook-handlers';
import { linkCustomer } from '../../src/billing/subscription';
import { createUser, truncateAll } from '../helpers/db';
import { signedWebhookRequest, subscriptionEvent, TEST_WEBHOOK_SECRET } from '../helpers/stripe';

process.env.STRIPE_WEBHOOK_SECRET = TEST_WEBHOOK_SECRET;
process.env.STRIPE_SECRET_KEY = 'sk_test_placeholder';

async function post(request: Request): Promise<Response> {
  const { POST } = await import('../../src/app/api/stripe/webhook/route');
  return POST(request);
}

async function planOf(userId: string): Promise<string> {
  const [row] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  return row.plan;
}

describe('planForStatus', () => {
  it('treats active and trialing as pro', () => {
    expect(planForStatus('active')).toBe('pro');
    expect(planForStatus('trialing')).toBe('pro');
  });

  it('treats every terminal or delinquent status as free', () => {
    for (const status of ['canceled', 'unpaid', 'incomplete_expired', 'paused']) {
      expect(planForStatus(status)).toBe('free');
    }
  });

  it('keeps past_due on pro so a retryable payment does not cut off service', () => {
    expect(planForStatus('past_due')).toBe('pro');
  });

  it('defaults an unrecognised status to free', () => {
    expect(planForStatus('some_future_status')).toBe('free');
  });
});

describe('POST /api/stripe/webhook', () => {
  let userId: string;

  beforeEach(async () => {
    await truncateAll();
    userId = await createUser('hook@example.com');
    await linkCustomer(userId, 'cus_123');
  });

  it('rejects a payload with no signature', async () => {
    const res = await post(
      new Request('http://localhost/api/stripe/webhook', { method: 'POST', body: '{}' }),
    );
    expect(res.status).toBe(400);
  });

  it('rejects a payload signed with the wrong secret', async () => {
    const res = await post(
      signedWebhookRequest(subscriptionEvent('customer.subscription.updated'), 'whsec_wrong'),
    );
    expect(res.status).toBe(400);
    expect(await planOf(userId)).toBe('free');
  });

  it('promotes the user on an active subscription', async () => {
    const res = await post(signedWebhookRequest(subscriptionEvent('customer.subscription.updated')));
    expect(res.status).toBe(200);
    expect(await planOf(userId)).toBe('pro');
  });

  it('demotes the user when the subscription is deleted', async () => {
    await post(signedWebhookRequest(subscriptionEvent('customer.subscription.updated')));
    const res = await post(
      signedWebhookRequest(
        subscriptionEvent('customer.subscription.deleted', { status: 'canceled' }),
      ),
    );
    expect(res.status).toBe(200);
    expect(await planOf(userId)).toBe('free');
  });

  it('is idempotent when Stripe redelivers the same event', async () => {
    const event = subscriptionEvent('customer.subscription.updated');
    expect((await post(signedWebhookRequest(event))).status).toBe(200);
    expect((await post(signedWebhookRequest(event))).status).toBe(200);
    expect(await planOf(userId)).toBe('pro');
  });

  it('returns 500 when STRIPE_WEBHOOK_SECRET is missing so Stripe retries', async () => {
    const previous = process.env.STRIPE_WEBHOOK_SECRET;
    delete process.env.STRIPE_WEBHOOK_SECRET;
    try {
      const res = await post(signedWebhookRequest(subscriptionEvent('customer.subscription.updated')));
      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({ error: 'webhook_misconfigured' });
      expect(await planOf(userId)).toBe('free');
    } finally {
      process.env.STRIPE_WEBHOOK_SECRET = previous;
    }
  });

  it('acknowledges an event type it does not handle', async () => {
    const res = await post(signedWebhookRequest(subscriptionEvent('invoice.upcoming')));
    expect(res.status).toBe(200);
  });
});
