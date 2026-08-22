# Foundation & Usage Ledger Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A working authenticated chat app backed by `deepseek-v4-pro-free` via Nara Router, where every completed request writes exactly one append-only usage row and free users are blocked at `402` before any provider call once they exceed 100,000 tokens.

**Architecture:** Next.js 16 App Router monolith. Pure functions for all money and period arithmetic (unit-tested, no I/O), a thin Drizzle-backed repository for the usage ledger (integration-tested against real Postgres), and a single streaming chat route that composes them. Idempotency comes from a `UNIQUE` constraint on `request_id`, not application logic.

**Tech Stack:** Next.js 16.3, TypeScript, Drizzle ORM 0.45 + `postgres` 3.4, `next-auth` 5.0.0-beta.32, AI SDK 7.0 + `@ai-sdk/openai-compatible` 3.0, Vitest 4.1, local Postgres 16.

**Spec:** `docs/superpowers/specs/2026-08-20-ai-chat-saas-design.md`

## Global Constraints

- **Money is integer nano-dollars (1e-9 USD).** No floats in any cost calculation, ever.
- **Token counts come from the provider.** Read `totalUsage.inputTokens` / `totalUsage.outputTokens`. Never estimate with a local tokenizer.
- **If either token count is `undefined`, write no usage row and log an error.** Never bill a guess.
- **`usage_events` is append-only.** No `UPDATE` except stamping `stripe_meter_event_id` / `synced_at` (Plan 2).
- **Quota is enforced pre-flight**, before any provider call. Per-request overage is bounded by `maxOutputTokens`.
- **Model ID:** `deepseek-v4-pro-free`. Rates: input 400 nanos/token, output 1190, cache 10.
- **Plan limits:** free 100,000 tokens/period; pro 2,000,000 (pro never blocks — it meters in Plan 2).
- **Package manager is `npm`.** pnpm is not installed on this machine.
- **All timestamps are `timestamptz`, all date math in UTC.**

## Scope

This plan delivers everything except Stripe. On completion you have a chat app that meters correctly and enforces free-tier quota. Billing — Checkout, webhooks, meter sync, reconciliation — is Plan 2, written after this plan lands.

## File Structure

| File | Responsibility |
|---|---|
| `drizzle.config.ts` | Migration config |
| `src/db/schema.ts` | Table definitions only |
| `src/db/index.ts` | Connection singleton |
| `src/billing/rates.ts` | Model rates + `costNanos` — pure |
| `src/billing/period.ts` | Billing period boundaries — pure |
| `src/billing/quota.ts` | Plan limits + `isOverQuota` — pure |
| `src/billing/usage.ts` | Ledger repository: `recordUsage`, `periodTokens` |
| `src/lib/nara.ts` | Nara provider config |
| `src/auth.ts` | next-auth config, dev credentials provider |
| `src/app/api/chat/route.ts` | Streaming chat endpoint, composes the above |
| `src/app/page.tsx` | Chat UI |
| `tests/unit/*.test.ts` | Pure-function tests |
| `tests/integration/usage.test.ts` | Ledger tests against real Postgres |

The three pure modules are separated from the repository deliberately: money arithmetic must be testable without a database, and a reviewer should be able to read `rates.ts` in full without scrolling.

---

### Task 1: Project scaffold, database connection, test runner

**Files:**
- Create: `package.json`, `tsconfig.json`, `next.config.ts`, `vitest.config.ts`, `.env.local`, `.env.example`, `src/db/index.ts`
- Test: `tests/integration/db.test.ts`

**Interfaces:**
- Consumes: nothing
- Produces: `db` — a Drizzle client exported from `src/db/index.ts`, typed `PostgresJsDatabase<typeof schema>`

- [ ] **Step 1: Scaffold the Next.js app**

Run from `~/Repos/ai-chat-saas`:

```bash
npx create-next-app@16 . --typescript --app --tailwind --eslint --src-dir --no-import-alias --use-npm
```

Answer "yes" to overwriting existing files if prompted — the only existing files are `docs/` and `.gitignore`, which the generator leaves alone.

- [ ] **Step 2: Install runtime and dev dependencies**

```bash
npm i drizzle-orm@0.45 postgres@3.4 ai@7 @ai-sdk/openai-compatible@3 next-auth@5.0.0-beta.32 zod@3
npm i -D drizzle-kit@0.31 vitest@4 dotenv@17 tsx@4
```

- [ ] **Step 3: Create the development database**

```bash
createdb ai_chat_saas
psql -d ai_chat_saas -c 'select 1'
```

Expected: a table with one row containing `1`. If `createdb` reports the database already exists, that is fine — continue.

- [ ] **Step 4: Write environment files**

`.env.example` (committed):

```
DATABASE_URL=postgres://localhost:5432/ai_chat_saas
AUTH_SECRET=replace-me
NARA_API_KEY=replace-me
NARA_BASE_URL=https://api.nararouter.com/v1
```

`.env.local` (never committed — `.gitignore` already excludes `.env*`):

```bash
cat > .env.local <<EOF
DATABASE_URL=postgres://$(whoami)@localhost:5432/ai_chat_saas
AUTH_SECRET=$(openssl rand -base64 32)
NARA_API_KEY=PASTE_YOUR_NARA_KEY_HERE
NARA_BASE_URL=https://api.nararouter.com/v1
EOF
```

**Manual step for the project owner:** replace `PASTE_YOUR_NARA_KEY_HERE` with the key from the Nara Router dashboard → API keys, and confirm `NARA_BASE_URL` matches the base URL shown on that page. Tasks 1–7 do not need these values; Task 8 does.

- [ ] **Step 5: Configure Vitest**

`vitest.config.ts`:

```ts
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
```

Name the file `vitest.config.mts`. With a CommonJS `package.json`, a `.ts` config makes Vite warn about ESM-in-CJS.

`fileParallelism` is off because integration tests share one database and truncate tables between runs. The suite runs against `ai_chat_saas_test`, created and migrated alongside the development database:

```bash
createdb ai_chat_saas_test
npm run db:migrate:test
```

Add to `package.json` scripts:

```json
"test": "vitest run",
"test:watch": "vitest",
"db:generate": "drizzle-kit generate",
"db:migrate": "drizzle-kit migrate"
```

- [ ] **Step 6: Write the failing connection test**

`tests/integration/db.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { db } from '../../src/db';

describe('database connection', () => {
  it('executes a trivial query', async () => {
    const rows = await db.execute(sql`select 1 as one`);
    expect(rows[0].one).toBe(1);
  });
});
```

- [ ] **Step 7: Run the test to verify it fails**

Run: `npm test -- tests/integration/db.test.ts`
Expected: FAIL — cannot resolve `../../src/db`.

- [ ] **Step 8: Write the connection module**

`src/db/index.ts`:

```ts
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error('DATABASE_URL is not set');
}

const client = postgres(connectionString, { max: 5 });

export const db = drizzle(client, { schema });
```

Create an empty `src/db/schema.ts` containing only `export {};` for now — Task 2 fills it.

- [ ] **Step 9: Run the test to verify it passes**

Run: `npm test -- tests/integration/db.test.ts`
Expected: PASS

- [ ] **Step 10: Commit**

```bash
git add -A
git commit -m "feat: scaffold Next.js app with Drizzle and Vitest

Local Postgres for development. Connection module throws on missing
DATABASE_URL rather than failing later with an opaque driver error."
```

---

### Task 2: Database schema and migration

**Files:**
- Modify: `src/db/schema.ts`
- Create: `drizzle.config.ts`
- Test: `tests/integration/schema.test.ts`

**Interfaces:**
- Consumes: `db` from Task 1
- Produces: `users`, `conversations`, `messages`, `usageEvents`, `subscriptions`, `processedWebhooks` — Drizzle table objects. Column accessors used by later tasks: `usageEvents.requestId`, `usageEvents.userId`, `usageEvents.promptTokens`, `usageEvents.completionTokens`, `usageEvents.costNanos`, `usageEvents.createdAt`, `users.id`, `users.email`, `users.createdAt`, `users.plan`.

- [ ] **Step 1: Write the failing schema test**

`tests/integration/schema.test.ts`:

```ts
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
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -- tests/integration/schema.test.ts`
Expected: FAIL — first test returns `[]` because the table does not exist.

- [ ] **Step 3: Write the schema**

`src/db/schema.ts`:

```ts
import {
  bigint,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull().unique(),
  plan: text('plan').notNull().default('free'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const conversations = pgTable('conversations', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  title: text('title').notNull().default('New conversation'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const messages = pgTable('messages', {
  id: uuid('id').primaryKey().defaultRandom(),
  conversationId: uuid('conversation_id')
    .notNull()
    .references(() => conversations.id, { onDelete: 'cascade' }),
  role: text('role').notNull(),
  content: text('content').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const usageEvents = pgTable(
  'usage_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    requestId: text('request_id').notNull(),
    model: text('model').notNull(),
    promptTokens: integer('prompt_tokens').notNull(),
    completionTokens: integer('completion_tokens').notNull(),
    costNanos: bigint('cost_nanos', { mode: 'number' }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    stripeMeterEventId: text('stripe_meter_event_id'),
    syncedAt: timestamp('synced_at', { withTimezone: true }),
  },
  (t) => [uniqueIndex('usage_events_request_id_key').on(t.requestId)],
);

export const subscriptions = pgTable('subscriptions', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  stripeCustomerId: text('stripe_customer_id').notNull(),
  stripeSubscriptionId: text('stripe_subscription_id'),
  plan: text('plan').notNull().default('free'),
  status: text('status').notNull().default('inactive'),
  currentPeriodStart: timestamp('current_period_start', { withTimezone: true }),
  currentPeriodEnd: timestamp('current_period_end', { withTimezone: true }),
});

export const processedWebhooks = pgTable('processed_webhooks', {
  stripeEventId: text('stripe_event_id').primaryKey(),
  processedAt: timestamp('processed_at', { withTimezone: true }).notNull().defaultNow(),
});
```

`cost_nanos` uses `mode: 'number'`. JavaScript integers are exact to 2^53, which is roughly $9,000,000 expressed in nanos — far beyond anything this app will record. If that ever stops being true, switch to `mode: 'bigint'`.

- [ ] **Step 4: Write the Drizzle config**

`drizzle.config.ts`:

```ts
import { config } from 'dotenv';
import { defineConfig } from 'drizzle-kit';

config({ path: '.env.local' });

export default defineConfig({
  schema: './src/db/schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  dbCredentials: { url: process.env.DATABASE_URL! },
});
```

- [ ] **Step 5: Generate and apply the migration**

```bash
npm run db:generate
npm run db:migrate
```

Expected: a new SQL file under `drizzle/`, then migration applied without error.

- [ ] **Step 6: Run the test to verify it passes**

Run: `npm test -- tests/integration/schema.test.ts`
Expected: PASS, both tests.

- [ ] **Step 7: Commit**

```bash
git add -A
git commit -m "feat: add database schema and initial migration

usage_events carries a UNIQUE constraint on request_id — idempotency is
enforced by the database, not by application-level check-then-insert,
which races under concurrent retries."
```

---

### Task 3: Model rates and cost calculation

**Files:**
- Create: `src/billing/rates.ts`
- Test: `tests/unit/rates.test.ts`

**Interfaces:**
- Consumes: nothing
- Produces:
  - `type ModelId = 'deepseek-v4-pro-free'`
  - `MODEL_RATES: Record<ModelId, Rate>` where `Rate = { inputNanosPerToken: number; outputNanosPerToken: number; cacheNanosPerToken: number }`
  - `costNanos(model: ModelId, inputTokens: number, outputTokens: number): number`

- [ ] **Step 1: Write the failing test**

`tests/unit/rates.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { costNanos, MODEL_RATES } from '../../src/billing/rates';

const MODEL = 'deepseek-v4-pro-free';

describe('costNanos', () => {
  it('is zero for zero tokens', () => {
    expect(costNanos(MODEL, 0, 0)).toBe(0);
  });

  it('charges one million input tokens at forty cents', () => {
    // 400 nanos/token * 1e6 tokens = 4e8 nanos = $0.40
    expect(costNanos(MODEL, 1_000_000, 0)).toBe(400_000_000);
  });

  it('charges one million output tokens at $1.19', () => {
    expect(costNanos(MODEL, 0, 1_000_000)).toBe(1_190_000_000);
  });

  it('sums input and output', () => {
    expect(costNanos(MODEL, 1_000, 500)).toBe(1_000 * 400 + 500 * 1190);
  });

  it('returns an integer for awkward token counts', () => {
    const result = costNanos(MODEL, 7, 13);
    expect(Number.isInteger(result)).toBe(true);
    expect(result).toBe(7 * 400 + 13 * 1190);
  });

  it('rejects negative token counts', () => {
    expect(() => costNanos(MODEL, -1, 0)).toThrow(/non-negative/);
  });

  it('rejects fractional token counts', () => {
    expect(() => costNanos(MODEL, 1.5, 0)).toThrow(/integer/);
  });

  it('rejects an unknown model', () => {
    // @ts-expect-error deliberately passing an unknown model at runtime
    expect(() => costNanos('gpt-nonexistent', 1, 1)).toThrow(/Unknown model/);
  });
});

describe('MODEL_RATES', () => {
  it('publishes whole-number nano rates for every model', () => {
    for (const rate of Object.values(MODEL_RATES)) {
      expect(Number.isInteger(rate.inputNanosPerToken)).toBe(true);
      expect(Number.isInteger(rate.outputNanosPerToken)).toBe(true);
      expect(Number.isInteger(rate.cacheNanosPerToken)).toBe(true);
    }
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -- tests/unit/rates.test.ts`
Expected: FAIL — cannot resolve `../../src/billing/rates`.

- [ ] **Step 3: Write the implementation**

`src/billing/rates.ts`:

```ts
export type ModelId = 'deepseek-v4-pro-free';

export interface Rate {
  /** Nano-dollars (1e-9 USD) per input token. */
  inputNanosPerToken: number;
  /** Nano-dollars per output token. */
  outputNanosPerToken: number;
  /** Nano-dollars per cached input token. Recorded now, applied in a later revision. */
  cacheNanosPerToken: number;
}

/**
 * Rates published by Nara Router, converted from $/1M tokens to nano-dollars
 * per token: $0.40/1M => 400 nanos/token.
 *
 * These live in code rather than the database because they change rarely and
 * a code change gives us review and version history at no cost.
 */
export const MODEL_RATES: Record<ModelId, Rate> = {
  'deepseek-v4-pro-free': {
    inputNanosPerToken: 400,
    outputNanosPerToken: 1190,
    cacheNanosPerToken: 10,
  },
};

function assertTokenCount(value: number, label: string): void {
  if (!Number.isInteger(value)) {
    throw new Error(`${label} must be an integer, received ${value}`);
  }
  if (value < 0) {
    throw new Error(`${label} must be non-negative, received ${value}`);
  }
}

/**
 * Cost of one request in integer nano-dollars.
 *
 * Nano-dollars, not micro: at $0.40/1M an input token costs 0.4 micro-dollars,
 * which is fractional and would reintroduce rounding drift. In nanos every
 * per-token rate is a whole number, so totals are exact.
 */
export function costNanos(
  model: ModelId,
  inputTokens: number,
  outputTokens: number,
): number {
  const rate = MODEL_RATES[model];
  if (!rate) {
    throw new Error(`Unknown model: ${model}`);
  }
  assertTokenCount(inputTokens, 'inputTokens');
  assertTokenCount(outputTokens, 'outputTokens');

  return inputTokens * rate.inputNanosPerToken + outputTokens * rate.outputNanosPerToken;
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npm test -- tests/unit/rates.test.ts`
Expected: PASS, nine tests.

- [ ] **Step 5: Commit**

```bash
git add src/billing/rates.ts tests/unit/rates.test.ts
git commit -m "feat: add model rates and integer cost calculation

Costs are integer nano-dollars. Micro-dollars would make a single input
token cost 0.4 units, forcing fractions into every total."
```

---

### Task 4: Billing period boundaries

**Files:**
- Create: `src/billing/period.ts`
- Test: `tests/unit/period.test.ts`

**Interfaces:**
- Consumes: nothing
- Produces: `currentPeriod(anchor: Date, now: Date): { start: Date; end: Date }` — half-open interval `[start, end)`

- [ ] **Step 1: Write the failing test**

`tests/unit/period.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { currentPeriod } from '../../src/billing/period';

const utc = (iso: string) => new Date(iso);

describe('currentPeriod', () => {
  it('returns the period containing now for a mid-month anchor', () => {
    const { start, end } = currentPeriod(utc('2026-01-15T10:00:00Z'), utc('2026-01-20T00:00:00Z'));
    expect(start.toISOString()).toBe('2026-01-15T10:00:00.000Z');
    expect(end.toISOString()).toBe('2026-02-15T10:00:00.000Z');
  });

  it('rolls into the next period once the anchor day passes', () => {
    const { start, end } = currentPeriod(utc('2026-01-15T10:00:00Z'), utc('2026-02-20T00:00:00Z'));
    expect(start.toISOString()).toBe('2026-02-15T10:00:00.000Z');
    expect(end.toISOString()).toBe('2026-03-15T10:00:00.000Z');
  });

  it('clamps a 31st anchor to the last day of a short month', () => {
    const { start, end } = currentPeriod(utc('2026-01-31T00:00:00Z'), utc('2026-03-01T00:00:00Z'));
    expect(start.toISOString()).toBe('2026-02-28T00:00:00.000Z');
    expect(end.toISOString()).toBe('2026-03-31T00:00:00.000Z');
  });

  it('treats the clamped boundary day as the start of the new period', () => {
    const { start } = currentPeriod(utc('2026-01-31T00:00:00Z'), utc('2026-02-28T00:00:00Z'));
    expect(start.toISOString()).toBe('2026-02-28T00:00:00.000Z');
  });

  it('stays in the prior period the day before a clamped boundary', () => {
    const { start, end } = currentPeriod(utc('2026-01-31T00:00:00Z'), utc('2026-02-27T00:00:00Z'));
    expect(start.toISOString()).toBe('2026-01-31T00:00:00.000Z');
    expect(end.toISOString()).toBe('2026-02-28T00:00:00.000Z');
  });

  it('does not lose a 31st anchor after passing through a short month', () => {
    // February clamped to the 28th; March must return to the 31st.
    const { start, end } = currentPeriod(utc('2026-01-31T00:00:00Z'), utc('2026-04-15T00:00:00Z'));
    expect(start.toISOString()).toBe('2026-03-31T00:00:00.000Z');
    expect(end.toISOString()).toBe('2026-04-30T00:00:00.000Z');
  });

  it('handles a leap-year February', () => {
    const { start } = currentPeriod(utc('2024-01-31T00:00:00Z'), utc('2024-02-29T12:00:00Z'));
    expect(start.toISOString()).toBe('2024-02-29T00:00:00.000Z');
  });

  it('returns the first period when now equals the anchor', () => {
    const { start, end } = currentPeriod(utc('2026-01-15T10:00:00Z'), utc('2026-01-15T10:00:00Z'));
    expect(start.toISOString()).toBe('2026-01-15T10:00:00.000Z');
    expect(end.toISOString()).toBe('2026-02-15T10:00:00.000Z');
  });

  it('rejects a now that precedes the anchor', () => {
    expect(() =>
      currentPeriod(utc('2026-01-15T00:00:00Z'), utc('2026-01-14T00:00:00Z')),
    ).toThrow(/precedes/);
  });
});
```

The sixth test is the one that matters most: a naive implementation that advances month-by-month from the previous clamped value permanently loses the 31st after one short month.

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -- tests/unit/period.test.ts`
Expected: FAIL — cannot resolve `../../src/billing/period`.

- [ ] **Step 3: Write the implementation**

`src/billing/period.ts`:

```ts
function daysInMonth(year: number, month: number): number {
  // Day 0 of the following month is the last day of this one.
  return new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
}

/**
 * The anchor date advanced by `months`, clamping the day-of-month to the
 * length of the target month.
 *
 * Always computed from the original anchor rather than from the previous
 * period's start, so a 31st anchor clamped to Feb 28 returns to the 31st in
 * March instead of being permanently lost.
 */
function addMonthsClamped(anchor: Date, months: number): Date {
  const year = anchor.getUTCFullYear();
  const month = anchor.getUTCMonth() + months;
  const target = new Date(Date.UTC(year, month, 1));
  const day = Math.min(
    anchor.getUTCDate(),
    daysInMonth(target.getUTCFullYear(), target.getUTCMonth()),
  );

  return new Date(
    Date.UTC(
      target.getUTCFullYear(),
      target.getUTCMonth(),
      day,
      anchor.getUTCHours(),
      anchor.getUTCMinutes(),
      anchor.getUTCSeconds(),
      anchor.getUTCMilliseconds(),
    ),
  );
}

/**
 * The half-open billing period `[start, end)` containing `now`, for an
 * account whose periods recur monthly from `anchor`.
 */
export function currentPeriod(anchor: Date, now: Date): { start: Date; end: Date } {
  if (now.getTime() < anchor.getTime()) {
    throw new Error('now precedes the billing anchor');
  }

  let months =
    (now.getUTCFullYear() - anchor.getUTCFullYear()) * 12 +
    (now.getUTCMonth() - anchor.getUTCMonth());

  if (addMonthsClamped(anchor, months).getTime() > now.getTime()) {
    months -= 1;
  }

  return {
    start: addMonthsClamped(anchor, months),
    end: addMonthsClamped(anchor, months + 1),
  };
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npm test -- tests/unit/period.test.ts`
Expected: PASS, nine tests.

- [ ] **Step 5: Commit**

```bash
git add src/billing/period.ts tests/unit/period.test.ts
git commit -m "feat: add billing period boundary calculation

Periods are always computed from the original anchor, never from the
previous period's start, so a 31st anchor survives February instead of
being clamped permanently to the 28th."
```

---

### Task 5: Plan limits and quota decision

**Files:**
- Create: `src/billing/quota.ts`
- Test: `tests/unit/quota.test.ts`

**Interfaces:**
- Consumes: nothing
- Produces:
  - `PLAN_LIMITS: { free: 100000; pro: 2000000 }`
  - `type Plan = 'free' | 'pro'`
  - `isPlan(value: string): value is Plan`
  - `isOverQuota(plan: Plan, tokensUsed: number): boolean`

- [ ] **Step 1: Write the failing test**

`tests/unit/quota.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { isOverQuota, isPlan, PLAN_LIMITS } from '../../src/billing/quota';

describe('isOverQuota', () => {
  it('allows a free user below the limit', () => {
    expect(isOverQuota('free', 99_999)).toBe(false);
  });

  it('blocks a free user exactly at the limit', () => {
    expect(isOverQuota('free', PLAN_LIMITS.free)).toBe(true);
  });

  it('blocks a free user above the limit', () => {
    expect(isOverQuota('free', 100_001)).toBe(true);
  });

  it('allows a free user who has used nothing', () => {
    expect(isOverQuota('free', 0)).toBe(false);
  });

  it('never blocks a pro user, even far above the included allowance', () => {
    expect(isOverQuota('pro', PLAN_LIMITS.pro * 10)).toBe(false);
  });
});

describe('isPlan', () => {
  it('accepts known plans', () => {
    expect(isPlan('free')).toBe(true);
    expect(isPlan('pro')).toBe(true);
  });

  it('rejects anything else', () => {
    expect(isPlan('enterprise')).toBe(false);
    expect(isPlan('')).toBe(false);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -- tests/unit/quota.test.ts`
Expected: FAIL — cannot resolve `../../src/billing/quota`.

- [ ] **Step 3: Write the implementation**

`src/billing/quota.ts`:

```ts
export const PLAN_LIMITS = {
  free: 100_000,
  pro: 2_000_000,
} as const;

export type Plan = keyof typeof PLAN_LIMITS;

/** Narrows a database string to a known plan. */
export function isPlan(value: string): value is Plan {
  return value in PLAN_LIMITS;
}

/**
 * Whether a request should be refused before contacting the provider.
 *
 * Pro users are never blocked: exceeding the included allowance meters as
 * overage rather than stopping service. Free users hard-stop at the limit,
 * which is why the comparison is `>=` — a user who has consumed exactly
 * their allowance has none left.
 */
export function isOverQuota(plan: Plan, tokensUsed: number): boolean {
  if (plan === 'pro') {
    return false;
  }
  return tokensUsed >= PLAN_LIMITS.free;
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npm test -- tests/unit/quota.test.ts`
Expected: PASS, seven tests.

- [ ] **Step 5: Commit**

```bash
git add src/billing/quota.ts tests/unit/quota.test.ts
git commit -m "feat: add plan limits and quota decision

Free users hard-stop at the limit; pro users meter overage instead of
being blocked."
```

---

### Task 6: Usage ledger repository

**Files:**
- Create: `src/billing/usage.ts`, `tests/helpers/db.ts`
- Test: `tests/integration/usage.test.ts`

**Interfaces:**
- Consumes: `db` (Task 1), `usageEvents` / `users` (Task 2), `ModelId` (Task 3)
- Produces:
  - `recordUsage(input: RecordUsageInput): Promise<boolean>` — returns `true` if a row was inserted, `false` if the `request_id` already existed
  - `RecordUsageInput = { userId: string; requestId: string; model: ModelId; promptTokens: number; completionTokens: number; costNanos: number }`
  - `periodTokens(userId: string, start: Date, end: Date): Promise<number>`

- [ ] **Step 1: Write the test helper**

`tests/helpers/db.ts`:

```ts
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
```

- [ ] **Step 2: Write the failing test**

`tests/integration/usage.test.ts`:

```ts
import { beforeEach, describe, expect, it } from 'vitest';
import { periodTokens, recordUsage, type RecordUsageInput } from '../../src/billing/usage';
import { createUser, truncateAll } from '../helpers/db';

const MODEL = 'deepseek-v4-pro-free';

function event(
  userId: string,
  requestId: string,
  overrides: Partial<RecordUsageInput> = {},
): RecordUsageInput {
  return {
    userId,
    requestId,
    model: MODEL,
    promptTokens: 100,
    completionTokens: 50,
    costNanos: 100 * 400 + 50 * 1190,
    ...overrides,
  };
}

describe('recordUsage', () => {
  let userId: string;

  beforeEach(async () => {
    await truncateAll();
    userId = await createUser('ledger@example.com');
  });

  it('inserts a new event and reports that it did', async () => {
    expect(await recordUsage(event(userId, 'req-1'))).toBe(true);
  });

  it('is idempotent for a repeated request_id', async () => {
    expect(await recordUsage(event(userId, 'req-1'))).toBe(true);
    expect(await recordUsage(event(userId, 'req-1'))).toBe(false);

    const total = await periodTokens(
      userId,
      new Date('2026-01-01T00:00:00Z'),
      new Date('2027-01-01T00:00:00Z'),
    );
    expect(total).toBe(150);
  });

  it('does not overwrite the original row on a duplicate', async () => {
    await recordUsage(event(userId, 'req-1'));
    await recordUsage(event(userId, 'req-1', { promptTokens: 999_999, completionTokens: 0 }));

    const total = await periodTokens(
      userId,
      new Date('2026-01-01T00:00:00Z'),
      new Date('2027-01-01T00:00:00Z'),
    );
    expect(total).toBe(150);
  });

  it('survives concurrent inserts of the same request_id', async () => {
    const results = await Promise.all([
      recordUsage(event(userId, 'req-race')),
      recordUsage(event(userId, 'req-race')),
      recordUsage(event(userId, 'req-race')),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
  });
});

describe('periodTokens', () => {
  let userId: string;

  beforeEach(async () => {
    await truncateAll();
    userId = await createUser('period@example.com');
  });

  it('returns zero when the user has no events', async () => {
    const total = await periodTokens(
      userId,
      new Date('2026-01-01T00:00:00Z'),
      new Date('2026-02-01T00:00:00Z'),
    );
    expect(total).toBe(0);
  });

  it('sums prompt and completion tokens across events', async () => {
    await recordUsage(event(userId, 'a'));
    await recordUsage(event(userId, 'b', { promptTokens: 10, completionTokens: 5 }));

    const total = await periodTokens(
      userId,
      new Date('2026-01-01T00:00:00Z'),
      new Date('2027-01-01T00:00:00Z'),
    );
    expect(total).toBe(150 + 15);
  });

  it('excludes events outside the window and other users', async () => {
    const otherId = await createUser('other@example.com');
    await recordUsage(event(userId, 'inside'));
    await recordUsage(event(otherId, 'other-user'));

    const total = await periodTokens(
      userId,
      new Date('2030-01-01T00:00:00Z'),
      new Date('2030-02-01T00:00:00Z'),
    );
    expect(total).toBe(0);
  });

  it('treats the window as half-open', async () => {
    const at = new Date('2026-06-15T12:00:00Z');
    await recordUsage({ ...event(userId, 'boundary'), createdAt: at });

    const including = await periodTokens(userId, at, new Date('2026-07-15T12:00:00Z'));
    const excluding = await periodTokens(
      userId,
      new Date('2026-05-15T12:00:00Z'),
      at,
    );
    expect(including).toBe(150);
    expect(excluding).toBe(0);
  });
});
```

- [ ] **Step 3: Run the test to verify it fails**

Run: `npm test -- tests/integration/usage.test.ts`
Expected: FAIL — cannot resolve `../../src/billing/usage`.

- [ ] **Step 4: Write the implementation**

`src/billing/usage.ts`:

```ts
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
```

- [ ] **Step 5: Run the test to verify it passes**

Run: `npm test -- tests/integration/usage.test.ts`
Expected: PASS, eight tests.

- [ ] **Step 6: Run the whole suite**

Run: `npm test`
Expected: PASS, all files.

- [ ] **Step 7: Commit**

```bash
git add -A
git commit -m "feat: add usage ledger repository

recordUsage relies on ON CONFLICT DO NOTHING against the request_id
unique index, so concurrent retries of one request produce one row. The
period sum is cast from Postgres's string bigint aggregate."
```

---

### Task 7: Authentication

**Files:**
- Create: `src/auth.ts`, `src/app/api/auth/[...nextauth]/route.ts`, `src/lib/user.ts`
- Test: `tests/integration/user.test.ts`

**Interfaces:**
- Consumes: `db` (Task 1), `users` (Task 2), `isPlan` / `Plan` (Task 5)
- Produces:
  - `auth()` — server-side session accessor returning `{ user: { id, email } } | null`
  - `handlers` — route handlers for the catch-all auth route
  - `findOrCreateUser(email: string): Promise<{ id: string; email: string; plan: Plan; createdAt: Date }>`
  - `getUserById(id: string): Promise<{ id: string; email: string; plan: Plan; createdAt: Date } | null>`

**Why a dev credentials provider:** GitHub OAuth requires registering an application, which blocks every task behind account setup the project owner may not want yet. The credentials provider is refused outright when `NODE_ENV === 'production'`, so it cannot ship. GitHub OAuth is added in Plan 3, at deploy time, and is a provider-list change only.

- [ ] **Step 1: Write the failing test**

`tests/integration/user.test.ts`:

```ts
import { beforeEach, describe, expect, it } from 'vitest';
import { findOrCreateUser, getUserById } from '../../src/lib/user';
import { truncateAll } from '../helpers/db';

describe('findOrCreateUser', () => {
  beforeEach(truncateAll);

  it('creates a user on first sight, defaulting to the free plan', async () => {
    const user = await findOrCreateUser('new@example.com');
    expect(user.email).toBe('new@example.com');
    expect(user.plan).toBe('free');
    expect(user.createdAt).toBeInstanceOf(Date);
  });

  it('returns the same user on repeat calls', async () => {
    const first = await findOrCreateUser('same@example.com');
    const second = await findOrCreateUser('same@example.com');
    expect(second.id).toBe(first.id);
    expect(second.createdAt.toISOString()).toBe(first.createdAt.toISOString());
  });

  it('does not race itself into duplicate rows', async () => {
    const results = await Promise.all([
      findOrCreateUser('race@example.com'),
      findOrCreateUser('race@example.com'),
      findOrCreateUser('race@example.com'),
    ]);
    const ids = new Set(results.map((u) => u.id));
    expect(ids.size).toBe(1);
  });
});

describe('getUserById', () => {
  beforeEach(truncateAll);

  it('returns null for an unknown id', async () => {
    expect(await getUserById('00000000-0000-0000-0000-000000000000')).toBeNull();
  });

  it('returns the stored user', async () => {
    const created = await findOrCreateUser('lookup@example.com');
    const found = await getUserById(created.id);
    expect(found?.email).toBe('lookup@example.com');
    expect(found?.plan).toBe('free');
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -- tests/integration/user.test.ts`
Expected: FAIL — cannot resolve `../../src/lib/user`.

- [ ] **Step 3: Write the user module**

`src/lib/user.ts`:

```ts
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
```

`onConflictDoUpdate` with a no-op `set` is used instead of `onConflictDoNothing` because the latter returns no row on conflict, which would force a second query.

- [ ] **Step 4: Run the test to verify it passes**

Run: `npm test -- tests/integration/user.test.ts`
Expected: PASS, five tests.

- [ ] **Step 5: Write the auth configuration**

`src/auth.ts`:

```ts
import NextAuth from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import { z } from 'zod';
import { findOrCreateUser } from './lib/user';

const credentialsSchema = z.object({ email: z.string().email() });

export const { handlers, auth, signIn, signOut } = NextAuth({
  session: { strategy: 'jwt' },
  providers: [
    Credentials({
      id: 'dev',
      name: 'Development sign-in',
      credentials: { email: { label: 'Email', type: 'email' } },
      async authorize(raw) {
        if (process.env.NODE_ENV === 'production') {
          throw new Error('The development credentials provider is disabled in production');
        }

        const parsed = credentialsSchema.safeParse(raw);
        if (!parsed.success) {
          return null;
        }

        const user = await findOrCreateUser(parsed.data.email);
        return { id: user.id, email: user.email };
      },
    }),
  ],
  callbacks: {
    jwt({ token, user }) {
      if (user?.id) {
        token.userId = user.id;
      }
      return token;
    },
    session({ session, token }) {
      if (typeof token.userId === 'string') {
        session.user.id = token.userId;
      }
      return session;
    },
  },
});
```

The JWT session strategy is not optional here: next-auth's credentials provider does not support database sessions.

`src/app/api/auth/[...nextauth]/route.ts`:

```ts
import { handlers } from '../../../../auth';

export const { GET, POST } = handlers;
```

`handlers` is the object to destructure — `NextAuth()` does not export `GET` and `POST` directly.

- [ ] **Step 6: Add the session type declaration**

`src/types/next-auth.d.ts`:

```ts
import 'next-auth';

declare module 'next-auth' {
  interface Session {
    user: {
      id: string;
      email?: string | null;
    };
  }
}
```

- [ ] **Step 7: Verify the app compiles**

Run: `npx tsc --noEmit`
Expected: no errors.

- [ ] **Step 8: Commit**

```bash
git add -A
git commit -m "feat: add authentication with a development credentials provider

The credentials provider throws outright when NODE_ENV is production, so
it cannot reach a deployed environment. GitHub OAuth replaces it at
deploy time and is a provider-list change only.

findOrCreateUser upserts rather than select-then-insert so concurrent
first sign-ins cannot both create a row."
```

---

### Task 8: Chat endpoint with pre-flight quota and usage recording

**Files:**
- Create: `src/lib/nara.ts`, `src/app/api/chat/usage-guard.ts`, `src/app/api/chat/route.ts`
- Test: `tests/unit/chat-guard.test.ts`

**Interfaces:**
- Consumes: `auth` (Task 7), `getUserById` (Task 7), `currentPeriod` (Task 4), `isOverQuota` (Task 5), `periodTokens` / `recordUsage` (Task 6), `costNanos` (Task 3)
- Produces:
  - `nara` — configured provider
  - `CHAT_MODEL: ModelId`, `MAX_OUTPUT_TOKENS: number`
  - `resolveUsage(totalUsage): { inputTokens: number; outputTokens: number } | null`
  - `POST` handler at `/api/chat`

- [ ] **Step 1: Write the Nara provider module**

`src/lib/nara.ts`:

```ts
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { ModelId } from '../billing/rates';

const baseURL = process.env.NARA_BASE_URL;
const apiKey = process.env.NARA_API_KEY;

if (!baseURL) throw new Error('NARA_BASE_URL is not set');
if (!apiKey) throw new Error('NARA_API_KEY is not set');

export const nara = createOpenAICompatible({ name: 'nara', baseURL, apiKey });

export const CHAT_MODEL: ModelId = 'deepseek-v4-pro-free';

/**
 * Upper bound on tokens generated per request. This is also the bound on
 * how far a single request can carry a user past their quota, because
 * enforcement happens before the stream rather than during it.
 */
export const MAX_OUTPUT_TOKENS = 2_048;
```

- [ ] **Step 2: Write the failing test for usage resolution**

`tests/unit/chat-guard.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { resolveUsage } from '../../src/app/api/chat/usage-guard';

describe('resolveUsage', () => {
  it('returns both counts when the provider reports them', () => {
    expect(resolveUsage({ inputTokens: 10, outputTokens: 20 })).toEqual({
      inputTokens: 10,
      outputTokens: 20,
    });
  });

  it('returns null when input tokens are missing', () => {
    expect(resolveUsage({ inputTokens: undefined, outputTokens: 20 })).toBeNull();
  });

  it('returns null when output tokens are missing', () => {
    expect(resolveUsage({ inputTokens: 10, outputTokens: undefined })).toBeNull();
  });

  it('returns null when usage is absent entirely', () => {
    expect(resolveUsage(undefined)).toBeNull();
  });

  it('accepts zero as a real count rather than treating it as missing', () => {
    expect(resolveUsage({ inputTokens: 0, outputTokens: 0 })).toEqual({
      inputTokens: 0,
      outputTokens: 0,
    });
  });
});
```

The last test guards the obvious bug: a truthiness check would discard a legitimate zero.

- [ ] **Step 3: Run the test to verify it fails**

Run: `npm test -- tests/unit/chat-guard.test.ts`
Expected: FAIL — cannot resolve `usage-guard`.

- [ ] **Step 4: Write the usage guard**

`src/app/api/chat/usage-guard.ts`:

```ts
export interface ReportedUsage {
  inputTokens: number | undefined;
  outputTokens: number | undefined;
}

/**
 * Narrows provider-reported usage to concrete counts.
 *
 * Returns null when either count is absent. A missing count is never
 * substituted with an estimate: an unbilled request is visible in
 * reconciliation, whereas a fabricated one is not.
 */
export function resolveUsage(
  usage: ReportedUsage | undefined,
): { inputTokens: number; outputTokens: number } | null {
  if (!usage) return null;
  const { inputTokens, outputTokens } = usage;
  if (inputTokens === undefined || outputTokens === undefined) return null;
  return { inputTokens, outputTokens };
}
```

- [ ] **Step 5: Run the test to verify it passes**

Run: `npm test -- tests/unit/chat-guard.test.ts`
Expected: PASS, five tests.

- [ ] **Step 6: Write the chat route**

`src/app/api/chat/route.ts`:

```ts
import { convertToModelMessages, streamText, type UIMessage } from 'ai';
import { auth } from '../../../auth';
import { currentPeriod } from '../../../billing/period';
import { isOverQuota, PLAN_LIMITS } from '../../../billing/quota';
import { costNanos } from '../../../billing/rates';
import { periodTokens, recordUsage } from '../../../billing/usage';
import { getUserById } from '../../../lib/user';
import { CHAT_MODEL, MAX_OUTPUT_TOKENS, nara } from '../../../lib/nara';
import { resolveUsage } from './usage-guard';

export async function POST(req: Request): Promise<Response> {
  const session = await auth();
  if (!session?.user?.id) {
    return Response.json({ error: 'unauthorized' }, { status: 401 });
  }

  const user = await getUserById(session.user.id);
  if (!user) {
    return Response.json({ error: 'unauthorized' }, { status: 401 });
  }

  // Pre-flight quota check. This runs before any provider call, so a user
  // over their limit costs nothing.
  const period = currentPeriod(user.createdAt, new Date());
  const used = await periodTokens(user.id, period.start, period.end);

  if (isOverQuota(user.plan, used)) {
    return Response.json(
      {
        error: 'quota_exceeded',
        used,
        limit: PLAN_LIMITS[user.plan],
        periodEnd: period.end.toISOString(),
      },
      { status: 402 },
    );
  }

  const body = (await req.json()) as { messages: UIMessage[] };
  const requestId = crypto.randomUUID();

  const result = streamText({
    model: nara(CHAT_MODEL),
    messages: await convertToModelMessages(body.messages),
    maxOutputTokens: MAX_OUTPUT_TOKENS,
    onEnd: async ({ totalUsage }) => {
      const usage = resolveUsage(totalUsage);
      if (!usage) {
        console.error(
          `[usage] provider reported no token counts for request ${requestId}; nothing billed`,
        );
        return;
      }

      try {
        await recordUsage({
          userId: user.id,
          requestId,
          model: CHAT_MODEL,
          promptTokens: usage.inputTokens,
          completionTokens: usage.outputTokens,
          costNanos: costNanos(CHAT_MODEL, usage.inputTokens, usage.outputTokens),
        });
      } catch (error) {
        // The response has already been delivered; usage is lost in the
        // user's favour rather than billed on a failed write.
        console.error(`[usage] failed to record request ${requestId}`, error);
      }
    },
  });

  return result.toUIMessageStreamResponse();
}
```

- [ ] **Step 7: Verify compilation**

Run: `npx tsc --noEmit`
Expected: no errors.

- [ ] **Step 8: Verify the route end to end by hand**

Ensure `NARA_API_KEY` and `NARA_BASE_URL` are real values in `.env.local`, then:

```bash
npm run dev
```

In a second terminal, confirm the endpoint rejects an unauthenticated caller:

```bash
curl -s -o /dev/null -w '%{http_code}\n' -X POST http://localhost:3000/api/chat \
  -H 'content-type: application/json' -d '{"messages":[]}'
```

Expected: `401`.

Then confirm a usage row appears after a signed-in chat from the UI in Task 9. If the provider rejects the request, check the base URL against the Nara dashboard first — a wrong `NARA_BASE_URL` surfaces as a 404 from the provider, not as a configuration error.

- [ ] **Step 9: Commit**

```bash
git add -A
git commit -m "feat: add chat endpoint with pre-flight quota enforcement

Quota is checked before any provider call, so an over-limit user costs
nothing. Usage is recorded in onEnd from provider-reported token counts;
when the provider omits them, nothing is billed and the gap is logged."
```

---

### Task 9: Chat interface and usage display

**Files:**
- Create: `src/app/page.tsx`, `src/app/signin/page.tsx`, `src/app/api/usage/route.ts`
- Test: manual verification (steps below)

**Interfaces:**
- Consumes: `auth` (Task 7), `currentPeriod` (Task 4), `periodTokens` (Task 6), `PLAN_LIMITS` (Task 5), `POST /api/chat` (Task 8)
- Produces: `GET /api/usage` returning `{ used: number; limit: number; periodEnd: string }`

- [ ] **Step 1: Write the usage endpoint**

`src/app/api/usage/route.ts`:

```ts
import { auth } from '../../../auth';
import { currentPeriod } from '../../../billing/period';
import { PLAN_LIMITS } from '../../../billing/quota';
import { periodTokens } from '../../../billing/usage';
import { getUserById } from '../../../lib/user';

export async function GET(): Promise<Response> {
  const session = await auth();
  if (!session?.user?.id) {
    return Response.json({ error: 'unauthorized' }, { status: 401 });
  }

  const user = await getUserById(session.user.id);
  if (!user) {
    return Response.json({ error: 'unauthorized' }, { status: 401 });
  }

  const period = currentPeriod(user.createdAt, new Date());
  const used = await periodTokens(user.id, period.start, period.end);

  return Response.json({
    used,
    limit: PLAN_LIMITS[user.plan],
    periodEnd: period.end.toISOString(),
  });
}
```

- [ ] **Step 2: Write the sign-in page**

`src/app/signin/page.tsx`:

```tsx
import { redirect } from 'next/navigation';
import { auth, signIn } from '../../auth';

export default async function SignInPage() {
  const session = await auth();
  if (session?.user?.id) redirect('/');

  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-6 p-6">
      <h1 className="text-2xl font-semibold">Sign in</h1>
      <form
        action={async (formData: FormData) => {
          'use server';
          await signIn('dev', {
            email: String(formData.get('email')),
            redirectTo: '/',
          });
        }}
        className="flex flex-col gap-3"
      >
        <input
          name="email"
          type="email"
          required
          placeholder="you@example.com"
          className="rounded border border-neutral-300 px-3 py-2"
        />
        <button type="submit" className="rounded bg-black px-3 py-2 text-white">
          Continue
        </button>
      </form>
      <p className="text-sm text-neutral-500">
        Development sign-in. Any email creates or resumes an account.
      </p>
    </main>
  );
}
```

- [ ] **Step 3: Install the React binding**

```bash
npm i @ai-sdk/react@3
```

If that version does not resolve, run `npm view @ai-sdk/react version` and install the major version matching `ai@7`.

- [ ] **Step 4: Write the chat page**

`src/app/page.tsx`:

```tsx
'use client';

import { useChat } from '@ai-sdk/react';
import { useEffect, useState } from 'react';

interface Usage {
  used: number;
  limit: number;
  periodEnd: string;
}

export default function ChatPage() {
  const [input, setInput] = useState('');
  const [usage, setUsage] = useState<Usage | null>(null);
  const [quotaError, setQuotaError] = useState<string | null>(null);

  const { messages, sendMessage, status } = useChat({
    onError: (error) => setQuotaError(error.message),
    onFinish: () => void refreshUsage(),
  });

  async function refreshUsage() {
    const res = await fetch('/api/usage');
    if (res.status === 401) {
      window.location.href = '/signin';
      return;
    }
    if (res.ok) setUsage((await res.json()) as Usage);
  }

  useEffect(() => {
    void refreshUsage();
  }, []);

  return (
    <main className="mx-auto flex h-screen max-w-2xl flex-col gap-4 p-6">
      <header className="flex items-baseline justify-between border-b pb-3">
        <h1 className="text-lg font-semibold">Chat</h1>
        {usage && (
          <span className="text-sm text-neutral-500">
            {usage.used.toLocaleString()} / {usage.limit.toLocaleString()} tokens
          </span>
        )}
      </header>

      <div className="flex-1 space-y-4 overflow-y-auto">
        {messages.map((message) => (
          <div key={message.id}>
            <div className="text-xs uppercase text-neutral-400">{message.role}</div>
            {message.parts.map((part, i) =>
              part.type === 'text' ? <p key={i}>{part.text}</p> : null,
            )}
          </div>
        ))}
      </div>

      {quotaError && (
        <p className="rounded bg-amber-100 px-3 py-2 text-sm text-amber-900">{quotaError}</p>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!input.trim()) return;
          setQuotaError(null);
          void sendMessage({ text: input });
          setInput('');
        }}
        className="flex gap-2 border-t pt-3"
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask something"
          className="flex-1 rounded border border-neutral-300 px-3 py-2"
        />
        <button
          type="submit"
          disabled={status === 'streaming'}
          className="rounded bg-black px-4 py-2 text-white disabled:opacity-40"
        >
          Send
        </button>
      </form>
    </main>
  );
}
```

- [ ] **Step 5: Verify the full flow by hand**

```bash
npm run dev
```

1. Visit `http://localhost:3000` — you are redirected to `/signin`.
2. Sign in with any email.
3. Send a message. A streamed reply appears.
4. The token counter in the header increases after the reply completes.

Then confirm exactly one ledger row exists per request:

```bash
psql -d ai_chat_saas -c 'select request_id, prompt_tokens, completion_tokens, cost_nanos from usage_events order by created_at desc limit 5'
```

Expected: one row per message sent, with non-zero token counts and `cost_nanos = prompt_tokens * 400 + completion_tokens * 1190`.

- [ ] **Step 6: Verify quota enforcement**

Force the account over the limit without spending tokens, then confirm the block:

```bash
psql -d ai_chat_saas -c "insert into usage_events (user_id, request_id, model, prompt_tokens, completion_tokens, cost_nanos) select id, 'manual-quota-test', 'deepseek-v4-pro-free', 100000, 0, 40000000 from users limit 1"
```

Reload the page and send a message.
Expected: the request fails with `402` and the amber quota message appears. Confirm no new provider call was made — no new row beyond the manual one:

```bash
psql -d ai_chat_saas -c 'select count(*) from usage_events'
```

Clean up:

```bash
psql -d ai_chat_saas -c "delete from usage_events where request_id = 'manual-quota-test'"
```

- [ ] **Step 7: Run the full suite**

Run: `npm test && npx tsc --noEmit`
Expected: all tests pass, no type errors.

- [ ] **Step 8: Commit**

```bash
git add -A
git commit -m "feat: add chat interface with live usage display

The header reads from /api/usage after each completed message, so the
quota a user sees is the same number the pre-flight check enforces."
```

---

## Definition of done

- [ ] `npm test` passes with no live network calls
- [ ] `npx tsc --noEmit` reports no errors
- [ ] Signing in, chatting, and seeing a streamed reply works locally
- [ ] Each completed request produces exactly one `usage_events` row
- [ ] Replaying a `request_id` produces no second row
- [ ] A free account at 100,000 tokens receives `402` with no provider call
- [ ] `cost_nanos` equals `prompt_tokens * 400 + completion_tokens * 1190` for every row

## Deferred to Plan 2 (Stripe billing)

Customer creation, Checkout, Customer Portal, webhook handling with `processed_webhooks` idempotency, meter event sync consuming the `synced_at` / `stripe_meter_event_id` columns already present in the schema, nightly reconciliation, and the Playwright end-to-end flow through Checkout.

## Deferred to Plan 3 (deploy)

GitHub OAuth replacing the development credentials provider, Neon database, Vercel deployment and cron configuration.


---

## Deviations recorded during execution

Kept here so the plan matches the code that exists.

**Separate test database (Task 1).** The original plan pointed tests at the development database. The suite truncates tables, so running `npm test` destroyed the account being used in the browser and produced a sign-in redirect loop from a stale cookie. Tests now run against `ai_chat_saas_test` via an override in `vitest.config.mts`, with `drizzle.test.config.ts` and an `npm run db:migrate:test` script to migrate it.

**`convertToModelMessages` is async (Task 8).** In AI SDK 7 it returns a promise and must be awaited.

**Typed test helper (Task 6).** `model: MODEL as const` is invalid on a const reference, and spreading `overrides` widened `model` to `string`. The `event()` helper now declares `overrides: Partial<RecordUsageInput>` and returns `RecordUsageInput`.

**Server/client split (Task 9).** The single client page called `setState` inside `useEffect` to load initial usage, which the React lint rules reject. `src/app/page.tsx` is now a server component that loads usage and redirects unauthenticated visitors; `src/app/chat-client.tsx` holds the interactive chat and refetches usage only from the completion handler. First paint shows the real number and no effect is needed.

**Error formatting extracted (Task 9).** Quota errors surfaced as raw JSON. `describeError` in `src/lib/errors.ts` turns them into a sentence with the reset date, and has its own unit tests.

**Dev server port.** Port 3000 was occupied on this machine, so `next dev` used 3001. Verification commands in this plan assume 3000; adjust to whatever the dev server reports.
