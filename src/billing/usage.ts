import { and, eq, gte, lt, sql } from 'drizzle-orm';
import { db } from '../db';
import { usageEvents } from '../db/schema';
import type { ModelId } from './rates';

export interface RecordUsageInput {
  userId: string;
  requestId: string;
  model: ModelId;
  promptTokens: number;
  completionTokens: number;
  costNanos: number;
  /** Overridable only for tests; production always uses the database default. */
  createdAt?: Date;
}

/**
 * Appends one usage event.
 *
 * Returns `true` when a row was written and `false` when the `request_id`
 * was already present. Idempotency comes from the UNIQUE constraint, not
 * from a prior SELECT — a check-then-insert races when the same request is
 * retried concurrently.
 */
export async function recordUsage(input: RecordUsageInput): Promise<boolean> {
  const inserted = await db
    .insert(usageEvents)
    .values({
      userId: input.userId,
      requestId: input.requestId,
      model: input.model,
      promptTokens: input.promptTokens,
      completionTokens: input.completionTokens,
      costNanos: input.costNanos,
      ...(input.createdAt ? { createdAt: input.createdAt } : {}),
    })
    .onConflictDoNothing({ target: usageEvents.requestId })
    .returning({ id: usageEvents.id });

  return inserted.length === 1;
}

/**
 * Total tokens (prompt + completion) a user consumed in `[start, end)`.
 */
export async function periodTokens(
  userId: string,
  start: Date,
  end: Date,
): Promise<number> {
  const [row] = await db
    .select({
      total: sql<string>`coalesce(sum(${usageEvents.promptTokens} + ${usageEvents.completionTokens}), 0)`,
    })
    .from(usageEvents)
    .where(
      and(
        eq(usageEvents.userId, userId),
        gte(usageEvents.createdAt, start),
        lt(usageEvents.createdAt, end),
      ),
    );

  // Postgres returns bigint aggregates as strings to avoid precision loss in
  // drivers; the cast is deliberate, not incidental.
  return Number(row.total);
}
