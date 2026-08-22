import { eq } from 'drizzle-orm';
import { db } from '../db';
import { users } from '../db/schema';
import { isPlan, type Plan } from '../billing/quota';

export interface AppUser {
  id: string;
  email: string;
  plan: Plan;
  createdAt: Date;
}

function toAppUser(row: typeof users.$inferSelect): AppUser {
  if (!isPlan(row.plan)) {
    throw new Error(`User ${row.id} has an unrecognised plan: ${row.plan}`);
  }
  return { id: row.id, email: row.email, plan: row.plan, createdAt: row.createdAt };
}

/**
 * Returns the user with this email, creating one if absent.
 *
 * The insert is upsert-shaped rather than select-then-insert so two
 * simultaneous first sign-ins cannot both decide the user is new.
 */
export async function findOrCreateUser(email: string): Promise<AppUser> {
  const [row] = await db
    .insert(users)
    .values({ email })
    .onConflictDoUpdate({ target: users.email, set: { email } })
    .returning();

  return toAppUser(row);
}

export async function getUserById(id: string): Promise<AppUser | null> {
  const [row] = await db.select().from(users).where(eq(users.id, id)).limit(1);
  return row ? toAppUser(row) : null;
}
