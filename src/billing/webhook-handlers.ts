import type Stripe from 'stripe';
import { applySubscriptionState } from './subscription';
import { claimWebhookEvent } from './webhook-log';
import type { Plan } from './quota';

/**
 * The plan a Stripe subscription status entitles the user to.
 *
 * `past_due` stays on pro on purpose: Stripe retries a failed payment for
 * days, and cutting off a paying customer at the first decline costs more
 * in churn than the disputed usage is worth. `unpaid` — which Stripe sets
 * only after retries are exhausted — drops to free.
 */
export function planForStatus(status: string): Plan {
  return status === 'active' || status === 'trialing' || status === 'past_due' ? 'pro' : 'free';
}

function toDate(seconds: number | null | undefined): Date | null {
  return typeof seconds === 'number' ? new Date(seconds * 1000) : null;
}

export async function handleStripeEvent(event: Stripe.Event): Promise<void> {
  await claimWebhookEvent(event.id, async (tx) => {
    switch (event.type) {
      case 'customer.subscription.created':
      case 'customer.subscription.updated':
      case 'customer.subscription.deleted': {
        const subscription = event.data.object as Stripe.Subscription & {
          current_period_start?: number;
          current_period_end?: number;
        };
        const status =
          event.type === 'customer.subscription.deleted' ? 'canceled' : subscription.status;

        await applySubscriptionState(
          {
            stripeCustomerId: String(subscription.customer),
            stripeSubscriptionId: subscription.id,
            status,
            plan: planForStatus(status),
            currentPeriodStart: toDate(subscription.current_period_start),
            currentPeriodEnd: toDate(subscription.current_period_end),
          },
          tx,
        );
        break;
      }

      case 'checkout.session.completed': {
        const session = event.data.object as Stripe.Checkout.Session;
        if (!session.customer || !session.subscription) break;

        await applySubscriptionState(
          {
            stripeCustomerId: String(session.customer),
            stripeSubscriptionId: String(session.subscription),
            status: 'active',
            plan: 'pro',
            currentPeriodStart: null,
            currentPeriodEnd: null,
          },
          tx,
        );
        break;
      }

      default:
        // Acknowledged without action. Returning non-2xx would make Stripe
        // retry an event we will never handle.
        break;
    }
  });
}
