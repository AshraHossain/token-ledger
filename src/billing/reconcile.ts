import { periodTokens } from './usage';
import { meterId } from './stripe';

/** The slice of the Stripe client this module needs, so tests can supply a stub. */
export interface SummaryClient {
  billing: {
    meters: {
      listEventSummaries(
        meter: string,
        params: { customer: string; start_time: number; end_time: number },
      ): Promise<{ data: Array<{ aggregated_value: number }> }>;
    };
  };
}

export interface Drift {
  customerId: string;
  localTokens: number;
  stripeTokens: number;
  /** Local minus Stripe. Positive means Stripe is missing usage we recorded. */
  differenceTokens: number;
  inSync: boolean;
}

/**
 * Compares the local ledger against Stripe's meter totals for one customer.
 *
 * This reports; it does not repair. An automatic fix would paper over the
 * bug that caused the divergence, and in a billing system the divergence is
 * the signal worth keeping.
 */
export async function reconcileCustomer(
  client: SummaryClient,
  args: { customerId: string; userId: string; start: Date; end: Date },
): Promise<Drift> {
  const localTokens = await periodTokens(args.userId, args.start, args.end);

  const summaries = await client.billing.meters.listEventSummaries(meterId(), {
    customer: args.customerId,
    start_time: Math.floor(args.start.getTime() / 1000),
    end_time: Math.floor(args.end.getTime() / 1000),
  });

  const stripeTokens = summaries.data.reduce(
    (total, entry) => total + entry.aggregated_value,
    0,
  );

  const differenceTokens = localTokens - stripeTokens;

  return {
    customerId: args.customerId,
    localTokens,
    stripeTokens,
    differenceTokens,
    inSync: differenceTokens === 0,
  };
}
