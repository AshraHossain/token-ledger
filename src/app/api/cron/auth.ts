import { timingSafeEqual } from 'node:crypto';

/**
 * Whether a request carries the configured cron bearer token.
 *
 * Compared in constant time. The endpoint triggers billing work, so a
 * timing oracle on the secret is worth closing even though the window is
 * small.
 */
export function isAuthorizedCron(header: string | null, secret: string): boolean {
  if (!header || !secret) return false;
  if (!header.startsWith('Bearer ')) return false;

  const provided = Buffer.from(header.slice('Bearer '.length));
  const expected = Buffer.from(secret);

  if (provided.length !== expected.length) return false;
  return timingSafeEqual(provided, expected);
}
