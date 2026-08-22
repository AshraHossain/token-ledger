import { auth } from '../../../../auth';
import { getCustomerId } from '../../../../billing/subscription';
import { requireEnv, stripe } from '../../../../billing/stripe';

export async function POST(): Promise<Response> {
  const session = await auth();
  if (!session?.user?.id) {
    return Response.json({ error: 'unauthorized' }, { status: 401 });
  }

  const customerId = await getCustomerId(session.user.id);
  if (!customerId) {
    return Response.json({ error: 'no_customer' }, { status: 409 });
  }

  const portal = await stripe().billingPortal.sessions.create({
    customer: customerId,
    return_url: requireEnv('APP_URL'),
  });

  return Response.json({ url: portal.url });
}
