import { getCustomerId, linkCustomer } from './subscription';

/** The slice of the Stripe client this module needs, so tests can supply a stub. */
export interface StripeLike {
  customers: {
    create(
      params: { email: string; metadata: Record<string, string> },
      options: { idempotencyKey: string },
    ): Promise<{ id: string }>;
  };
}

/**
 * The Stripe customer id for a user, creating one if absent.
 *
 * The idempotency key is derived from the user id, so a retried upgrade
 * cannot produce a second customer record for the same person — which
 * would split their billing history and can end in double charges.
 */
export async function ensureCustomer(
  userId: string,
  email: string,
  client: StripeLike,
): Promise<string> {
  const existing = await getCustomerId(userId);
  if (existing) {
    return existing;
  }

  const customer = await client.customers.create(
    { email, metadata: { userId } },
    { idempotencyKey: `customer:${userId}` },
  );

  await linkCustomer(userId, customer.id);
  return customer.id;
}
