import Stripe from 'stripe';

export const TEST_WEBHOOK_SECRET = 'whsec_test_secret';

/**
 * Builds a signed webhook request exactly as Stripe would send it, using the
 * SDK's own signing helper. No network access and no Stripe account needed.
 */
export function signedWebhookRequest(
  event: Record<string, unknown>,
  secret: string = TEST_WEBHOOK_SECRET,
): Request {
  const payload = JSON.stringify(event);
  const signature = Stripe.webhooks.generateTestHeaderString({ payload, secret });

  return new Request('http://localhost/api/stripe/webhook', {
    method: 'POST',
    headers: { 'stripe-signature': signature, 'content-type': 'application/json' },
    body: payload,
  });
}

export function subscriptionEvent(
  type: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: `evt_${Math.abs(hash(type + JSON.stringify(overrides)))}`,
    object: 'event',
    type,
    data: {
      object: {
        id: 'sub_123',
        object: 'subscription',
        customer: 'cus_123',
        status: 'active',
        current_period_start: 1755734400,
        current_period_end: 1758412800,
        ...overrides,
      },
    },
  };
}

function hash(value: string): number {
  let h = 0;
  for (let i = 0; i < value.length; i += 1) {
    h = (h << 5) - h + value.charCodeAt(i);
    h |= 0;
  }
  return h;
}
