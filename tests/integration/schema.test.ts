import { describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { db } from '../../src/db';

async function columnsOf(table: string): Promise<string[]> {
  const rows = await db.execute(
    sql`select column_name from information_schema.columns where table_name = ${table}`,
  );
  return rows.map((r) => r.column_name as string).sort();
}

describe('schema', () => {
  it('creates the usage_events table with billing columns', async () => {
    expect(await columnsOf('usage_events')).toEqual([
      'completion_tokens',
      'cost_nanos',
      'created_at',
      'id',
      'model',
      'prompt_tokens',
      'request_id',
      'stripe_meter_event_id',
      'synced_at',
      'user_id',
    ]);
  });

  it('enforces uniqueness on request_id', async () => {
    const rows = await db.execute(sql`
      select indexdef from pg_indexes
      where tablename = 'usage_events' and indexdef ilike '%unique%request_id%'
    `);
    expect(rows.length).toBeGreaterThan(0);
  });
});
