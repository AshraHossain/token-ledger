# AI Chat SaaS — Design Spec

**Date:** 2026-08-20
**Status:** Approved for planning
**Author:** Ashrafuzzaman Hossain (with Claude)

## Purpose

A portfolio-grade AI chat SaaS whose showcase subsystem is **usage metering wired to real billing**. The chat surface and authentication are deliberately boring, library-provided code. The engineering signal lives in the money path: token accounting, idempotent delivery to Stripe, and drift reconciliation between a local ledger and the billing provider.

Reviewers should come away with: *this person can make usage-based billing correct under retries, webhook replays, and partial failures.*

### Non-goals

This is not a product seeking paying users. It optimizes for demonstrable correctness in one subsystem, not feature breadth.

## Constraints

- **LLM provider:** Nara Router, free tier, base URL `https://router.bynara.id/v1`, model `qwen-3.8-max-free` (1M context).
  - Originally specified `deepseek-v4-pro-free`. Nara's dashboard listed it, but the account's `/v1/models` endpoint no longer serves that id, so it was swapped for a free model that is actually available. Its rate entry is retained in `MODEL_RATES` so historical ledger rows stay priceable — a ledger you can no longer evaluate is not an audit trail.
- **Cost of operation:** near zero. Nara's free tier bills nothing, but publishes per-model rates. We meter against those published rates, so the billing arithmetic is genuinely correct while actual spend stays at zero.
- **Single developer, single repo, single deploy target.**

## Stack

| Concern | Choice | Rationale |
|---|---|---|
| Framework | Next.js 16 (App Router), TypeScript | One repo, one deploy, streaming-native |
| Database | Postgres 16 — local for dev, Neon for deploy — + Drizzle ORM | Typed migrations; SQL remains readable. Local Postgres is already running on this machine, so dev needs no signup |
| Auth | `next-auth@5` (beta). Dev-only credentials provider first, GitHub OAuth added at deploy | Hand-rolled auth is a negative signal to reviewers. Dev provider keeps phase one free of external account setup |
| LLM client | Vercel AI SDK v7 + `@ai-sdk/openai-compatible` | Nara is OpenAI-shaped; no bespoke HTTP client |
| Billing | Stripe Checkout + Customer Portal + Billing Meters | Portal covers card updates and cancellation for free |
| Styling | Tailwind | Not the point of this build |
| Hosting | Vercel | Cron jobs included; matches the framework |

### Deliberately out of scope

Organizations and teams, row-level security, RAG or document upload, admin dashboard, transactional email, rate limiting beyond quota enforcement, internationalization.

Each of these is an additive schema or route change, not a rewrite. Multi-tenancy in particular is a `org_id` column and a scoping predicate — noted here so the omission reads as a decision rather than an oversight.

## Data model

Six tables.

### `users`
```
id         uuid pk
email      text UNIQUE NOT NULL
plan       text NOT NULL DEFAULT 'free'
created_at timestamptz NOT NULL
```

No Auth.js database adapter. The credentials provider requires JWT sessions, which makes the adapter's `accounts`/`sessions`/`verification_tokens` tables dead weight, so the app owns this table directly. `created_at` is the billing period anchor. `plan` is authoritative — see below.

### `conversations`
```
id            uuid pk
user_id       uuid fk -> users
title         text
created_at    timestamptz
updated_at    timestamptz
```

### `messages`
```
id              uuid pk
conversation_id uuid fk -> conversations
role            text  -- 'user' | 'assistant' | 'system'
content         text
created_at      timestamptz
```

### `usage_events`
Append-only. Rows are never updated except to stamp `synced_at` and `stripe_meter_event_id` after successful delivery to Stripe.

```
id                    uuid pk
user_id               uuid fk -> users
request_id            text UNIQUE NOT NULL
model                 text NOT NULL
prompt_tokens         integer NOT NULL
completion_tokens     integer NOT NULL
cost_nanos            bigint NOT NULL
created_at            timestamptz NOT NULL
stripe_meter_event_id text NULL
synced_at             timestamptz NULL
```

The `UNIQUE` constraint on `request_id` is the idempotency mechanism. A retried request that reaches `onFinish` twice produces one row, not two.

**Currency units:** costs are stored as integer **nano-dollars** (1e-9 USD), never floats. At `qwen-3.8-max-free` rates, one input token costs 100 nanos and one output token 300 nanos — exact integers. Micro-dollars would force fractional values and reintroduce rounding drift, which is precisely the class of bug this subsystem exists to demonstrate control over.

### `subscriptions`
```
user_id                uuid pk fk -> users
stripe_customer_id     text NOT NULL
stripe_subscription_id text NULL
status                 text NOT NULL  -- mirrors Stripe subscription status
current_period_start   timestamptz NULL
current_period_end     timestamptz NULL
```

Free-plan users have a `stripe_customer_id` but no subscription. Their billing period is a calendar month anchored to account creation.

**Plan lives on `users`, not here.** An earlier revision carried `plan` on both tables; two columns holding one fact drift, and drift in the billing path is the failure this project exists to make visible. The quota hot path reads `users.plan` on every request and should not join. Webhooks write both tables in one transaction, so the value cannot lag the subscription that justifies it.

### `processed_webhooks`
```
stripe_event_id text pk
processed_at    timestamptz NOT NULL
```

Stripe delivers at least once. This table makes handlers exactly-once in effect.

## Rates and plans

A `MODEL_RATES` constant maps model ID to input and output nano-dollars per token, seeded from Nara's published pricing:

```
qwen-3.8-max-free:    input 100, output  300, cache 10
deepseek-v4-pro-free: input 400, output 1190, cache 10  (retired, kept for old rows)
```

The cache rate is recorded now but unused until the cached-token refinement described below lands.

Rates live in code, not the database. They change rarely, and a code change gives us review and version history for free. When rates need to vary per customer, that becomes a table — not before.

| Plan | Price | Included | Overage |
|---|---|---|---|
| Free | $0 | 100,000 tokens / month | Hard stop |
| Pro | $9 / month | 2,000,000 tokens | $2.00 per 1M tokens, metered |

Overage is priced as a single blended rate rather than split input/output. Users cannot predict their input/output ratio, so a blended rate is the honest thing to put on a pricing page.

## Request flow

For each `POST /api/chat`:

1. **Authenticate.** No session, `401`.
2. **Pre-flight quota check.** Sum `prompt_tokens + completion_tokens` from `usage_events` for the user's current billing period. If the user is over their allowance and on the Free plan, return `402 Payment Required` **before any call to Nara is made**. Pro users are never blocked; their overage meters instead.
3. **Stream.** Call Nara through the AI SDK with an explicit `max_tokens` cap.
4. **Record.** In the stream's `onEnd` callback, insert a `usage_event` using the request's `request_id`, with token counts taken from the provider-reported `totalUsage`. Compute `cost_nanos` from `MODEL_RATES`. Insert uses `ON CONFLICT (request_id) DO NOTHING`.
5. **Sync.** A background job selects rows where `synced_at IS NULL`, posts each to the Stripe Billing Meter as a meter event with the Stripe idempotency key set to `request_id`, then stamps `stripe_meter_event_id` and `synced_at`.
6. **Reconcile.** A daily cron sums local `usage_events` for the current period and compares against Stripe's meter event summary for the same window. Any difference is logged as drift with both figures and the offending period.

### Token counts come from the provider

Token counts are read from the AI SDK's `totalUsage.inputTokens` and `totalUsage.outputTokens`, which carry the provider's own reported figures. They are never estimated with a local tokenizer. Local estimates diverge from what the provider would actually charge, and that divergence compounds silently across every request.

Both fields are typed `number | undefined` — a provider is free to omit usage entirely. When either is `undefined`, **no `usage_event` is written and an error is logged**. Billing a guessed number is worse than not billing at all, and a missing row is visible in reconciliation while a fabricated one is not.

**Cached input tokens (deliberate simplification):** Nara prices cached input separately ($0.01/1M vs $0.10/1M for `qwen-3.8-max-free`). Version one charges all input tokens at the full input rate, which over-bills a cache hit. The ceiling is known and the upgrade path is one branch: read `inputTokenDetails.noCacheTokens`, bill the remainder at `CACHE_RATE`. Deferred until conversations are long enough for caching to matter.

### Enforcement is pre-flight, by design

Quota is enforced before the stream starts, not during it. Once tokens are streaming they cannot be un-sent — aborting mid-response destroys work the user is already owed while the provider has already done the work. Worst-case overage per request is therefore bounded by the `max_tokens` cap, and that bound is the mechanism, not a gap in it.

### Failure behavior

- **Nara call fails:** no `usage_event` is written. Nothing was consumed, nothing is billed.
- **Provider omits usage:** no `usage_event` is written, error logged. Never bill an estimate.
- **Stream succeeds, insert fails:** usage is lost in the user's favor. Logged as an error. Preferred over the alternative of billing for work we cannot prove happened.
- **Insert succeeds, Stripe sync fails:** the row stays unsynced and is retried by the next sync pass. This is why `synced_at` is nullable rather than the row being written only on success.
- **Duplicate delivery to Stripe:** prevented by the idempotency key; Stripe returns the original event.

## Webhooks

`POST /api/stripe/webhook`, signature-verified against `STRIPE_WEBHOOK_SECRET`. Unverified requests are rejected before parsing.

Handled events:

| Event | Effect |
|---|---|
| `checkout.session.completed` | Attach `stripe_subscription_id`, set plan to `pro` |
| `customer.subscription.updated` | Sync `status` and period boundaries |
| `customer.subscription.deleted` | Downgrade plan to `free` |
| `invoice.paid` | Mark subscription active |
| `invoice.payment_failed` | Mark subscription past due |

Every handler first checks `processed_webhooks` for the event ID and returns `200` immediately if present. Insert of the event ID and the state change occur in one transaction.

## Testing

**Unit**
- Cost calculation across token counts including zero and large values
- Billing period boundary math, including month-length edges
- Quota arithmetic for both plans

**Integration**
- Inserting the same `request_id` twice yields exactly one row
- Replaying an identical Stripe webhook event yields exactly one state change
- Reconciliation detects an injected discrepancy between local and Stripe totals

**End-to-end (Playwright), one flow**
Sign up → send a chat message → exhaust the free quota → receive `402` → complete Stripe Checkout with a test card → chat resumes.

Stripe interactions in tests use Stripe CLI fixtures. No test makes a live billing call.

## Environment

Required in `.env.local`, never committed:

```
DATABASE_URL
AUTH_SECRET
AUTH_GITHUB_ID
AUTH_GITHUB_SECRET
NARA_API_KEY
NARA_BASE_URL
STRIPE_SECRET_KEY
STRIPE_WEBHOOK_SECRET
STRIPE_PRO_PRICE_ID
STRIPE_METER_EVENT_NAME
```

`NARA_BASE_URL` is to be confirmed from the Nara Router dashboard's API keys page before the provider is configured.

## Success criteria

1. A user can sign in, chat with `deepseek-v4-pro-free`, and see streamed responses.
2. Every completed request produces exactly one `usage_event`, even under retry.
3. A free user is blocked at `402` on exceeding 100k tokens, before any provider call.
4. Checkout upgrades the user and unblocks chat.
5. Local usage totals and Stripe meter totals agree, and disagreement is detected and logged rather than passing silently.
6. Test suite passes with no live Stripe calls.
