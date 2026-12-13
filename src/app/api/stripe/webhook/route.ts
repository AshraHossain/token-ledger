import type Stripe from 'stripe';
import { requireEnv, stripe } from '../../../../billing/stripe';
import { handleStripeEvent } from '../../../../billing/webhook-handlers';

export async function POST(req: Request): Promise<Response> {
  const signature = req.headers.get('stripe-signature');
  if (!signature) {
    return Response.json({ error: 'missing_signature' }, { status: 400 });
  }

  // The raw body is required for signature verification, so it is read as
  // text and never parsed before the signature is proven valid.
  const raw = await req.text();

  let webhookSecret: string;
  let client: Stripe;
  try {
    webhookSecret = requireEnv('STRIPE_WEBHOOK_SECRET');
    client = stripe();
  } catch (error) {
    console.error('[stripe] webhook configuration error', error);
    return Response.json({ error: 'webhook_misconfigured' }, { status: 500 });
  }

  let event: Stripe.Event;
  try {
    event = await client.webhooks.constructEventAsync(raw, signature, webhookSecret);
  } catch (error) {
    console.error('[stripe] signature verification failed', error);
    return Response.json({ error: 'invalid_signature' }, { status: 400 });
  }

  try {
    await handleStripeEvent(event);
  } catch (error) {
    // A 500 tells Stripe to retry. The dedupe claim rolled back with the
    // failure, so the retry gets a real second attempt.
    console.error(`[stripe] handler failed for ${event.type} ${event.id}`, error);
    return Response.json({ error: 'handler_failed' }, { status: 500 });
  }

  return Response.json({ received: true });
}
