import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';

type Database = ReturnType<typeof drizzle<typeof schema>>;

let instance: Database | null = null;

/**
 * Lazily initializes the Postgres/Drizzle client on first query so builds and
 * offline unit tests can import modules referencing `db` without DATABASE_URL.
 */
function getDb(): Database {
  if (!instance) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error('DATABASE_URL is not set');
    }
    instance = drizzle(postgres(connectionString, { max: 5 }), { schema });
  }
  return instance;
}

export const db: Database = new Proxy({} as Database, {
  get(_target, prop) {
    const target = getDb();
    const value = Reflect.get(target, prop, target);
    return typeof value === 'function' ? value.bind(target) : value;
  },
});
