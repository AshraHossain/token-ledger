import { describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { db } from '../../src/db';

describe('database connection', () => {
  it('executes a trivial query', async () => {
    const rows = await db.execute(sql`select 1 as one`);
    expect(rows[0].one).toBe(1);
  });
});
