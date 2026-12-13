export type ProviderId = 'github' | 'dev';

/**
 * Which sign-in providers are available in a given environment.
 *
 * Fails closed: only an explicit `NODE_ENV=development` enables the
 * password-free credentials provider, so an unset, staging, or misspelled
 * environment never opens password-free sign-in.
 */
export function providerIdsFor(nodeEnv: string | undefined): ProviderId[] {
  return nodeEnv === 'development' ? ['github', 'dev'] : ['github'];
}

export function isDevAuthEnabled(nodeEnv: string | undefined): boolean {
  return providerIdsFor(nodeEnv).includes('dev');
}

/**
 * Maps a GitHub OAuth sign-in onto an application `users` row so `created_at`
 * (the billing period anchor) exists and `user.id` carries the DB UUID.
 */
export async function syncGitHubUser(
  user: { id?: string; email?: string | null },
  provider: string | undefined,
  findOrCreate: (email: string) => Promise<{ id: string }>,
): Promise<boolean> {
  if (provider !== 'github') return true;
  if (!user.email) {
    // A GitHub account with no email cannot be billed or identified.
    return false;
  }

  const appUser = await findOrCreate(user.email);
  user.id = appUser.id;
  return true;
}
