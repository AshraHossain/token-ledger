# Graph Report - ai-chat-saas  (2026-12-13)

## Corpus Check
- 83 files · ~37,718 words
- Verdict: corpus is large enough that graph structure adds value.

## Summary
- 398 nodes · 711 edges · 22 communities (18 shown, 4 thin omitted)
- Extraction: 100% EXTRACTED · 0% INFERRED · 0% AMBIGUOUS
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `99984583`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- vitest
- chat/route.ts
- compilerOptions
- billing/stripe.ts
- devDependencies
- dependencies
- AI Chat SaaS — Design Spec
- package.json
- File Structure
- File Structure
- cron/route.ts
- chat-client.tsx
- user.ts
- token-ledger
- src/auth.ts
- Prerequisites
- eslint.config.mjs
- Task Plan: Repository Standardization & Refactoring (`token-ledger`)
- postcss.config.mjs
- next.config.ts
- vercel.json
- { GET, POST }

## God Nodes (most connected - your core abstractions)
1. `vitest` - 25 edges
2. `compilerOptions` - 16 edges
3. `db` - 14 edges
4. `drizzle-orm` - 13 edges
5. `requireEnv()` - 13 edges
6. `getUserById()` - 13 edges
7. `scripts` - 12 edges
8. `POST()` - 11 edges
9. `currentPeriod()` - 11 edges
10. `File Structure` - 11 edges

## Surprising Connections (you probably didn't know these)
- `POST()` --calls--> `currentPeriod()`  [EXTRACTED]
  src/app/api/chat/route.ts → src/billing/period.ts
- `POST()` --calls--> `isOverQuota()`  [EXTRACTED]
  src/app/api/chat/route.ts → src/billing/quota.ts
- `POST()` --calls--> `periodTokens()`  [EXTRACTED]
  src/app/api/chat/route.ts → src/billing/usage.ts
- `POST()` --calls--> `recordUsage()`  [EXTRACTED]
  src/app/api/chat/route.ts → src/billing/usage.ts
- `POST()` --calls--> `getUserById()`  [EXTRACTED]
  src/app/api/chat/route.ts → src/lib/user.ts

## Import Cycles
- None detected.

## Communities (22 total, 4 thin omitted)

### Community 0 - "vitest"
Cohesion: 0.10
Nodes (29): drizzle-orm, vitest, ModelId, applySubscriptionState(), Db, findUserIdByCustomer(), linkCustomer(), Transaction (+21 more)

### Community 1 - "chat/route.ts"
Cohesion: 0.13
Nodes (18): ai, zod, POST(), chatRequestSchema, MAX_CHAT_MESSAGES, parseChatMessages(), ReportedUsage, resolveUsage() (+10 more)

### Community 2 - "compilerOptions"
Cohesion: 0.11
Nodes (18): compilerOptions, allowJs, esModuleInterop, incremental, isolatedModules, jsx, lib, module (+10 more)

### Community 3 - "billing/stripe.ts"
Cohesion: 0.18
Nodes (16): stripe, POST(), POST(), POST(), create(), ensureCustomer(), StripeLike, proPriceId() (+8 more)

### Community 4 - "devDependencies"
Cohesion: 0.15
Nodes (13): devDependencies, dotenv, drizzle-kit, eslint, eslint-config-next, tailwindcss, @tailwindcss/postcss, tsx (+5 more)

### Community 5 - "dependencies"
Cohesion: 0.17
Nodes (12): dependencies, ai, @ai-sdk/openai-compatible, @ai-sdk/react, drizzle-orm, next, next-auth, postgres (+4 more)

### Community 6 - "AI Chat SaaS — Design Spec"
Cohesion: 0.09
Nodes (22): AI Chat SaaS — Design Spec, Constraints, `conversations`, Data model, Deliberately out of scope, Enforcement is pre-flight, by design, Environment, Failure behavior (+14 more)

### Community 7 - "package.json"
Cohesion: 0.05
Nodes (35): allowScripts, esbuild@0.18.20, esbuild@0.25.12, esbuild@0.28.2, unrs-resolver@1.12.2, description, name, private (+27 more)

### Community 8 - "File Structure"
Cohesion: 0.11
Nodes (17): Deferred to Plan 2 (Stripe billing), Deferred to Plan 3 (deploy), Definition of done, Deviations recorded during execution, File Structure, Foundation & Usage Ledger Implementation Plan, Global Constraints, Scope (+9 more)

### Community 9 - "File Structure"
Cohesion: 0.11
Nodes (17): Deferred to Plan 3 (deploy), Definition of done, Design correction carried into this plan, Deviation from the spec: no Playwright end-to-end test, File Structure, Global Constraints, Stripe Metered Billing Implementation Plan, Task 10: Live verification against Stripe test mode (+9 more)

### Community 10 - "cron/route.ts"
Cohesion: 0.17
Nodes (14): isAuthorizedCron(), GET(), create(), MeterClient, syncMeterEvents(), SyncResult, Drift, listEventSummaries() (+6 more)

### Community 11 - "chat-client.tsx"
Cohesion: 0.21
Nodes (8): @ai-sdk/react, react, ChatClient(), Usage, UpgradeButton(), describeError(), isQuotaError(), QuotaErrorBody

### Community 12 - "user.ts"
Cohesion: 0.18
Nodes (16): GET(), Page(), UpgradePage(), addMonthsClamped(), currentPeriod(), daysInMonth(), isOverQuota(), isPlan() (+8 more)

### Community 13 - "token-ledger"
Cohesion: 0.07
Nodes (24): Inherited Engineering Standards, Non-Negotiable Billing & Domain Invariants, Repo Commands, Source of Truth, This is NOT the Next.js you know, token-ledger (`ai-chat-saas`) — Repository Agent Instructions, Architecture, Decisions worth explaining (+16 more)

### Community 14 - "src/auth.ts"
Cohesion: 0.22
Nodes (10): next-auth, SignInPage(), credentialsSchema, { handlers, auth, signIn, signOut }, isDevAuthEnabled(), ProviderId, providerIdsFor(), syncGitHubUser() (+2 more)

### Community 15 - "Prerequisites"
Cohesion: 0.17
Nodes (11): Definition of done, Deployment Plan, Global Constraints, Known gaps after this plan, Prerequisites, Task 1: GitHub OAuth provider, Task 2: Security headers, Task 3: Neon database (+3 more)

### Community 17 - "Task Plan: Repository Standardization & Refactoring (`token-ledger`)"
Cohesion: 0.11
Nodes (18): Antigravity Migration Pass 2: Audit Findings & Follow-up Refactoring, Critical, Critical, Decisions, Goal, High, High, Medium / Low (+10 more)

### Community 19 - "next.config.ts"
Cohesion: 0.29
Nodes (4): nextConfig, securityHeaders, next, metadata

## Knowledge Gaps
- **193 isolated node(s):** `eslintConfig`, `securityHeaders`, `name`, `version`, `private` (+188 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 216 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **4 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `vitest` connect `vitest` to `chat/route.ts`, `billing/stripe.ts`, `package.json`, `cron/route.ts`, `chat-client.tsx`, `user.ts`, `src/auth.ts`, `next.config.ts`?**
  _High betweenness centrality (0.115) - this node is a cross-community bridge._
- **Why does `drizzle-orm` connect `vitest` to `cron/route.ts`, `user.ts`, `package.json`?**
  _High betweenness centrality (0.046) - this node is a cross-community bridge._
- **Why does `devDependencies` connect `devDependencies` to `package.json`?**
  _High betweenness centrality (0.038) - this node is a cross-community bridge._
- **What connects `eslintConfig`, `securityHeaders`, `name` to the rest of the system?**
  _193 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `vitest` be split into smaller, more focused modules?**
  _Cohesion score 0.09562289562289562 - nodes in this community are weakly interconnected._
- **Should `chat/route.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.13105413105413105 - nodes in this community are weakly interconnected._
- **Should `compilerOptions` be split into smaller, more focused modules?**
  _Cohesion score 0.10526315789473684 - nodes in this community are weakly interconnected._