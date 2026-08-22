# Deployment Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to work through this plan. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Put the app on the public internet with real authentication, a hosted database, scheduled reconciliation, and a production Stripe webhook endpoint.

**Shape:** This is mostly configuration, not code. Only two tasks change source: adding the GitHub OAuth provider, and adding security headers. The rest is account setup and wiring, so it is written as a runbook rather than a TDD plan — writing failing tests for "did you paste the environment variable" would be ceremony.

**Spec:** `docs/superpowers/specs/2026-08-20-ai-chat-saas-design.md`

**Predecessors:** Plan 1 and Plan 2, both merged to `master`.

## Global Constraints

- **The dev credentials provider must never authenticate in production.** It already throws when `NODE_ENV === 'production'`; Task 1 additionally removes it from the provider list there.
- **Secrets are set in the Vercel dashboard or CLI, never committed.** `.env.local` stays local and gitignored.
- **`AUTH_SECRET` in production is a fresh value**, not the one from `.env.local`.
- **Stripe stays in test mode** unless you deliberately decide to take real money, which is a separate decision with tax and legal consequences outside this plan's scope.

## Prerequisites

Accounts needed, all with usable free tiers: GitHub (have), Vercel, Neon, Stripe (test mode, from Plan 2 Task 2).

---

### Task 1: GitHub OAuth provider

**Files:**
- Modify: `src/auth.ts`
- Test: `tests/unit/auth-providers.test.ts`

- [ ] **Step 1: Register the OAuth application**

Go to GitHub → Settings → Developer settings → OAuth Apps → New OAuth App.

- Application name: anything
- Homepage URL: `https://YOUR-APP.vercel.app` (fill in after Task 3; `http://localhost:3000` is fine for now)
- Authorization callback URL: `https://YOUR-APP.vercel.app/api/auth/callback/github`

Register a **second** OAuth app for local development with callback `http://localhost:3000/api/auth/callback/github`. One app cannot serve both origins cleanly, and sharing one between local and production means a local misconfiguration can lock out production sign-in.

Copy the client id and generate a client secret.

- [ ] **Step 2: Write the failing test**

`tests/unit/auth-providers.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { providerIdsFor } from '../../src/auth-providers';

describe('providerIdsFor', () => {
  it('offers GitHub in production', () => {
    expect(providerIdsFor('production')).toContain('github');
  });

  it('never offers the development provider in production', () => {
    expect(providerIdsFor('production')).not.toContain('dev');
  });

  it('offers both in development so local work needs no OAuth round trip', () => {
    expect(providerIdsFor('development')).toContain('dev');
    expect(providerIdsFor('development')).toContain('github');
  });

  it('treats an unknown environment as production, failing closed', () => {
    expect(providerIdsFor('staging')).not.toContain('dev');
  });
});
```

The last case is the point: an unrecognised `NODE_ENV` must not accidentally enable password-free sign-in.

- [ ] **Step 3: Run the test to verify it fails**

Run: `npm test -- tests/unit/auth-providers.test.ts`
Expected: FAIL — cannot resolve `../../src/auth-providers`.

- [ ] **Step 4: Write the provider selector**

`src/auth-providers.ts`:

```ts
export type ProviderId = 'github' | 'dev';

/**
 * Which sign-in providers are available in a given environment.
 *
 * Fails closed: only an explicit 'development' enables the credentials
 * provider, so an unset or misspelled NODE_ENV cannot open password-free
 * sign-in on a deployed environment.
 */
export function providerIdsFor(nodeEnv: string | undefined): ProviderId[] {
  return nodeEnv === 'development' ? ['github', 'dev'] : ['github'];
}
```

- [ ] **Step 5: Run the test to verify it passes**

Run: `npm test -- tests/unit/auth-providers.test.ts`
Expected: PASS, four tests.

- [ ] **Step 6: Wire it into the auth config**

In `src/auth.ts`, add the import:

```ts
import GitHub from 'next-auth/providers/github';
import { providerIdsFor } from './auth-providers';
```

Replace the `providers: [ ... ]` array with:

```ts
  providers: (() => {
    const enabled = providerIdsFor(process.env.NODE_ENV);
    const list = [];

    if (enabled.includes('github')) {
      list.push(
        GitHub({
          clientId: process.env.AUTH_GITHUB_ID,
          clientSecret: process.env.AUTH_GITHUB_SECRET,
        }),
      );
    }

    if (enabled.includes('dev')) {
      list.push(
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
      );
    }

    return list;
  })(),
```

The in-provider production throw stays. Two independent guards on password-free sign-in is the right amount for an authentication bypass.

- [ ] **Step 7: Map the GitHub profile onto our user row**

GitHub sign-in must reach the same `findOrCreateUser` path so `users.createdAt` — the billing period anchor — exists. Add to the `callbacks` object in `src/auth.ts`:

```ts
    async signIn({ user, account }) {
      if (account?.provider !== 'github') return true;
      if (!user.email) {
        // A GitHub account with no public email cannot be billed or
        // identified. Refuse rather than creating a user we cannot invoice.
        return false;
      }

      const appUser = await findOrCreateUser(user.email);
      user.id = appUser.id;
      return true;
    },
```

- [ ] **Step 8: Add the local OAuth credentials**

Append to `.env.local` using the **development** OAuth app from Step 1:

```
AUTH_GITHUB_ID=...
AUTH_GITHUB_SECRET=...
```

Add both keys to `.env.example` with placeholder values.

- [ ] **Step 9: Verify locally**

```bash
npm run dev
```

Sign out, then sign in with GitHub. Confirm a user row exists and carries a `created_at`:

```bash
psql -d ai_chat_saas -tAc "select email, plan, created_at from users"
```

- [ ] **Step 10: Commit**

```bash
npm test && npx tsc --noEmit && npx eslint src tests --max-warnings=0
git add -A
git commit -m "feat: add GitHub OAuth provider

Provider selection fails closed: only an explicit NODE_ENV=development
enables the credentials provider, so an unset or misspelled environment
cannot open password-free sign-in on a deployed instance. The in-provider
production throw is kept as a second independent guard.

GitHub sign-in routes through findOrCreateUser so every account has the
created_at that anchors its billing period."
```

---

### Task 2: Security headers

**Files:**
- Modify: `next.config.ts`

- [ ] **Step 1: Add the headers**

```ts
import type { NextConfig } from 'next';

const securityHeaders = [
  { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
];

const nextConfig: NextConfig = {
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
};

export default nextConfig;
```

No `Content-Security-Policy` yet. A CSP that is wrong is worse than none — it either breaks the app or gets weakened to `unsafe-inline` until it means nothing. Adding one properly requires a nonce threaded through the document, which is its own task once the app is deployed and its real script surface is visible.

- [ ] **Step 2: Verify and commit**

```bash
npm run build
git add next.config.ts
git commit -m "feat: add security response headers

No CSP yet: a wrong policy either breaks the app or degrades to
unsafe-inline until it means nothing. It needs nonce threading and the
deployed script surface to get right."
```

---

### Task 3: Neon database

- [ ] **Step 1: Create the project**

Sign up at neon.tech, create a project, and copy the **pooled** connection string. It looks like:

```
postgresql://USER:PASSWORD@ep-xxx-pooler.REGION.aws.neon.tech/neondb?sslmode=require
```

Use the pooled endpoint, not the direct one. Serverless functions open many short-lived connections and will exhaust a direct Postgres connection limit.

- [ ] **Step 2: Apply migrations to Neon**

```bash
DATABASE_URL='PASTE_NEON_POOLED_URL' npx drizzle-kit migrate
```

- [ ] **Step 3: Confirm the schema landed**

```bash
psql 'PASTE_NEON_POOLED_URL' -c '\dt'
```

Expected: `users`, `conversations`, `messages`, `usage_events`, `subscriptions`, `processed_webhooks`, plus Drizzle's migrations table.

---

### Task 4: Vercel deployment

- [ ] **Step 1: Create a GitHub repository and push**

This publishes the code. Decide public or private first — public is the point for a portfolio piece, but check nothing sensitive was committed before making it public:

```bash
git log --all --format=%H | while read c; do git grep -lE 'sk_test_[A-Za-z0-9]|whsec_[A-Za-z0-9]|PASTE_' "$c" -- ':!docs' 2>/dev/null; done | sort -u
```

Expected: no output. `.env.local` was gitignored from the first commit, but verify rather than assume.

```bash
gh repo create ai-chat-saas --public --source=. --remote=origin --push
```

- [ ] **Step 2: Import into Vercel**

At vercel.com, add a new project from the GitHub repository. Framework detection picks Next.js automatically; the defaults are correct.

- [ ] **Step 3: Set environment variables**

In Vercel → Project → Settings → Environment Variables, add for **Production**:

| Key | Value |
|---|---|
| `DATABASE_URL` | Neon pooled connection string |
| `AUTH_SECRET` | fresh value from `openssl rand -base64 32` — not the local one |
| `AUTH_GITHUB_ID` / `AUTH_GITHUB_SECRET` | from the **production** OAuth app |
| `NARA_API_KEY` / `NARA_BASE_URL` | from the Nara dashboard |
| `STRIPE_SECRET_KEY` | `sk_test_...` |
| `STRIPE_PRO_PRICE_ID` / `STRIPE_OVERAGE_PRICE_ID` / `STRIPE_METER_ID` | from Plan 2 Task 2 |
| `CRON_SECRET` | fresh `openssl rand -hex 16` |
| `APP_URL` | `https://YOUR-APP.vercel.app` |

`STRIPE_WEBHOOK_SECRET` comes from Task 5 — deploy once without it, then add it and redeploy.

- [ ] **Step 4: Deploy and update the OAuth callback**

Once the deployment succeeds, note the URL and set the production GitHub OAuth app's callback to `https://YOUR-APP.vercel.app/api/auth/callback/github`.

- [ ] **Step 5: Smoke test**

Visit the URL, sign in with GitHub, send a message, and confirm the token counter moves.

---

### Task 5: Production Stripe webhook

- [ ] **Step 1: Create the endpoint**

Stripe dashboard → Developers → Webhooks → Add endpoint.

- URL: `https://YOUR-APP.vercel.app/api/stripe/webhook`
- Events: `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`

- [ ] **Step 2: Add the signing secret**

Copy the endpoint's signing secret (`whsec_...`) into Vercel as `STRIPE_WEBHOOK_SECRET` for Production, then redeploy so the value is picked up.

- [ ] **Step 3: Verify with a real upgrade**

Sign in on the deployed app, upgrade with test card `4242 4242 4242 4242`, and confirm in the Stripe dashboard that the endpoint received `200`s. Then:

```bash
psql 'PASTE_NEON_POOLED_URL' -tAc "select email, plan from users"
```

Expected: `pro`.

- [ ] **Step 4: Verify redelivery is inert**

In the Stripe dashboard, resend one of the delivered events. Expected: `200`, plan unchanged, and exactly one row per event id:

```bash
psql 'PASTE_NEON_POOLED_URL' -tAc "select stripe_event_id, count(*) from processed_webhooks group by 1 having count(*) > 1"
```

Expected: no rows.

---

### Task 6: Scheduled reconciliation

- [ ] **Step 1: Add the cron configuration**

`vercel.json`:

```json
{
  "crons": [{ "path": "/api/cron", "schedule": "0 3 * * *" }]
}
```

Daily at 03:00 UTC.

- [ ] **Step 2: Handle Vercel's cron authentication**

Vercel Cron sends `Authorization: Bearer $CRON_SECRET` automatically when `CRON_SECRET` is set as an environment variable, which is exactly the header `isAuthorizedCron` already checks. No code change needed.

- [ ] **Step 3: Commit and deploy**

```bash
git add vercel.json
git commit -m "chore: schedule daily meter sync and reconciliation"
git push
```

- [ ] **Step 4: Verify the schedule**

Trigger it once by hand:

```bash
curl -s -H "authorization: Bearer YOUR_PRODUCTION_CRON_SECRET" \
  https://YOUR-APP.vercel.app/api/cron | python3 -m json.tool
```

Expected: `sync` counts, `checked` at least 1, `drifts` empty. Then confirm in Vercel → Project → Cron Jobs that the daily run is registered.

---

## Definition of done

- [ ] Signing in with GitHub works on the deployed URL
- [ ] The dev credentials provider is absent in production
- [ ] Chat streams and the token counter advances
- [ ] Free quota blocks at 100,000 tokens with `402`
- [ ] Checkout upgrades the account to pro
- [ ] Redelivered webhooks change nothing
- [ ] The cron endpoint rejects an unauthenticated call and succeeds with the secret
- [ ] `usage_events` rows on production carry `synced_at` after a cron run

## Known gaps after this plan

Recorded so they read as decisions rather than oversights.

- **No Content-Security-Policy.** Deferred deliberately — see Task 2.
- **No rate limiting beyond quota.** A free user can burn their 100,000 tokens as fast as the provider allows. Quota bounds cost; it does not bound request rate. Add a limiter if abuse appears.
- **No organizations or team accounts.** Billing is per user.
- **Reconciliation reports drift but never repairs it.** Intentional — see `src/billing/reconcile.ts`.
- **Stripe remains in test mode.** Taking real money is a separate decision with tax, legal, and refund-policy consequences.
