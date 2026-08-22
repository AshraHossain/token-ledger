import { eq } from 'drizzle-orm';
import { db } from '../db';
import { subscriptions, users } from '../db/schema';
import type { Plan } from './quota';

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Db = typeof db | Transaction;

export interface SubscriptionState {
  stripeCustomerId: string;
  stripeSubscriptionId: string | null;
  status: string;
  plan: Plan;
  currentPeriodStart: Date | null;
  currentPeriodEnd: Date | null;
}

export async function linkCustomer(
  userId: string,
  stripeCustomerId: string,
  conn: Db = db,
): Promise<void> {
  await conn
    .insert(subscriptions)
    .values({ userId, stripeCustomerId })
    .onConflictDoUpdate({ target: subscriptions.userId, set: { stripeCustomerId } });
}

export async function getCustomerId(userId: string, conn: Db = db): Promise<string | null> {
  const [row] = await conn
    .select({ id: subscriptions.stripeCustomerId })
    .from(subscriptions)
    .where(eq(subscriptions.userId, userId))
    .limit(1);
  return row?.id ?? null;
}

export async function findUserIdByCustomer(
  stripeCustomerId: string,
  conn: Db = db,
): Promise<string | null> {
  const [row] = await conn
    .select({ userId: subscriptions.userId })
    .from(subscriptions)
    .where(eq(subscriptions.stripeCustomerId, stripeCustomerId))
    .limit(1);
  return row?.userId ?? null;
}

/**
 * Applies subscription lifecycle state and the plan it implies.
 *
 * Both tables are written through the same connection so a caller running
 * inside a webhook transaction cannot leave `users.plan` disagreeing with
 * the subscription that justifies it.
 */
export async function applySubscriptionState(
  state: SubscriptionState,
  conn: Db = db,
): Promise<void> {
  const userId = await findUserIdByCustomer(state.stripeCustomerId, conn);
  if (!userId) {
    throw new Error(`No user is linked to Stripe customer ${state.stripeCustomerId}`);
  }

  await conn
    .update(subscriptions)
    .set({
      stripeSubscriptionId: state.stripeSubscriptionId,
      status: state.status,
      currentPeriodStart: state.currentPeriodStart,
      currentPeriodEnd: state.currentPeriodEnd,
    })
    .where(eq(subscriptions.userId, userId));

  await conn.update(users).set({ plan: state.plan }).where(eq(users.id, userId));
}
