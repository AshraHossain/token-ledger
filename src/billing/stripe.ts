import Stripe from 'stripe';

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is not set`);
  }
  return value;
}

/**
 * Billing constants.
 *
 * Overage pricing deliberately does NOT live here. The tiered Stripe price
 * is the single source of truth for what a token costs above the allowance;
 * duplicating it in code would give us two numbers to keep in step, which is
 * the same drift this subsystem exists to prevent. MODEL_RATES remains our
 * own provider-cost accounting, a separate concern.
 */
export const BILLING = {
  meterEventName: 'chat_tokens',
} as const;

/** Read lazily so tests and builds do not require live Stripe configuration. */
export function proPriceId(): string {
  return requireEnv('STRIPE_PRO_PRICE_ID');
}

export function meterId(): string {
  return requireEnv('STRIPE_METER_ID');
}

let client: Stripe | null = null;

/**
 * The Stripe client, created on first use.
 *
 * Lazy construction keeps `npm run build` and the unit suite working on a
 * machine with no Stripe credentials; only code paths that actually call
 * Stripe demand the key.
 */
export function stripe(): Stripe {
  if (!client) {
    client = new Stripe(requireEnv('STRIPE_SECRET_KEY'));
  }
  return client;
}
