import { defineConfig } from 'vitest/config';
import { config } from 'dotenv';

config({ path: '.env.local' });

// Tests truncate tables between cases. Point them at a dedicated database so
// running the suite can never wipe the data you are developing against.
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? `${process.env.DATABASE_URL}_test`;

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    fileParallelism: false,
  },
});
