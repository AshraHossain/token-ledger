import { sql } from 'drizzle-orm';
import { db } from '../../src/db';
import { users } from '../../src/db/schema';

export async function truncateAll(): Promise<void> {
  await db.execute(sql`truncate table usage_events, messages, conversations,
    subscriptions, processed_webhooks, users restart identity cascade`);
}

export async function createUser(
  email: string,
  createdAt = new Date('2026-01-01T00:00:00Z'),
): Promise<string> {
  const [row] = await db
    .insert(users)
    .values({ email, createdAt })
    .returning({ id: users.id });
  return row.id;
}
