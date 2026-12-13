import { eq } from 'drizzle-orm';
import { db } from '../../../db';
import { subscriptions, users } from '../../../db/schema';
import { currentPeriod } from '../../../billing/period';
import { reconcileCustomer, type Drift } from '../../../billing/reconcile';
import { syncMeterEvents } from '../../../billing/meter-sync';
import { stripe } from '../../../billing/stripe';
import { isAuthorizedCron } from './auth';

export async function GET(req: Request): Promise<Response> {
  if (!isAuthorizedCron(req.headers.get('authorization'), process.env.CRON_SECRET ?? '')) {
    return Response.json({ error: 'unauthorized' }, { status: 401 });
  }

  const client = stripe();
  const sync = await syncMeterEvents(client);

  const billable = await db
    .select({
      userId: subscriptions.userId,
      customerId: subscriptions.stripeCustomerId,
      createdAt: users.createdAt,
    })
    .from(subscriptions)
    .innerJoin(users, eq(users.id, subscriptions.userId));

  const drifts: Drift[] = [];
  let failed = 0;

  for (const row of billable) {
    const period = currentPeriod(row.createdAt, new Date());
    try {
      const drift = await reconcileCustomer(client, {
        customerId: row.customerId,
        userId: row.userId,
        start: period.start,
        end: period.end,
      });

      if (!drift.inSync) {
        console.error(
          `[reconcile] drift for ${drift.customerId}: local ${drift.localTokens}, ` +
            `Stripe ${drift.stripeTokens}, difference ${drift.differenceTokens}`,
        );
        drifts.push(drift);
      }
    } catch (error) {
      console.error(`[reconcile] failed for ${row.customerId}`, error);
      failed += 1;
    }
  }

  return Response.json({ sync, checked: billable.length, failed, drifts });
}
