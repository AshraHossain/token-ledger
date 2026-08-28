# token-ledger

Usage-based billing for an AI chat product, done correctly: an append-only token ledger, idempotent Stripe meter sync, and drift reconciliation between the two.

The chat interface and the authentication are deliberately ordinary — library code, no cleverness. The engineering is in the money path.

## The problem this is about

Metered billing looks simple until it meets reality. The provider retries. Stripe delivers the same webhook twice. A sync pass dies halfway through. A month boundary lands on the 31st in February. Every one of those has a wrong answer that silently costs someone money, and none of them show up in a happy-path demo.

This repository is a worked answer to that class of problem.

## Invariants

These are the properties the code is built to hold, and each one is enforced by a mechanism rather than by care.

| Invariant | Mechanism |
|---|---|
| One completed request bills exactly once | `UNIQUE (request_id)` + `ON CONFLICT DO NOTHING` — not check-then-insert, which races |
| A redelivered Stripe webhook changes nothing | dedupe row committed *inside* the handler's transaction |
| A crashed webhook handler can be retried | its dedupe claim rolls back with it, so the retry is a real second attempt |
| A Stripe outage never loses revenue | `synced_at` is stamped only after Stripe confirms, never before |
| An ambiguous sync retry never double-bills | `request_id` doubles as the Stripe idempotency key |
| Money never accumulates rounding error | integer nano-dollars (1e-9 USD); no floats anywhere in the cost path |
| An over-quota user costs nothing | quota is checked *before* the provider call, not during the stream |
| Local and Stripe totals disagreeing is visible | nightly reconciliation reports drift with both figures |

The last one is the point of the whole exercise. Reconciliation **reports and does not repair** — auto-correcting would hide the bug that caused the divergence, and in a billing system the divergence is the signal worth keeping.

## Decisions worth explaining

**Nano-dollars, not micro.** At $0.10 per million input tokens, one token costs 0.1 micro-dollars — fractional, so every total inherits rounding drift. In nano-dollars every per-token rate is a whole number and totals are exact.

**Token counts come from the provider, never from a local tokenizer.** An estimate diverges from what you would actually be charged, and that divergence compounds silently across every request. When the provider omits usage entirely, **nothing is billed** and the gap is logged — an unbilled request is visible in reconciliation, a fabricated one is not.

**Quota is enforced pre-flight, not mid-stream.** Once tokens are streaming they cannot be un-sent; aborting destroys work the user is already owed while the provider has already done it. Worst-case overage per request is bounded by `maxOutputTokens`, and that bound is the mechanism rather than a gap in it.

**`past_due` keeps a customer on their paid plan.** Stripe retries failed cards for days. Cutting off a paying customer at the first decline costs more in churn than the disputed usage is worth. `unpaid` — set only once retries are exhausted — drops them.

**Plan lives on one table.** An earlier revision carried `plan` on both `users` and `subscriptions`. Two columns holding one fact drift, and drift in the billing path is exactly the failure this project exists to make visible.

**Retired model rates are kept, not deleted.** The provider stopped serving a model that existing ledger rows reference. Its rate entry stays so those rows remain priceable — a ledger you can no longer evaluate is not an audit trail.

## Architecture

```
POST /api/chat
  ├─ auth
  ├─ pre-flight quota check ──── over limit? 402, no provider call
  ├─ stream from provider (OpenAI-compatible gateway)
  └─ onEnd: append usage_event  (idempotent on request_id)

GET /api/cron  (daily)
  ├─ meter sync:    unsynced rows ──► Stripe Billing Meter
  └─ reconciliation: local totals vs Stripe meter summaries ──► drift report

POST /api/stripe/webhook
  └─ verify signature on raw body ──► dedupe claim ──► apply state (one transaction)
```

`usage_events` is append-only. The only permitted update stamps `synced_at` and `stripe_meter_event_id`.

## Stack

Next.js 16 (App Router) · TypeScript · Postgres + Drizzle · Auth.js · Vercel AI SDK 7 · Stripe Billing Meters · Vitest

## Running locally

Requires Postgres and Node 20+.

```bash
npm install
createdb token_ledger && createdb token_ledger_test
cp .env.example .env.local     # then fill in the values
npm run db:migrate && npm run db:migrate:test
npm run dev
```

Tests run against a **separate database** so the suite's truncations can never destroy the data you are developing against:

```bash
npm test
```

No test makes a live network call. Stripe webhook signatures are generated locally with the SDK's own signing helper, and the SDK is stubbed elsewhere — the full billing suite runs without a Stripe account.

## Status

The ledger, quota enforcement, and streaming are verified end to end against a live provider. The Stripe billing path — webhooks, meter sync, reconciliation, Checkout — is complete and covered by tests, but has not yet been exercised against a live Stripe test-mode account. That step and deployment are written up in `docs/superpowers/plans/`.

## Deliberately not built

No organizations or teams, no row-level security, no RAG, no admin dashboard, no rate limiting beyond quota, no Content-Security-Policy yet.

Each is an additive change rather than a rewrite, and each is recorded as a decision in `docs/superpowers/specs/` rather than left as an unexplained gap. A CSP in particular is absent on purpose: one that is wrong either breaks the app or gets weakened to `unsafe-inline` until it means nothing.

## Repository layout

```
src/billing/      rates, period math, quota, ledger, Stripe sync, reconciliation
src/app/api/      chat, usage, Stripe webhook/checkout/portal, cron
docs/superpowers/ design spec and the implementation plans this was built from
tests/            unit tests for pure logic, integration tests against real Postgres
```

The specs and plans are committed alongside the code. They record what was decided and why, including the corrections made mid-build.
