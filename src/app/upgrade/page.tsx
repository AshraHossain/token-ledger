import { redirect } from 'next/navigation';
import { auth } from '../../auth';
import { PLAN_LIMITS } from '../../billing/quota';
import { getUserById } from '../../lib/user';
import { UpgradeButton } from './upgrade-button';

export default async function UpgradePage() {
  const session = await auth();
  if (!session?.user?.id) redirect('/signin');

  const user = await getUserById(session.user.id);
  if (!user) redirect('/signin');

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-6 p-6">
      <div>
        <h1 className="text-2xl font-semibold">Pro</h1>
        <p className="mt-1 text-neutral-500">
          $9 per month, {PLAN_LIMITS.pro.toLocaleString()} tokens included, then $2.00 per
          million.
        </p>
      </div>

      {user.plan === 'pro' ? (
        <p className="rounded bg-neutral-100 px-3 py-2 text-sm">
          You are already on Pro. Manage billing from the customer portal.
        </p>
      ) : (
        <UpgradeButton />
      )}
    </main>
  );
}
