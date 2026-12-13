import { asc, eq, isNull, sql } from 'drizzle-orm';
import { db } from '../db';
import { subscriptions, usageEvents } from '../db/schema';
import { BILLING } from './stripe';

/** The slice of the Stripe client this module needs, so tests can supply a stub. */
export interface MeterClient {
  billing: {
    meterEvents: {
      create(
        params: {
          event_name: string;
          payload: { stripe_customer_id: string; value: string };
          timestamp?: number;
        },
        options: { idempotencyKey: string },
      ): Promise<{ identifier?: string }>;
    };
  };
}

export interface SyncResult {
  synced: number;
  skipped: number;
  failed: number;
}

/**
 * Pushes unsynced ledger rows to the Stripe Billing Meter.
 *
 * Order matters: Stripe is called first and `synced_at` is stamped only
 * after it confirms. Stamping first would mean a transient Stripe outage
 * silently discarded revenue with no record that it happened.
 *
 * The Stripe idempotency key is the `request_id`, so a row retried after an
 * ambiguous failure is recognised by Stripe as the same event rather than
 * billed twice.
 */
export async function syncMeterEvents(
  client: MeterClient,
  limit = 500,
): Promise<SyncResult> {
  const pending = await db
    .select({
      id: usageEvents.id,
      requestId: usageEvents.requestId,
      promptTokens: usageEvents.promptTokens,
      completionTokens: usageEvents.completionTokens,
      createdAt: usageEvents.createdAt,
      customerId: subscriptions.stripeCustomerId,
    })
    .from(usageEvents)
    .leftJoin(subscriptions, eq(subscriptions.userId, usageEvents.userId))
    .where(isNull(usageEvents.syncedAt))
    .orderBy(sql`${subscriptions.stripeCustomerId} is null`, asc(usageEvents.createdAt))
    .limit(limit);

  const result: SyncResult = { synced: 0, skipped: 0, failed: 0 };

  for (const row of pending) {
    if (!row.customerId) {
      // A free user who never opened Checkout has no Stripe customer. Their
      // usage stays in the ledger and syncs if they later upgrade.
      result.skipped += 1;
      continue;
    }

    const tokens = row.promptTokens + row.completionTokens;

    try {
      const event = await client.billing.meterEvents.create(
        {
          event_name: BILLING.meterEventName,
          payload: {
            stripe_customer_id: row.customerId,
            value: String(tokens),
          },
          timestamp: Math.floor(row.createdAt.getTime() / 1000),
        },
        { idempotencyKey: `meter:${row.requestId}` },
      );

      await db
        .update(usageEvents)
        .set({ syncedAt: new Date(), stripeMeterEventId: event.identifier ?? null })
        .where(eq(usageEvents.id, row.id));

      result.synced += 1;
    } catch (error) {
      console.error(`[meter-sync] failed for request ${row.requestId}`, error);
      result.failed += 1;
    }
  }

  return result;
}
