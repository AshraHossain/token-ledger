import { redirect } from 'next/navigation';
import { auth } from '../auth';
import { currentPeriod } from '../billing/period';
import { PLAN_LIMITS } from '../billing/quota';
import { periodTokens } from '../billing/usage';
import { getUserById } from '../lib/user';
import { ChatClient } from './chat-client';

/**
 * Loads the current period's usage on the server so the first paint already
 * shows the real number. The client only refetches after a completed
 * message, which keeps state changes in event handlers rather than effects.
 */
export default async function Page() {
  const session = await auth();
  if (!session?.user?.id) redirect('/signin');

  const user = await getUserById(session.user.id);
  if (!user) redirect('/signin');

  const period = currentPeriod(user.createdAt, new Date());
  const used = await periodTokens(user.id, period.start, period.end);

  return (
    <ChatClient
      initialUsage={{
        used,
        limit: PLAN_LIMITS[user.plan],
        periodEnd: period.end.toISOString(),
      }}
    />
  );
}
