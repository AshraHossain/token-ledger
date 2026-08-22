import { auth } from '../../../auth';
import { currentPeriod } from '../../../billing/period';
import { PLAN_LIMITS } from '../../../billing/quota';
import { periodTokens } from '../../../billing/usage';
import { getUserById } from '../../../lib/user';

export async function GET(): Promise<Response> {
  const session = await auth();
  if (!session?.user?.id) {
    return Response.json({ error: 'unauthorized' }, { status: 401 });
  }

  const user = await getUserById(session.user.id);
  if (!user) {
    return Response.json({ error: 'unauthorized' }, { status: 401 });
  }

  const period = currentPeriod(user.createdAt, new Date());
  const used = await periodTokens(user.id, period.start, period.end);

  return Response.json({
    used,
    limit: PLAN_LIMITS[user.plan],
    periodEnd: period.end.toISOString(),
  });
}
