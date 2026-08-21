export const PLAN_LIMITS = {
  free: 100_000,
  pro: 2_000_000,
} as const;

export type Plan = keyof typeof PLAN_LIMITS;

/** Narrows a database string to a known plan. */
export function isPlan(value: string): value is Plan {
  return value in PLAN_LIMITS;
}

/**
 * Whether a request should be refused before contacting the provider.
 *
 * Pro users are never blocked: exceeding the included allowance meters as
 * overage rather than stopping service. Free users hard-stop at the limit,
 * which is why the comparison is `>=` — a user who has consumed exactly
 * their allowance has none left.
 */
export function isOverQuota(plan: Plan, tokensUsed: number): boolean {
  if (plan === 'pro') {
    return false;
  }
  return tokensUsed >= PLAN_LIMITS.free;
}
