# Stripe Metered Billing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the local usage ledger into billed revenue: upgrade via Stripe Checkout, keep subscription state correct under at-least-once webhook delivery, push every ledger row to a Stripe Billing Meter exactly once, and detect any disagreement between the two.

**Architecture:** The local `usage_events` table remains the source of truth. A sync pass dual-writes unsynced rows to Stripe's Billing Meter using `request_id` as the Stripe idempotency key, stamping `synced_at` on success. Webhooks are deduplicated through `processed_webhooks` inside the same transaction as the state change they cause. A reconciliation pass compares local totals against Stripe's meter event summaries and reports drift rather than silently trusting either side.

**Tech Stack:** `stripe` 22.5 (Node SDK), plus everything from Plan 1.

**Spec:** `docs/superpowers/specs/2026-08-20-ai-chat-saas-design.md`

**Predecessor:** `docs/superpowers/plans/2026-08-20-foundation-and-usage-ledger.md` — complete.

## Global Constraints

- **`usage_events` stays append-only.** The only permitted `UPDATE` sets `stripe_meter_event_id` and `synced_at`.
- **Every Stripe write carries an idempotency key.** Meter events key on `request_id`; Checkout sessions key on the user id plus price id.
- **Webhook handlers are exactly-once in effect.** Dedupe row and state change commit in one transaction, or neither does.
- **Unverified webhook payloads are never parsed.** Signature check happens against the raw body before `JSON.parse`.
- **No test makes a live Stripe call.** Signatures are produced locally with `stripe.webhooks.generateTestHeaderString`; the SDK is mocked elsewhere.
- **Money stays integer nano-dollars.** Stripe receives token counts, not dollars — it applies the price.
- **Overage price:** $2.00 per 1,000,000 tokens, blended across input and output.
- **Meter event name:** `chat_tokens`. Aggregation: `sum`. Payload value is total tokens for one request.

## Design correction carried into this plan

Plan 1's schema put `plan` on **both** `users` and `subscriptions`. Two columns holding the same fact will drift, and drift in the billing subsystem is precisely what this project exists to demonstrate control over. Task 1 drops `subscriptions.plan`.

`users.plan` is the single authoritative value, because the quota hot path reads it on every chat request and should not join. `subscriptions` holds Stripe linkage and lifecycle status only. Webhooks update both tables in one transaction, so the cache cannot lag the subscription.

## File Structure

| File | Responsibility |
|---|---|
| `src/billing/stripe.ts` | Stripe client + billing constants, env-validated |
| `src/billing/subscription.ts` | Subscription repository, plan transitions |
| `src/billing/webhook-log.ts` | `processed_webhooks` dedupe repository |
| `src/billing/meter-sync.ts` | Unsynced ledger rows → Stripe meter events |
| `src/billing/reconcile.ts` | Local vs Stripe totals, drift report |
| `src/app/api/stripe/webhook/route.ts` | Signature verification + event dispatch |
| `src/app/api/stripe/checkout/route.ts` | Creates a Checkout session |
| `src/app/api/stripe/portal/route.ts` | Creates a Customer Portal session |
| `src/app/api/cron/route.ts` | Runs sync then reconciliation |
| `src/app/upgrade/page.tsx` | Upgrade call to action |
| `tests/helpers/stripe.ts` | Mock Stripe factory + signed-payload builder |

---

### Task 1: Stripe configuration and the schema correction

**Files:**
- Create: `src/billing/stripe.ts`
- Modify: `src/db/schema.ts` (remove `subscriptions.plan`), `.env.example`, `.env.local`
- Test: `tests/unit/stripe-config.test.ts`

**Interfaces:**
- Consumes: nothing from Plan 2
- Produces:
  - `stripe(): Stripe` — lazily constructed client
  - `BILLING = { meterEventName: 'chat_tokens' }`
  - `proPriceId(): string`, `meterId(): string` — lazy env reads
  - `requireEnv(name: string): string`

- [ ] **Step 1: Write the failing test**

`tests/unit/stripe-config.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { requireEnv } from '../../src/billing/stripe';

describe('requireEnv', () => {
  it('returns a set value', () => {
    process.env.TEST_SAMPLE_VAR = 'present';
    expect(requireEnv('TEST_SAMPLE_VAR')).toBe('present');
  });

  it('throws a named error when the variable is missing', () => {
    delete process.env.TEST_MISSING_VAR;
    expect(() => requireEnv('TEST_MISSING_VAR')).toThrow(/TEST_MISSING_VAR/);
  });

  it('throws when the variable is present but empty', () => {
    process.env.TEST_EMPTY_VAR = '';
    expect(() => requireEnv('TEST_EMPTY_VAR')).toThrow(/TEST_EMPTY_VAR/);
  });
});
```

An empty string is treated as missing on purpose: a half-filled `.env.local` is the common failure, and an empty key produces a confusing 401 from Stripe rather than a clear startup error.

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -- tests/unit/stripe-config.test.ts`
Expected: FAIL — cannot resolve `../../src/billing/stripe`.

- [ ] **Step 3: Write the configuration module**

`src/billing/stripe.ts`:

```ts
import Stripe from 'stripe';

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is not set`);
  }
  return value;
}

/**
 * Billing constants.
 *
 * Overage pricing deliberately does NOT live here. The tiered Stripe price
 * created in Task 2 is the single source of truth for what a token costs
 * above the allowance; duplicating it in code would give us two numbers to
 * keep in step, which is the same drift this subsystem exists to prevent.
 * `MODEL_RATES` remains our own provider-cost accounting, a separate concern.
 */
export const BILLING = {
  meterEventName: 'chat_tokens',
} as const;

/** Read lazily so tests and builds do not require live Stripe configuration. */
export function proPriceId(): string {
  return requireEnv('STRIPE_PRO_PRICE_ID');
}

export function meterId(): string {
  return requireEnv('STRIPE_METER_ID');
}

let client: Stripe | null = null;

/**
 * The Stripe client, created on first use.
 *
 * Lazy construction keeps `npm run build` and the unit suite working on a
 * machine with no Stripe credentials; only code paths that actually call
 * Stripe demand the key.
 */
export function stripe(): Stripe {
  if (!client) {
    client = new Stripe(requireEnv('STRIPE_SECRET_KEY'));
  }
  return client;
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npm test -- tests/unit/stripe-config.test.ts`
Expected: PASS, three tests.

- [ ] **Step 5: Drop the duplicated plan column**

In `src/db/schema.ts`, delete this line from the `subscriptions` table:

```ts
  plan: text('plan').notNull().default('free'),
```

Leave `users.plan` untouched — it is the authoritative value.

- [ ] **Step 6: Generate and apply the migration**

```bash
npm run db:generate
npm run db:migrate
npm run db:migrate:test
```

Expected: a migration containing `ALTER TABLE "subscriptions" DROP COLUMN "plan";`, applied to both databases.

- [ ] **Step 7: Extend the environment files**

Append to `.env.example`:

```
STRIPE_SECRET_KEY=sk_test_replace_me
STRIPE_WEBHOOK_SECRET=whsec_replace_me
STRIPE_PRO_PRICE_ID=price_replace_me
STRIPE_METER_ID=mtr_replace_me
CRON_SECRET=replace-me
APP_URL=http://localhost:3000
```

Append the same keys to `.env.local`, filling `CRON_SECRET` with `openssl rand -hex 16` and `APP_URL` with the port the dev server actually uses. The four Stripe values come from Task 2.

- [ ] **Step 8: Run the full suite and commit**

```bash
npm test && npx tsc --noEmit
git add -A
git commit -m "feat: add Stripe configuration and drop duplicated plan column

subscriptions.plan and users.plan held the same fact. Two columns for one
truth drift, and drift in the billing path is the failure this project is
built to make visible. users.plan is authoritative because the quota hot
path reads it on every request; subscriptions now holds only Stripe
linkage and lifecycle status.

The Stripe client is constructed lazily so builds and unit tests do not
require credentials."
```

---

### Task 2: Stripe account setup (manual, project owner)

**Files:** none — this task configures the Stripe account and fills `.env.local`.

This is the only task requiring an external account. Everything after it is testable offline.

- [ ] **Step 1: Install the Stripe CLI**

```bash
brew install stripe/stripe-cli/stripe
```

- [ ] **Step 2: Log in**

```bash
stripe login
```

This opens a browser to authorize the CLI against your Stripe account. Create a free account first if you do not have one. Stay in **test mode** throughout — no real card is ever charged.

- [ ] **Step 3: Copy the test secret key**

```bash
stripe config --list
```

Take the test secret key from the Stripe dashboard under Developers → API keys (it begins `sk_test_`) and set `STRIPE_SECRET_KEY` in `.env.local`.

- [ ] **Step 4: Create the billing meter**

```bash
stripe billing meters create \
  --display-name "Chat tokens" \
  --event-name chat_tokens \
  --default-aggregation.formula sum \
  --customer-mapping.event-payload-key stripe_customer_id \
  --customer-mapping.type by_id \
  --value-settings.event-payload-key value
```

Set `STRIPE_METER_ID` in `.env.local` to the returned `id` (begins `mtr_`).

- [ ] **Step 5: Create the product and its two prices**

```bash
stripe products create --name "Pro" --description "2M tokens included, metered overage"
```

Note the returned product id (begins `prod_`), then create the recurring base price:

```bash
stripe prices create \
  --product PROD_ID_FROM_ABOVE \
  --currency usd \
  --unit-amount 900 \
  --recurring.interval month
```

Set `STRIPE_PRO_PRICE_ID` to this price id (begins `price_`).

Then the metered overage price, tied to the meter:

```bash
stripe prices create \
  --product PROD_ID_FROM_ABOVE \
  --currency usd \
  --recurring.interval month \
  --recurring.usage-type metered \
  --recurring.meter MTR_ID_FROM_STEP_4 \
  --billing-scheme tiered \
  --tiers-mode graduated \
  --tiers "up_to=2000000,unit_amount_decimal=0" \
  --tiers "up_to=inf,unit_amount_decimal=0.0002"
```

The first tier is the 2,000,000 included tokens at zero. The second charges $0.0002 per token, which is $2.00 per million. Set `STRIPE_OVERAGE_PRICE_ID` in `.env.local` to this price id, and add `STRIPE_OVERAGE_PRICE_ID=price_replace_me` to `.env.example`.

- [ ] **Step 6: Start webhook forwarding**

In a terminal you leave running while developing:

```bash
stripe listen --forward-to localhost:3000/api/stripe/webhook
```

Adjust the port to whatever `npm run dev` reports. Copy the printed signing secret (begins `whsec_`) into `STRIPE_WEBHOOK_SECRET` in `.env.local`.

- [ ] **Step 7: Confirm configuration loads**

```bash
node --env-file=.env.local -e "
for (const k of ['STRIPE_SECRET_KEY','STRIPE_WEBHOOK_SECRET','STRIPE_PRO_PRICE_ID','STRIPE_OVERAGE_PRICE_ID','STRIPE_METER_ID']) {
  if (!process.env[k]) { console.error('MISSING', k); process.exitCode = 1; } else { console.log('ok', k); }
}"
```

Expected: five `ok` lines and no `MISSING`.

---

### Task 3: Webhook deduplication repository

**Files:**
- Create: `src/billing/webhook-log.ts`
- Test: `tests/integration/webhook-log.test.ts`

**Interfaces:**
- Consumes: `db`, `processedWebhooks`
- Produces: `claimWebhookEvent(eventId: string, apply: (tx: Transaction) => Promise<void>): Promise<boolean>` — returns `true` when this call performed the work, `false` when another delivery already did

- [ ] **Step 1: Write the failing test**

`tests/integration/webhook-log.test.ts`:

```ts
import { beforeEach, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { db } from '../../src/db';
import { claimWebhookEvent } from '../../src/billing/webhook-log';
import { truncateAll } from '../helpers/db';

describe('claimWebhookEvent', () => {
  beforeEach(truncateAll);

  it('runs the work on first delivery', async () => {
    let ran = 0;
    const claimed = await claimWebhookEvent('evt_1', async () => {
      ran += 1;
    });
    expect(claimed).toBe(true);
    expect(ran).toBe(1);
  });

  it('skips the work on a repeat delivery', async () => {
    let ran = 0;
    await claimWebhookEvent('evt_1', async () => {
      ran += 1;
    });
    const second = await claimWebhookEvent('evt_1', async () => {
      ran += 1;
    });
    expect(second).toBe(false);
    expect(ran).toBe(1);
  });

  it('performs the work exactly once under concurrent delivery', async () => {
    let ran = 0;
    const results = await Promise.all([
      claimWebhookEvent('evt_race', async () => {
        ran += 1;
      }),
      claimWebhookEvent('evt_race', async () => {
        ran += 1;
      }),
      claimWebhookEvent('evt_race', async () => {
        ran += 1;
      }),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(ran).toBe(1);
  });

  it('records nothing when the work throws, so a retry can succeed', async () => {
    await expect(
      claimWebhookEvent('evt_boom', async () => {
        throw new Error('handler exploded');
      }),
    ).rejects.toThrow(/exploded/);

    const rows = await db.execute(
      sql`select count(*)::int as n from processed_webhooks where stripe_event_id = 'evt_boom'`,
    );
    expect(rows[0].n).toBe(0);

    let ran = 0;
    const retry = await claimWebhookEvent('evt_boom', async () => {
      ran += 1;
    });
    expect(retry).toBe(true);
    expect(ran).toBe(1);
  });
});
```

The last test is the one that matters: if the dedupe row committed independently of the work, a handler that crashed mid-way would be permanently marked done and the subscription state would be wrong forever.

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -- tests/integration/webhook-log.test.ts`
Expected: FAIL — cannot resolve `../../src/billing/webhook-log`.

- [ ] **Step 3: Write the implementation**

`src/billing/webhook-log.ts`:

```ts
import { db } from '../db';
import { processedWebhooks } from '../db/schema';

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Runs `apply` at most once for a given Stripe event id.
 *
 * The dedupe row and the work share one transaction. If `apply` throws, the
 * insert rolls back with it, so Stripe's next retry gets a real second
 * attempt instead of finding the event already marked handled.
 *
 * Returns true when this call did the work.
 */
export async function claimWebhookEvent(
  eventId: string,
  apply: (tx: Transaction) => Promise<void>,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const claimed = await tx
      .insert(processedWebhooks)
      .values({ stripeEventId: eventId })
      .onConflictDoNothing({ target: processedWebhooks.stripeEventId })
      .returning({ id: processedWebhooks.stripeEventId });

    if (claimed.length === 0) {
      return false;
    }

    await apply(tx);
    return true;
  });
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npm test -- tests/integration/webhook-log.test.ts`
Expected: PASS, four tests.

- [ ] **Step 5: Commit**

```bash
git add src/billing/webhook-log.ts tests/integration/webhook-log.test.ts
git commit -m "feat: add webhook deduplication with transactional claim

The dedupe row commits with the work it guards, not before it. A handler
that throws rolls back its own claim so Stripe's retry gets a genuine
second attempt rather than finding the event already marked handled."
```

---

### Task 4: Subscription repository

**Files:**
- Create: `src/billing/subscription.ts`
- Test: `tests/integration/subscription.test.ts`

**Interfaces:**
- Consumes: `db`, `users`, `subscriptions`, `Plan`
- Produces:
  - `linkCustomer(userId: string, stripeCustomerId: string): Promise<void>`
  - `findUserIdByCustomer(stripeCustomerId: string): Promise<string | null>`
  - `applySubscriptionState(input: SubscriptionState, tx?): Promise<void>`
  - `SubscriptionState = { stripeCustomerId: string; stripeSubscriptionId: string | null; status: string; plan: Plan; currentPeriodStart: Date | null; currentPeriodEnd: Date | null }`
  - `getCustomerId(userId: string): Promise<string | null>`

- [ ] **Step 1: Write the failing test**

`tests/integration/subscription.test.ts`:

```ts
import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '../../src/db';
import { users } from '../../src/db/schema';
import {
  applySubscriptionState,
  findUserIdByCustomer,
  getCustomerId,
  linkCustomer,
} from '../../src/billing/subscription';
import { createUser, truncateAll } from '../helpers/db';

async function planOf(userId: string): Promise<string> {
  const [row] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  return row.plan;
}

describe('subscription repository', () => {
  let userId: string;

  beforeEach(async () => {
    await truncateAll();
    userId = await createUser('sub@example.com');
  });

  it('links a Stripe customer to a user', async () => {
    await linkCustomer(userId, 'cus_123');
    expect(await getCustomerId(userId)).toBe('cus_123');
    expect(await findUserIdByCustomer('cus_123')).toBe(userId);
  });

  it('is idempotent when linking the same customer twice', async () => {
    await linkCustomer(userId, 'cus_123');
    await linkCustomer(userId, 'cus_123');
    expect(await getCustomerId(userId)).toBe('cus_123');
  });

  it('returns null for an unknown customer', async () => {
    expect(await findUserIdByCustomer('cus_nope')).toBeNull();
  });

  it('promotes the user to pro and stores the subscription', async () => {
    await linkCustomer(userId, 'cus_123');
    await applySubscriptionState({
      stripeCustomerId: 'cus_123',
      stripeSubscriptionId: 'sub_123',
      status: 'active',
      plan: 'pro',
      currentPeriodStart: new Date('2026-08-21T00:00:00Z'),
      currentPeriodEnd: new Date('2026-09-21T00:00:00Z'),
    });

    expect(await planOf(userId)).toBe('pro');
  });

  it('demotes the user to free when the subscription ends', async () => {
    await linkCustomer(userId, 'cus_123');
    await applySubscriptionState({
      stripeCustomerId: 'cus_123',
      stripeSubscriptionId: 'sub_123',
      status: 'active',
      plan: 'pro',
      currentPeriodStart: null,
      currentPeriodEnd: null,
    });
    await applySubscriptionState({
      stripeCustomerId: 'cus_123',
      stripeSubscriptionId: 'sub_123',
      status: 'canceled',
      plan: 'free',
      currentPeriodStart: null,
      currentPeriodEnd: null,
    });

    expect(await planOf(userId)).toBe('free');
  });

  it('ignores state for a customer we do not know', async () => {
    await expect(
      applySubscriptionState({
        stripeCustomerId: 'cus_unknown',
        stripeSubscriptionId: 'sub_x',
        status: 'active',
        plan: 'pro',
        currentPeriodStart: null,
        currentPeriodEnd: null,
      }),
    ).rejects.toThrow(/cus_unknown/);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -- tests/integration/subscription.test.ts`
Expected: FAIL — cannot resolve `../../src/billing/subscription`.

- [ ] **Step 3: Write the implementation**

`src/billing/subscription.ts`:

```ts
import { eq } from 'drizzle-orm';
import { db } from '../db';
import { subscriptions, users } from '../db/schema';
import type { Plan } from './quota';

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Db = typeof db | Transaction;

export interface SubscriptionState {
  stripeCustomerId: string;
  stripeSubscriptionId: string | null;
  status: string;
  plan: Plan;
  currentPeriodStart: Date | null;
  currentPeriodEnd: Date | null;
}

export async function linkCustomer(
  userId: string,
  stripeCustomerId: string,
  conn: Db = db,
): Promise<void> {
  await conn
    .insert(subscriptions)
    .values({ userId, stripeCustomerId })
    .onConflictDoUpdate({ target: subscriptions.userId, set: { stripeCustomerId } });
}

export async function getCustomerId(userId: string, conn: Db = db): Promise<string | null> {
  const [row] = await conn
    .select({ id: subscriptions.stripeCustomerId })
    .from(subscriptions)
    .where(eq(subscriptions.userId, userId))
    .limit(1);
  return row?.id ?? null;
}

export async function findUserIdByCustomer(
  stripeCustomerId: string,
  conn: Db = db,
): Promise<string | null> {
  const [row] = await conn
    .select({ userId: subscriptions.userId })
    .from(subscriptions)
    .where(eq(subscriptions.stripeCustomerId, stripeCustomerId))
    .limit(1);
  return row?.userId ?? null;
}

/**
 * Applies subscription lifecycle state and the plan it implies.
 *
 * Both tables are written through the same connection so a caller running
 * inside a webhook transaction cannot leave `users.plan` disagreeing with
 * the subscription that justifies it.
 */
export async function applySubscriptionState(
  state: SubscriptionState,
  conn: Db = db,
): Promise<void> {
  const userId = await findUserIdByCustomer(state.stripeCustomerId, conn);
  if (!userId) {
    throw new Error(`No user is linked to Stripe customer ${state.stripeCustomerId}`);
  }

  await conn
    .update(subscriptions)
    .set({
      stripeSubscriptionId: state.stripeSubscriptionId,
      status: state.status,
      currentPeriodStart: state.currentPeriodStart,
      currentPeriodEnd: state.currentPeriodEnd,
    })
    .where(eq(subscriptions.userId, userId));

  await conn.update(users).set({ plan: state.plan }).where(eq(users.id, userId));
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npm test -- tests/integration/subscription.test.ts`
Expected: PASS, six tests.

- [ ] **Step 5: Commit**

```bash
git add src/billing/subscription.ts tests/integration/subscription.test.ts
git commit -m "feat: add subscription repository

applySubscriptionState writes the subscription row and users.plan through
one connection, so a webhook transaction cannot commit a plan that
disagrees with the subscription justifying it."
```

---

### Task 5: Webhook endpoint

**Files:**
- Create: `src/app/api/stripe/webhook/route.ts`, `src/billing/webhook-handlers.ts`, `tests/helpers/stripe.ts`
- Test: `tests/integration/webhook.test.ts`

**Interfaces:**
- Consumes: `claimWebhookEvent`, `applySubscriptionState`, `stripe`, `requireEnv`
- Produces:
  - `planForStatus(status: string): Plan`
  - `handleStripeEvent(event: Stripe.Event): Promise<void>`
  - `POST` handler at `/api/stripe/webhook`

- [ ] **Step 1: Write the test helper**

`tests/helpers/stripe.ts`:

```ts
import Stripe from 'stripe';

export const TEST_WEBHOOK_SECRET = 'whsec_test_secret';

/**
 * Builds a signed webhook request exactly as Stripe would send it, using the
 * SDK's own signing helper. No network access and no Stripe account needed.
 */
export function signedWebhookRequest(
  event: Record<string, unknown>,
  secret: string = TEST_WEBHOOK_SECRET,
): Request {
  const payload = JSON.stringify(event);
  const signature = Stripe.webhooks.generateTestHeaderString({ payload, secret });

  return new Request('http://localhost/api/stripe/webhook', {
    method: 'POST',
    headers: { 'stripe-signature': signature, 'content-type': 'application/json' },
    body: payload,
  });
}

export function subscriptionEvent(
  type: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: `evt_${Math.abs(hash(type + JSON.stringify(overrides)))}`,
    object: 'event',
    type,
    data: {
      object: {
        id: 'sub_123',
        object: 'subscription',
        customer: 'cus_123',
        status: 'active',
        current_period_start: 1755734400,
        current_period_end: 1758412800,
        ...overrides,
      },
    },
  };
}

function hash(value: string): number {
  let h = 0;
  for (let i = 0; i < value.length; i += 1) {
    h = (h << 5) - h + value.charCodeAt(i);
    h |= 0;
  }
  return h;
}
```

- [ ] **Step 2: Write the failing test**

`tests/integration/webhook.test.ts`:

```ts
import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '../../src/db';
import { users } from '../../src/db/schema';
import { planForStatus } from '../../src/billing/webhook-handlers';
import { linkCustomer } from '../../src/billing/subscription';
import { createUser, truncateAll } from '../helpers/db';
import { signedWebhookRequest, subscriptionEvent, TEST_WEBHOOK_SECRET } from '../helpers/stripe';

process.env.STRIPE_WEBHOOK_SECRET = TEST_WEBHOOK_SECRET;
process.env.STRIPE_SECRET_KEY = 'sk_test_placeholder';

async function post(request: Request): Promise<Response> {
  const { POST } = await import('../../src/app/api/stripe/webhook/route');
  return POST(request);
}

async function planOf(userId: string): Promise<string> {
  const [row] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  return row.plan;
}

describe('planForStatus', () => {
  it('treats active and trialing as pro', () => {
    expect(planForStatus('active')).toBe('pro');
    expect(planForStatus('trialing')).toBe('pro');
  });

  it('treats every terminal or delinquent status as free', () => {
    for (const status of ['canceled', 'unpaid', 'incomplete_expired', 'paused']) {
      expect(planForStatus(status)).toBe('free');
    }
  });

  it('keeps past_due on pro so a retryable payment does not cut off service', () => {
    expect(planForStatus('past_due')).toBe('pro');
  });

  it('defaults an unrecognised status to free', () => {
    expect(planForStatus('some_future_status')).toBe('free');
  });
});

describe('POST /api/stripe/webhook', () => {
  let userId: string;

  beforeEach(async () => {
    await truncateAll();
    userId = await createUser('hook@example.com');
    await linkCustomer(userId, 'cus_123');
  });

  it('rejects a payload with no signature', async () => {
    const res = await post(
      new Request('http://localhost/api/stripe/webhook', { method: 'POST', body: '{}' }),
    );
    expect(res.status).toBe(400);
  });

  it('rejects a payload signed with the wrong secret', async () => {
    const res = await post(
      signedWebhookRequest(subscriptionEvent('customer.subscription.updated'), 'whsec_wrong'),
    );
    expect(res.status).toBe(400);
    expect(await planOf(userId)).toBe('free');
  });

  it('promotes the user on an active subscription', async () => {
    const res = await post(signedWebhookRequest(subscriptionEvent('customer.subscription.updated')));
    expect(res.status).toBe(200);
    expect(await planOf(userId)).toBe('pro');
  });

  it('demotes the user when the subscription is deleted', async () => {
    await post(signedWebhookRequest(subscriptionEvent('customer.subscription.updated')));
    const res = await post(
      signedWebhookRequest(
        subscriptionEvent('customer.subscription.deleted', { status: 'canceled' }),
      ),
    );
    expect(res.status).toBe(200);
    expect(await planOf(userId)).toBe('free');
  });

  it('is idempotent when Stripe redelivers the same event', async () => {
    const event = subscriptionEvent('customer.subscription.updated');
    expect((await post(signedWebhookRequest(event))).status).toBe(200);
    expect((await post(signedWebhookRequest(event))).status).toBe(200);
    expect(await planOf(userId)).toBe('pro');
  });

  it('acknowledges an event type it does not handle', async () => {
    const res = await post(signedWebhookRequest(subscriptionEvent('invoice.upcoming')));
    expect(res.status).toBe(200);
  });
});
```

Returning `200` for unhandled types is deliberate: a non-2xx makes Stripe retry forever for events we will never act on.

- [ ] **Step 3: Run the test to verify it fails**

Run: `npm test -- tests/integration/webhook.test.ts`
Expected: FAIL — cannot resolve `../../src/billing/webhook-handlers`.

- [ ] **Step 4: Write the handlers**

`src/billing/webhook-handlers.ts`:

```ts
import type Stripe from 'stripe';
import { applySubscriptionState } from './subscription';
import { claimWebhookEvent } from './webhook-log';
import type { Plan } from './quota';

/**
 * The plan a Stripe subscription status entitles the user to.
 *
 * `past_due` stays on pro on purpose: Stripe retries a failed payment for
 * days, and cutting off a paying customer at the first decline costs more
 * in churn than the disputed usage is worth. `unpaid` — which Stripe sets
 * only after retries are exhausted — drops to free.
 */
export function planForStatus(status: string): Plan {
  return status === 'active' || status === 'trialing' || status === 'past_due' ? 'pro' : 'free';
}

function toDate(seconds: number | null | undefined): Date | null {
  return typeof seconds === 'number' ? new Date(seconds * 1000) : null;
}

export async function handleStripeEvent(event: Stripe.Event): Promise<void> {
  await claimWebhookEvent(event.id, async (tx) => {
    switch (event.type) {
      case 'customer.subscription.created':
      case 'customer.subscription.updated':
      case 'customer.subscription.deleted': {
        const subscription = event.data.object as Stripe.Subscription & {
          current_period_start?: number;
          current_period_end?: number;
        };
        const status =
          event.type === 'customer.subscription.deleted' ? 'canceled' : subscription.status;

        await applySubscriptionState(
          {
            stripeCustomerId: String(subscription.customer),
            stripeSubscriptionId: subscription.id,
            status,
            plan: planForStatus(status),
            currentPeriodStart: toDate(subscription.current_period_start),
            currentPeriodEnd: toDate(subscription.current_period_end),
          },
          tx,
        );
        break;
      }

      case 'checkout.session.completed': {
        const session = event.data.object as Stripe.Checkout.Session;
        if (!session.customer || !session.subscription) break;

        await applySubscriptionState(
          {
            stripeCustomerId: String(session.customer),
            stripeSubscriptionId: String(session.subscription),
            status: 'active',
            plan: 'pro',
            currentPeriodStart: null,
            currentPeriodEnd: null,
          },
          tx,
        );
        break;
      }

      default:
        // Acknowledged without action. Returning non-2xx would make Stripe
        // retry an event we will never handle.
        break;
    }
  });
}
```

- [ ] **Step 5: Write the route**

`src/app/api/stripe/webhook/route.ts`:

```ts
import type Stripe from 'stripe';
import { requireEnv, stripe } from '../../../../billing/stripe';
import { handleStripeEvent } from '../../../../billing/webhook-handlers';

export async function POST(req: Request): Promise<Response> {
  const signature = req.headers.get('stripe-signature');
  if (!signature) {
    return Response.json({ error: 'missing_signature' }, { status: 400 });
  }

  // The raw body is required for signature verification, so it is read as
  // text and never parsed before the signature is proven valid.
  const raw = await req.text();

  let event: Stripe.Event;
  try {
    event = await stripe().webhooks.constructEventAsync(
      raw,
      signature,
      requireEnv('STRIPE_WEBHOOK_SECRET'),
    );
  } catch (error) {
    console.error('[stripe] signature verification failed', error);
    return Response.json({ error: 'invalid_signature' }, { status: 400 });
  }

  try {
    await handleStripeEvent(event);
  } catch (error) {
    // A 500 tells Stripe to retry. The dedupe claim rolled back with the
    // failure, so the retry gets a real second attempt.
    console.error(`[stripe] handler failed for ${event.type} ${event.id}`, error);
    return Response.json({ error: 'handler_failed' }, { status: 500 });
  }

  return Response.json({ received: true });
}
```

- [ ] **Step 6: Run the test to verify it passes**

Run: `npm test -- tests/integration/webhook.test.ts`
Expected: PASS, ten tests.

- [ ] **Step 7: Commit**

```bash
git add -A
git commit -m "feat: add Stripe webhook endpoint

Signature is verified against the raw body before any parsing. Handlers
run inside the dedupe claim, so a redelivered event is a no-op and a
failed handler rolls back its claim and returns 500 for Stripe to retry.

past_due keeps the user on pro: Stripe retries failed payments for days,
and cutting off a paying customer at the first decline costs more in
churn than the disputed usage."
```

---

### Task 6: Checkout and Customer Portal

**Files:**
- Create: `src/app/api/stripe/checkout/route.ts`, `src/app/api/stripe/portal/route.ts`, `src/billing/customer.ts`
- Test: `tests/unit/customer.test.ts`

**Interfaces:**
- Consumes: `stripe`, `linkCustomer`, `getCustomerId`, `auth`, `getUserById`
- Produces: `ensureCustomer(userId: string, email: string, client: StripeLike): Promise<string>`

- [ ] **Step 1: Write the failing test**

`tests/unit/customer.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ensureCustomer } from '../../src/billing/customer';

const linked = new Map<string, string>();

vi.mock('../../src/billing/subscription', () => ({
  getCustomerId: async (userId: string) => linked.get(userId) ?? null,
  linkCustomer: async (userId: string, customerId: string) => {
    linked.set(userId, customerId);
  },
}));

function fakeStripe(id = 'cus_new') {
  const create = vi.fn(
    async (_params: { email: string }, _options: { idempotencyKey: string }) => ({ id }),
  );
  return { client: { customers: { create } }, create };
}

describe('ensureCustomer', () => {
  beforeEach(() => linked.clear());

  it('creates a Stripe customer the first time', async () => {
    const { client, create } = fakeStripe();
    const id = await ensureCustomer('user-1', 'a@example.com', client as never);
    expect(id).toBe('cus_new');
    expect(create).toHaveBeenCalledOnce();
  });

  it('reuses the stored customer instead of creating a second one', async () => {
    const first = fakeStripe('cus_first');
    await ensureCustomer('user-1', 'a@example.com', first.client as never);

    const second = fakeStripe('cus_second');
    const id = await ensureCustomer('user-1', 'a@example.com', second.client as never);

    expect(id).toBe('cus_first');
    expect(second.create).not.toHaveBeenCalled();
  });

  it('passes an idempotency key so a retried create cannot duplicate', async () => {
    const { client, create } = fakeStripe();
    await ensureCustomer('user-1', 'a@example.com', client as never);
    expect(create.mock.calls[0][1]).toMatchObject({ idempotencyKey: 'customer:user-1' });
  });
});
```

Duplicate Stripe customers for one user are a genuine production hazard: the user upgrades, the request retries, and they end up billed twice on two customer records. The idempotency key is what prevents it.

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -- tests/unit/customer.test.ts`
Expected: FAIL — cannot resolve `../../src/billing/customer`.

- [ ] **Step 3: Write the implementation**

`src/billing/customer.ts`:

```ts
import { getCustomerId, linkCustomer } from './subscription';

/** The slice of the Stripe client this module needs, so tests can supply a stub. */
export interface StripeLike {
  customers: {
    create(
      params: { email: string; metadata: Record<string, string> },
      options: { idempotencyKey: string },
    ): Promise<{ id: string }>;
  };
}

/**
 * The Stripe customer id for a user, creating one if absent.
 *
 * The idempotency key is derived from the user id, so a retried upgrade
 * cannot produce a second customer record for the same person — which
 * would split their billing history and can end in double charges.
 */
export async function ensureCustomer(
  userId: string,
  email: string,
  client: StripeLike,
): Promise<string> {
  const existing = await getCustomerId(userId);
  if (existing) {
    return existing;
  }

  const customer = await client.customers.create(
    { email, metadata: { userId } },
    { idempotencyKey: `customer:${userId}` },
  );

  await linkCustomer(userId, customer.id);
  return customer.id;
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npm test -- tests/unit/customer.test.ts`
Expected: PASS, three tests.

- [ ] **Step 5: Write the Checkout route**

`src/app/api/stripe/checkout/route.ts`:

```ts
import { auth } from '../../../../auth';
import { ensureCustomer } from '../../../../billing/customer';
import { proPriceId, requireEnv, stripe } from '../../../../billing/stripe';
import { getUserById } from '../../../../lib/user';

export async function POST(): Promise<Response> {
  const session = await auth();
  if (!session?.user?.id) {
    return Response.json({ error: 'unauthorized' }, { status: 401 });
  }

  const user = await getUserById(session.user.id);
  if (!user) {
    return Response.json({ error: 'unauthorized' }, { status: 401 });
  }

  if (user.plan === 'pro') {
    return Response.json({ error: 'already_subscribed' }, { status: 409 });
  }

  const client = stripe();
  const customerId = await ensureCustomer(user.id, user.email, client);
  const appUrl = requireEnv('APP_URL');

  const checkout = await client.checkout.sessions.create(
    {
      mode: 'subscription',
      customer: customerId,
      line_items: [
        { price: proPriceId(), quantity: 1 },
        { price: requireEnv('STRIPE_OVERAGE_PRICE_ID') },
      ],
      success_url: `${appUrl}/?upgraded=1`,
      cancel_url: `${appUrl}/upgrade`,
    },
    { idempotencyKey: `checkout:${user.id}:${proPriceId()}` },
  );

  if (!checkout.url) {
    return Response.json({ error: 'checkout_unavailable' }, { status: 502 });
  }

  return Response.json({ url: checkout.url });
}
```

The metered line item carries no `quantity` — Stripe rejects a quantity on metered prices, since usage comes from meter events.

- [ ] **Step 6: Write the Portal route**

`src/app/api/stripe/portal/route.ts`:

```ts
import { auth } from '../../../../auth';
import { getCustomerId } from '../../../../billing/subscription';
import { requireEnv, stripe } from '../../../../billing/stripe';

export async function POST(): Promise<Response> {
  const session = await auth();
  if (!session?.user?.id) {
    return Response.json({ error: 'unauthorized' }, { status: 401 });
  }

  const customerId = await getCustomerId(session.user.id);
  if (!customerId) {
    return Response.json({ error: 'no_customer' }, { status: 409 });
  }

  const portal = await stripe().billingPortal.sessions.create({
    customer: customerId,
    return_url: requireEnv('APP_URL'),
  });

  return Response.json({ url: portal.url });
}
```

- [ ] **Step 7: Typecheck and commit**

```bash
npx tsc --noEmit
git add -A
git commit -m "feat: add Checkout and Customer Portal routes

ensureCustomer keys customer creation on the user id, so a retried upgrade
cannot create a second customer record and split one person's billing
history across two."
```

---

### Task 7: Meter event sync

**Files:**
- Create: `src/billing/meter-sync.ts`
- Test: `tests/integration/meter-sync.test.ts`

**Interfaces:**
- Consumes: `db`, `usageEvents`, `subscriptions`, `BILLING`
- Produces: `syncMeterEvents(client: MeterClient, limit?: number): Promise<{ synced: number; skipped: number; failed: number }>`

- [ ] **Step 1: Write the failing test**

`tests/integration/meter-sync.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { and, eq, isNull } from 'drizzle-orm';
import { db } from '../../src/db';
import { usageEvents } from '../../src/db/schema';
import { syncMeterEvents } from '../../src/billing/meter-sync';
import { recordUsage } from '../../src/billing/usage';
import { linkCustomer } from '../../src/billing/subscription';
import { createUser, truncateAll } from '../helpers/db';

const MODEL = 'deepseek-v4-pro-free';

function meterClient(behaviour: 'ok' | 'fail' = 'ok') {
  const create = vi.fn(async () => {
    if (behaviour === 'fail') throw new Error('stripe unavailable');
    return { identifier: 'mev_1' };
  });
  return { client: { billing: { meterEvents: { create } } }, create };
}

async function unsyncedCount(): Promise<number> {
  const rows = await db
    .select({ id: usageEvents.id })
    .from(usageEvents)
    .where(isNull(usageEvents.syncedAt));
  return rows.length;
}

describe('syncMeterEvents', () => {
  let userId: string;

  beforeEach(async () => {
    await truncateAll();
    userId = await createUser('meter@example.com');
    await linkCustomer(userId, 'cus_123');
    await recordUsage({
      userId,
      requestId: 'req-1',
      model: MODEL,
      promptTokens: 100,
      completionTokens: 50,
      costNanos: 100 * 400 + 50 * 1190,
    });
  });

  it('sends one meter event per unsynced row', async () => {
    const { client, create } = meterClient();
    const result = await syncMeterEvents(client as never);

    expect(result.synced).toBe(1);
    expect(create).toHaveBeenCalledOnce();
    expect(create.mock.calls[0][0]).toMatchObject({
      event_name: 'chat_tokens',
      payload: { stripe_customer_id: 'cus_123', value: '150' },
    });
  });

  it('keys the Stripe call on request_id so a retry cannot double-bill', async () => {
    const { client, create } = meterClient();
    await syncMeterEvents(client as never);
    expect(create.mock.calls[0][1]).toMatchObject({ idempotencyKey: 'meter:req-1' });
  });

  it('stamps synced_at so the row is not sent twice', async () => {
    const { client } = meterClient();
    await syncMeterEvents(client as never);
    expect(await unsyncedCount()).toBe(0);

    const second = meterClient();
    const result = await syncMeterEvents(second.client as never);
    expect(result.synced).toBe(0);
    expect(second.create).not.toHaveBeenCalled();
  });

  it('leaves the row unsynced when Stripe fails, so the next pass retries', async () => {
    const { client } = meterClient('fail');
    const result = await syncMeterEvents(client as never);

    expect(result.failed).toBe(1);
    expect(result.synced).toBe(0);
    expect(await unsyncedCount()).toBe(1);
  });

  it('skips rows whose user has no Stripe customer', async () => {
    const orphanId = await createUser('orphan@example.com');
    await recordUsage({
      userId: orphanId,
      requestId: 'req-orphan',
      model: MODEL,
      promptTokens: 10,
      completionTokens: 10,
      costNanos: 10 * 400 + 10 * 1190,
    });

    const { client } = meterClient();
    const result = await syncMeterEvents(client as never);

    expect(result.synced).toBe(1);
    expect(result.skipped).toBe(1);

    const [orphanRow] = await db
      .select({ syncedAt: usageEvents.syncedAt })
      .from(usageEvents)
      .where(and(eq(usageEvents.requestId, 'req-orphan'), isNull(usageEvents.syncedAt)));
    expect(orphanRow).toBeDefined();
  });
});
```

The failure test is the important one. If the code stamped `synced_at` before Stripe confirmed, a transient outage would silently discard revenue with no trace.

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -- tests/integration/meter-sync.test.ts`
Expected: FAIL — cannot resolve `../../src/billing/meter-sync`.

- [ ] **Step 3: Write the implementation**

`src/billing/meter-sync.ts`:

```ts
import { eq, isNull } from 'drizzle-orm';
import { db } from '../db';
import { subscriptions, usageEvents } from '../db/schema';
import { BILLING } from './stripe';

/** The slice of the Stripe client this module needs, so tests can supply a stub. */
export interface MeterClient {
  billing: {
    meterEvents: {
      create(
        params: {
          event_name: string;
          payload: { stripe_customer_id: string; value: string };
          timestamp?: number;
        },
        options: { idempotencyKey: string },
      ): Promise<{ identifier?: string }>;
    };
  };
}

export interface SyncResult {
  synced: number;
  skipped: number;
  failed: number;
}

/**
 * Pushes unsynced ledger rows to the Stripe Billing Meter.
 *
 * Order matters: Stripe is called first and `synced_at` is stamped only
 * after it confirms. Stamping first would mean a transient Stripe outage
 * silently discarded revenue with no record that it happened.
 *
 * The Stripe idempotency key is the `request_id`, so a row retried after an
 * ambiguous failure is recognised by Stripe as the same event rather than
 * billed twice.
 */
export async function syncMeterEvents(
  client: MeterClient,
  limit = 500,
): Promise<SyncResult> {
  const pending = await db
    .select({
      id: usageEvents.id,
      requestId: usageEvents.requestId,
      promptTokens: usageEvents.promptTokens,
      completionTokens: usageEvents.completionTokens,
      createdAt: usageEvents.createdAt,
      customerId: subscriptions.stripeCustomerId,
    })
    .from(usageEvents)
    .leftJoin(subscriptions, eq(subscriptions.userId, usageEvents.userId))
    .where(isNull(usageEvents.syncedAt))
    .limit(limit);

  const result: SyncResult = { synced: 0, skipped: 0, failed: 0 };

  for (const row of pending) {
    if (!row.customerId) {
      // A free user who never opened Checkout has no Stripe customer. Their
      // usage stays in the ledger and syncs if they later upgrade.
      result.skipped += 1;
      continue;
    }

    const tokens = row.promptTokens + row.completionTokens;

    try {
      const event = await client.billing.meterEvents.create(
        {
          event_name: BILLING.meterEventName,
          payload: {
            stripe_customer_id: row.customerId,
            value: String(tokens),
          },
          timestamp: Math.floor(row.createdAt.getTime() / 1000),
        },
        { idempotencyKey: `meter:${row.requestId}` },
      );

      await db
        .update(usageEvents)
        .set({ syncedAt: new Date(), stripeMeterEventId: event.identifier ?? null })
        .where(eq(usageEvents.id, row.id));

      result.synced += 1;
    } catch (error) {
      console.error(`[meter-sync] failed for request ${row.requestId}`, error);
      result.failed += 1;
    }
  }

  return result;
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npm test -- tests/integration/meter-sync.test.ts`
Expected: PASS, five tests.

- [ ] **Step 5: Commit**

```bash
git add src/billing/meter-sync.ts tests/integration/meter-sync.test.ts
git commit -m "feat: add Stripe meter event sync

Stripe is called before synced_at is stamped. Stamping first would let a
transient outage discard revenue with no record. The request_id doubles as
the Stripe idempotency key, so an ambiguous retry is deduplicated by
Stripe rather than billed twice."
```

---

### Task 8: Reconciliation

**Files:**
- Create: `src/billing/reconcile.ts`
- Test: `tests/integration/reconcile.test.ts`

**Interfaces:**
- Consumes: `db`, `usageEvents`, `subscriptions`, `meterId`
- Produces:
  - `reconcileCustomer(client: SummaryClient, args: { customerId: string; userId: string; start: Date; end: Date }): Promise<Drift>`
  - `Drift = { customerId: string; localTokens: number; stripeTokens: number; differenceTokens: number; inSync: boolean }`

- [ ] **Step 1: Write the failing test**

`tests/integration/reconcile.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { reconcileCustomer } from '../../src/billing/reconcile';
import { recordUsage } from '../../src/billing/usage';
import { linkCustomer } from '../../src/billing/subscription';
import { createUser, truncateAll } from '../helpers/db';

const MODEL = 'deepseek-v4-pro-free';
const START = new Date('2026-08-01T00:00:00Z');
const END = new Date('2026-09-01T00:00:00Z');

function summaryClient(total: number) {
  return {
    billing: {
      meters: {
        listEventSummaries: vi.fn(async () => ({
          data: [{ aggregated_value: total }],
        })),
      },
    },
  };
}

describe('reconcileCustomer', () => {
  let userId: string;

  beforeEach(async () => {
    await truncateAll();
    userId = await createUser('recon@example.com');
    await linkCustomer(userId, 'cus_123');
    await recordUsage({
      userId,
      requestId: 'req-1',
      model: MODEL,
      promptTokens: 100,
      completionTokens: 50,
      costNanos: 100 * 400 + 50 * 1190,
      createdAt: new Date('2026-08-15T00:00:00Z'),
    });
  });

  const args = () => ({ customerId: 'cus_123', userId, start: START, end: END });

  it('reports in sync when the totals agree', async () => {
    const drift = await reconcileCustomer(summaryClient(150) as never, args());
    expect(drift).toMatchObject({ localTokens: 150, stripeTokens: 150, differenceTokens: 0, inSync: true });
  });

  it('reports drift when Stripe is behind', async () => {
    const drift = await reconcileCustomer(summaryClient(100) as never, args());
    expect(drift.differenceTokens).toBe(50);
    expect(drift.inSync).toBe(false);
  });

  it('reports drift when Stripe is ahead', async () => {
    const drift = await reconcileCustomer(summaryClient(200) as never, args());
    expect(drift.differenceTokens).toBe(-50);
    expect(drift.inSync).toBe(false);
  });

  it('counts only usage inside the window', async () => {
    await recordUsage({
      userId,
      requestId: 'req-outside',
      model: MODEL,
      promptTokens: 1000,
      completionTokens: 0,
      costNanos: 1000 * 400,
      createdAt: new Date('2026-07-15T00:00:00Z'),
    });

    const drift = await reconcileCustomer(summaryClient(150) as never, args());
    expect(drift.localTokens).toBe(150);
    expect(drift.inSync).toBe(true);
  });

  it('treats an empty Stripe summary as zero rather than throwing', async () => {
    const client = {
      billing: { meters: { listEventSummaries: vi.fn(async () => ({ data: [] })) } },
    };
    const drift = await reconcileCustomer(client as never, args());
    expect(drift.stripeTokens).toBe(0);
    expect(drift.differenceTokens).toBe(150);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -- tests/integration/reconcile.test.ts`
Expected: FAIL — cannot resolve `../../src/billing/reconcile`.

- [ ] **Step 3: Write the implementation**

`src/billing/reconcile.ts`:

```ts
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
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npm test -- tests/integration/reconcile.test.ts`
Expected: PASS, five tests.

- [ ] **Step 5: Commit**

```bash
git add src/billing/reconcile.ts tests/integration/reconcile.test.ts
git commit -m "feat: add local-versus-Stripe reconciliation

Reports drift rather than repairing it. Auto-correcting would hide the bug
that caused the divergence, and in billing the divergence is the signal
worth keeping."
```

---

### Task 9: Scheduled job endpoint and upgrade UI

**Files:**
- Create: `src/app/api/cron/route.ts`, `src/app/upgrade/page.tsx`, `src/app/upgrade/upgrade-button.tsx`
- Modify: `src/app/chat-client.tsx` (upgrade link when at limit)
- Test: `tests/unit/cron-auth.test.ts`

**Interfaces:**
- Consumes: `syncMeterEvents`, `reconcileCustomer`, `stripe`, `currentPeriod`
- Produces: `isAuthorizedCron(header: string | null, secret: string): boolean`, `GET /api/cron`

- [ ] **Step 1: Write the failing test**

`tests/unit/cron-auth.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { isAuthorizedCron } from '../../src/app/api/cron/auth';

describe('isAuthorizedCron', () => {
  it('accepts the correct bearer token', () => {
    expect(isAuthorizedCron('Bearer s3cret', 's3cret')).toBe(true);
  });

  it('rejects a wrong token', () => {
    expect(isAuthorizedCron('Bearer wrong', 's3cret')).toBe(false);
  });

  it('rejects a missing header', () => {
    expect(isAuthorizedCron(null, 's3cret')).toBe(false);
  });

  it('rejects a bare token with no scheme', () => {
    expect(isAuthorizedCron('s3cret', 's3cret')).toBe(false);
  });

  it('rejects when the configured secret is empty', () => {
    expect(isAuthorizedCron('Bearer ', '')).toBe(false);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -- tests/unit/cron-auth.test.ts`
Expected: FAIL — cannot resolve `../../src/app/api/cron/auth`.

- [ ] **Step 3: Write the authorization helper**

`src/app/api/cron/auth.ts`:

```ts
import { timingSafeEqual } from 'node:crypto';

/**
 * Whether a request carries the configured cron bearer token.
 *
 * Compared in constant time. The endpoint triggers billing work, so a
 * timing oracle on the secret is worth closing even though the window is
 * small.
 */
export function isAuthorizedCron(header: string | null, secret: string): boolean {
  if (!header || !secret) return false;
  if (!header.startsWith('Bearer ')) return false;

  const provided = Buffer.from(header.slice('Bearer '.length));
  const expected = Buffer.from(secret);

  if (provided.length !== expected.length) return false;
  return timingSafeEqual(provided, expected);
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npm test -- tests/unit/cron-auth.test.ts`
Expected: PASS, five tests.

- [ ] **Step 5: Write the cron route**

`src/app/api/cron/route.ts`:

```ts
import { eq } from 'drizzle-orm';
import { db } from '../../../db';
import { subscriptions, users } from '../../../db/schema';
import { currentPeriod } from '../../../billing/period';
import { reconcileCustomer } from '../../../billing/reconcile';
import { syncMeterEvents } from '../../../billing/meter-sync';
import { requireEnv, stripe } from '../../../billing/stripe';
import { isAuthorizedCron } from './auth';

export async function GET(req: Request): Promise<Response> {
  if (!isAuthorizedCron(req.headers.get('authorization'), requireEnv('CRON_SECRET'))) {
    return Response.json({ error: 'unauthorized' }, { status: 401 });
  }

  const client = stripe();
  const sync = await syncMeterEvents(client);

  const billable = await db
    .select({
      userId: subscriptions.userId,
      customerId: subscriptions.stripeCustomerId,
      createdAt: users.createdAt,
    })
    .from(subscriptions)
    .innerJoin(users, eq(users.id, subscriptions.userId));

  const drifts = [];
  for (const row of billable) {
    const period = currentPeriod(row.createdAt, new Date());
    const drift = await reconcileCustomer(client, {
      customerId: row.customerId,
      userId: row.userId,
      start: period.start,
      end: period.end,
    });

    if (!drift.inSync) {
      console.error(
        `[reconcile] drift for ${drift.customerId}: local ${drift.localTokens}, ` +
          `Stripe ${drift.stripeTokens}, difference ${drift.differenceTokens}`,
      );
      drifts.push(drift);
    }
  }

  return Response.json({ sync, checked: billable.length, drifts });
}
```

Drift is logged at error level and returned in the response body. It is not repaired — see `reconcile.ts` for why.

- [ ] **Step 6: Write the upgrade page**

`src/app/upgrade/upgrade-button.tsx`:

```tsx
'use client';

import { useState } from 'react';

export function UpgradeButton() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function startCheckout() {
    setPending(true);
    setError(null);

    const res = await fetch('/api/stripe/checkout', { method: 'POST' });
    if (!res.ok) {
      setError('Could not start checkout. Try again in a moment.');
      setPending(false);
      return;
    }

    const { url } = (await res.json()) as { url: string };
    window.location.href = url;
  }

  return (
    <div className="flex flex-col gap-2">
      <button
        onClick={() => void startCheckout()}
        disabled={pending}
        className="rounded bg-black px-4 py-2 text-white disabled:opacity-40"
      >
        {pending ? 'Starting checkout…' : 'Upgrade to Pro'}
      </button>
      {error && <p className="text-sm text-amber-700">{error}</p>}
    </div>
  );
}
```

`src/app/upgrade/page.tsx`:

```tsx
import { redirect } from 'next/navigation';
import { auth } from '../../auth';
import { PLAN_LIMITS } from '../../billing/quota';
import { getUserById } from '../../lib/user';
import { UpgradeButton } from './upgrade-button';

export default async function UpgradePage() {
  const session = await auth();
  if (!session?.user?.id) redirect('/signin');

  const user = await getUserById(session.user.id);
  if (!user) redirect('/signin');

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-6 p-6">
      <div>
        <h1 className="text-2xl font-semibold">Pro</h1>
        <p className="mt-1 text-neutral-500">
          $9 per month, {PLAN_LIMITS.pro.toLocaleString()} tokens included, then $2.00 per
          million.
        </p>
      </div>

      {user.plan === 'pro' ? (
        <p className="rounded bg-neutral-100 px-3 py-2 text-sm">
          You are already on Pro. Manage billing from the customer portal.
        </p>
      ) : (
        <UpgradeButton />
      )}
    </main>
  );
}
```

- [ ] **Step 7: Link to upgrade from the quota message**

In `src/app/chat-client.tsx`, replace the error paragraph:

```tsx
      {chatError && (
        <p className="rounded bg-amber-100 px-3 py-2 text-sm text-amber-900">{chatError}</p>
      )}
```

with:

```tsx
      {chatError && (
        <div className="rounded bg-amber-100 px-3 py-2 text-sm text-amber-900">
          <p>{chatError}</p>
          {atLimit && (
            <a href="/upgrade" className="mt-1 inline-block font-medium underline">
              Upgrade to Pro
            </a>
          )}
        </div>
      )}
```

- [ ] **Step 8: Verify the whole suite and build**

```bash
npm test && npx tsc --noEmit && npx eslint src tests --max-warnings=0 && npm run build
```

Expected: tests pass, no type errors, no lint findings, build succeeds.

- [ ] **Step 9: Commit**

```bash
git add -A
git commit -m "feat: add cron endpoint and upgrade flow

The cron bearer token is compared in constant time; the endpoint triggers
billing work, so a timing oracle is worth closing. Drift is logged and
returned, never silently repaired."
```

---

### Task 10: Live verification against Stripe test mode

**Files:** none — this exercises the running system.

Requires Task 2 complete and `stripe listen` running.

- [ ] **Step 1: Start the app and webhook forwarding**

Terminal one:

```bash
npm run dev
```

Terminal two, with the port the dev server reported:

```bash
stripe listen --forward-to localhost:3000/api/stripe/webhook
```

- [ ] **Step 2: Upgrade through Checkout**

Sign in, visit `/upgrade`, and click Upgrade to Pro. On Stripe's page use test card `4242 4242 4242 4242`, any future expiry, any CVC, any postcode.

Expected: redirect back to `/?upgraded=1`, and `stripe listen` shows `checkout.session.completed` and `customer.subscription.created` forwarded with `200`.

Confirm the plan changed:

```bash
psql -d ai_chat_saas -tAc "select email, plan from users"
```

Expected: `pro`.

- [ ] **Step 3: Confirm webhook redelivery is a no-op**

```bash
stripe events resend EVENT_ID_FROM_THE_LISTEN_OUTPUT
```

Expected: `200`, plan still `pro`, and exactly one row in `processed_webhooks` for that event id:

```bash
psql -d ai_chat_saas -tAc "select count(*) from processed_webhooks where stripe_event_id = 'EVENT_ID'"
```

- [ ] **Step 4: Send chat traffic and sync it**

Send two or three chat messages, then run the cron endpoint with the secret from `.env.local`:

```bash
curl -s -H "authorization: Bearer $(grep '^CRON_SECRET=' .env.local | cut -d= -f2)" \
  http://localhost:3000/api/cron | python3 -m json.tool
```

Expected: `sync.synced` equals the number of messages sent, `sync.failed` is `0`, and `drifts` is empty.

Confirm every row is stamped:

```bash
psql -d ai_chat_saas -tAc "select count(*) from usage_events where synced_at is null"
```

Expected: `0`.

- [ ] **Step 5: Prove the meter received the usage**

```bash
stripe billing meter-event-summaries list \
  --meter "$(grep '^STRIPE_METER_ID=' .env.local | cut -d= -f2)" \
  --customer CUS_ID_FROM_DATABASE \
  --start-time "$(date -u -v-1d +%s)" \
  --end-time "$(date -u -v+1d +%s)"
```

Expected: an `aggregated_value` equal to total tokens across the messages sent.

- [ ] **Step 6: Prove drift is detected**

Inject a discrepancy the sync cannot explain, then re-run reconciliation:

```bash
psql -d ai_chat_saas -c "insert into usage_events (user_id, request_id, model, prompt_tokens, completion_tokens, cost_nanos, synced_at) select id, 'drift-probe', 'deepseek-v4-pro-free', 5000, 0, 2000000, now() from users where plan='pro'"
```

Marking it already synced means the sync pass will not send it, so local exceeds Stripe by 5,000 tokens.

```bash
curl -s -H "authorization: Bearer $(grep '^CRON_SECRET=' .env.local | cut -d= -f2)" \
  http://localhost:3000/api/cron | python3 -m json.tool
```

Expected: `drifts` contains one entry with `differenceTokens: 5000`, and the server log carries a `[reconcile] drift` line.

Clean up:

```bash
psql -d ai_chat_saas -c "delete from usage_events where request_id = 'drift-probe'"
```

- [ ] **Step 7: Commit any fixes and record results**

If steps 2–6 required code changes, commit them and note what differed in a "Deviations recorded during execution" section at the end of this plan.

---

## Deviation from the spec: no Playwright end-to-end test

The spec calls for one Playwright flow running through Stripe Checkout. Task 10 verifies that same path by hand instead.

Checkout renders on Stripe's own domain, which a browser test cannot control or stub. Driving it means automating a third party's UI, and such tests break whenever that UI changes — for reasons that have nothing to do with this codebase. The failure mode is a red build nobody trusts, which is worse than no test.

Everything on our side of that boundary is covered automatically: webhook signature rejection, dedupe under redelivery, handler rollback, meter-sync retry and idempotency, and drift detection all run offline with locally signed payloads and a stubbed SDK. What Task 10 covers manually is exactly the part we do not own.

If this build later needs an automated gate on the full flow, the cheaper option is driving the Stripe API directly — create a subscription through the SDK in test mode and assert the resulting webhooks — rather than clicking through a hosted page.

## Definition of done

- [ ] `npm test` passes with no live Stripe calls
- [ ] `npx tsc --noEmit` and `eslint --max-warnings=0` are clean
- [ ] `npm run build` succeeds
- [ ] Checkout upgrades a user to pro and chat is no longer blocked
- [ ] A redelivered webhook changes nothing and leaves one `processed_webhooks` row
- [ ] A failing webhook handler leaves no dedupe row, so the retry works
- [ ] Every synced `usage_events` row has both `synced_at` and `stripe_meter_event_id`
- [ ] A Stripe outage during sync leaves rows unsynced rather than losing them
- [ ] Injected drift is detected and reported with both totals

## Deferred to Plan 3 (deploy)

GitHub OAuth replacing the development credentials provider, Neon database, Vercel deployment, Vercel Cron pointed at `/api/cron`, and a production Stripe webhook endpoint replacing `stripe listen`.
