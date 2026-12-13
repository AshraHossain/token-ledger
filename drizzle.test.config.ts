import { config } from 'dotenv';
import { defineConfig } from 'drizzle-kit';

config({ path: '.env.local' });

// Mirrors drizzle.config.ts but targets the test database.
const testUrl =
  process.env.TEST_DATABASE_URL ??
  (process.env.DATABASE_URL ? `${process.env.DATABASE_URL}_test` : '');

export default defineConfig({
  schema: './src/db/schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  dbCredentials: {
    url: testUrl,
  },
});
