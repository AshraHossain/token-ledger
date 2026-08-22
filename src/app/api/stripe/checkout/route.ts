import { auth } from '../../../../auth';
import { ensureCustomer } from '../../../../billing/customer';
import { proPriceId, requireEnv, stripe } from '../../../../billing/stripe';
import { getUserById } from '../../../../lib/user';

export async function POST(): Promise<Response> {
  const session = await auth();
  if (!session?.user?.id) {
    return Response.json({ error: 'unauthorized' }, { status: 401 });
  }

  const user = await getUserById(session.user.id);
  if (!user) {
    return Response.json({ error: 'unauthorized' }, { status: 401 });
  }

  if (user.plan === 'pro') {
    return Response.json({ error: 'already_subscribed' }, { status: 409 });
  }

  const client = stripe();
  const customerId = await ensureCustomer(user.id, user.email, client);
  const appUrl = requireEnv('APP_URL');

  const checkout = await client.checkout.sessions.create(
    {
      mode: 'subscription',
      customer: customerId,
      line_items: [
        { price: proPriceId(), quantity: 1 },
        { price: requireEnv('STRIPE_OVERAGE_PRICE_ID') },
      ],
      success_url: `${appUrl}/?upgraded=1`,
      cancel_url: `${appUrl}/upgrade`,
    },
    { idempotencyKey: `checkout:${user.id}:${proPriceId()}` },
  );

  if (!checkout.url) {
    return Response.json({ error: 'checkout_unavailable' }, { status: 502 });
  }

  return Response.json({ url: checkout.url });
}
