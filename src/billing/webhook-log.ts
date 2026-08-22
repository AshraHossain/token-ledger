import { db } from '../db';
import { processedWebhooks } from '../db/schema';

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Runs `apply` at most once for a given Stripe event id.
 *
 * The dedupe row and the work share one transaction. If `apply` throws, the
 * insert rolls back with it, so Stripe's next retry gets a real second
 * attempt instead of finding the event already marked handled.
 *
 * Returns true when this call did the work.
 */
export async function claimWebhookEvent(
  eventId: string,
  apply: (tx: Transaction) => Promise<void>,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const claimed = await tx
      .insert(processedWebhooks)
      .values({ stripeEventId: eventId })
      .onConflictDoNothing({ target: processedWebhooks.stripeEventId })
      .returning({ id: processedWebhooks.stripeEventId });

    if (claimed.length === 0) {
      return false;
    }

    await apply(tx);
    return true;
  });
}
