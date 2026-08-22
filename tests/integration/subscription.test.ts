import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '../../src/db';
import { users } from '../../src/db/schema';
import {
  applySubscriptionState,
  findUserIdByCustomer,
  getCustomerId,
  linkCustomer,
} from '../../src/billing/subscription';
import { createUser, truncateAll } from '../helpers/db';

async function planOf(userId: string): Promise<string> {
  const [row] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  return row.plan;
}

describe('subscription repository', () => {
  let userId: string;

  beforeEach(async () => {
    await truncateAll();
    userId = await createUser('sub@example.com');
  });

  it('links a Stripe customer to a user', async () => {
    await linkCustomer(userId, 'cus_123');
    expect(await getCustomerId(userId)).toBe('cus_123');
    expect(await findUserIdByCustomer('cus_123')).toBe(userId);
  });

  it('is idempotent when linking the same customer twice', async () => {
    await linkCustomer(userId, 'cus_123');
    await linkCustomer(userId, 'cus_123');
    expect(await getCustomerId(userId)).toBe('cus_123');
  });

  it('returns null for an unknown customer', async () => {
    expect(await findUserIdByCustomer('cus_nope')).toBeNull();
  });

  it('promotes the user to pro and stores the subscription', async () => {
    await linkCustomer(userId, 'cus_123');
    await applySubscriptionState({
      stripeCustomerId: 'cus_123',
      stripeSubscriptionId: 'sub_123',
      status: 'active',
      plan: 'pro',
      currentPeriodStart: new Date('2026-08-21T00:00:00Z'),
      currentPeriodEnd: new Date('2026-09-21T00:00:00Z'),
    });

    expect(await planOf(userId)).toBe('pro');
  });

  it('demotes the user to free when the subscription ends', async () => {
    await linkCustomer(userId, 'cus_123');
    await applySubscriptionState({
      stripeCustomerId: 'cus_123',
      stripeSubscriptionId: 'sub_123',
      status: 'active',
      plan: 'pro',
      currentPeriodStart: null,
      currentPeriodEnd: null,
    });
    await applySubscriptionState({
      stripeCustomerId: 'cus_123',
      stripeSubscriptionId: 'sub_123',
      status: 'canceled',
      plan: 'free',
      currentPeriodStart: null,
      currentPeriodEnd: null,
    });

    expect(await planOf(userId)).toBe('free');
  });

  it('ignores state for a customer we do not know', async () => {
    await expect(
      applySubscriptionState({
        stripeCustomerId: 'cus_unknown',
        stripeSubscriptionId: 'sub_x',
        status: 'active',
        plan: 'pro',
        currentPeriodStart: null,
        currentPeriodEnd: null,
      }),
    ).rejects.toThrow(/cus_unknown/);
  });
});
