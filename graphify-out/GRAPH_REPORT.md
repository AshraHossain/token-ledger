# Graph Report - ai-chat-saas  (2026-08-21)

## Corpus Check
- 71 files · ~28,018 words
- Verdict: corpus is large enough that graph structure adds value.

## Summary
- 326 nodes · 547 edges · 24 communities (18 shown, 6 thin omitted)
- Extraction: 100% EXTRACTED · 0% INFERRED · 0% AMBIGUOUS
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `0de42338`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- subscription.ts
- chat/route.ts
- compilerOptions
- cron/route.ts
- devDependencies
- dependencies
- AI Chat SaaS — Design Spec
- scripts
- File Structure
- File Structure
- usage.ts
- chat-client.tsx
- layout.tsx
- README.md
- next-auth.d.ts
- AGENTS.md
- eslint.config.mjs
- next.config.ts
- postcss.config.mjs
- { GET, POST }

## God Nodes (most connected - your core abstractions)
1. `compilerOptions` - 16 edges
2. `db` - 14 edges
3. `requireEnv()` - 13 edges
4. `getUserById()` - 13 edges
5. `currentPeriod()` - 11 edges
6. `File Structure` - 11 edges
7. `AI Chat SaaS — Design Spec` - 11 edges
8. `scripts` - 10 edges
9. `stripe()` - 10 edges
10. `periodTokens()` - 10 edges

## Surprising Connections (you probably didn't know these)
- `POST()` --calls--> `costNanos()`  [EXTRACTED]
  src/app/api/chat/route.ts → src/billing/rates.ts
- `POST()` --calls--> `recordUsage()`  [EXTRACTED]
  src/app/api/chat/route.ts → src/billing/usage.ts
- `GET()` --calls--> `syncMeterEvents()`  [EXTRACTED]
  src/app/api/cron/route.ts → src/billing/meter-sync.ts
- `GET()` --calls--> `currentPeriod()`  [EXTRACTED]
  src/app/api/cron/route.ts → src/billing/period.ts
- `POST()` --calls--> `getUserById()`  [EXTRACTED]
  src/app/api/stripe/checkout/route.ts → src/lib/user.ts

## Import Cycles
- None detected.

## Communities (24 total, 6 thin omitted)

### Community 0 - "subscription.ts"
Cohesion: 0.08
Nodes (31): POST(), create(), MeterClient, syncMeterEvents(), SyncResult, BILLING, applySubscriptionState(), Db (+23 more)

### Community 1 - "chat/route.ts"
Cohesion: 0.11
Nodes (25): POST(), ReportedUsage, resolveUsage(), GET(), Page(), UpgradePage(), UpgradeButton(), credentialsSchema (+17 more)

### Community 2 - "compilerOptions"
Cohesion: 0.07
Nodes (28): dom, dom.iterable, esnext, **/*.mts, .next/dev/types/**/*.ts, next-env.d.ts, .next/types/**/*.ts, node_modules (+20 more)

### Community 3 - "cron/route.ts"
Cohesion: 0.16
Nodes (18): isAuthorizedCron(), GET(), POST(), POST(), create(), ensureCustomer(), StripeLike, Drift (+10 more)

### Community 4 - "devDependencies"
Cohesion: 0.08
Nodes (25): dotenv, drizzle-kit, eslint, eslint-config-next, devDependencies, dotenv, drizzle-kit, eslint (+17 more)

### Community 5 - "dependencies"
Cohesion: 0.09
Nodes (23): ai, @ai-sdk/openai-compatible, @ai-sdk/react, drizzle-orm, next, next-auth, dependencies, ai (+15 more)

### Community 6 - "AI Chat SaaS — Design Spec"
Cohesion: 0.09
Nodes (22): AI Chat SaaS — Design Spec, Constraints, `conversations`, Data model, Deliberately out of scope, Enforcement is pre-flight, by design, Environment, Failure behavior (+14 more)

### Community 7 - "scripts"
Cohesion: 0.11
Nodes (18): allowScripts, esbuild@0.18.20, esbuild@0.25.12, esbuild@0.28.2, unrs-resolver@1.12.2, name, private, scripts (+10 more)

### Community 8 - "File Structure"
Cohesion: 0.11
Nodes (17): Deferred to Plan 2 (Stripe billing), Deferred to Plan 3 (deploy), Definition of done, Deviations recorded during execution, File Structure, Foundation & Usage Ledger Implementation Plan, Global Constraints, Scope (+9 more)

### Community 9 - "File Structure"
Cohesion: 0.11
Nodes (17): Deferred to Plan 3 (deploy), Definition of done, Design correction carried into this plan, Deviation from the spec: no Playwright end-to-end test, File Structure, Global Constraints, Stripe Metered Billing Implementation Plan, Task 10: Live verification against Stripe test mode (+9 more)

### Community 10 - "usage.ts"
Cohesion: 0.27
Nodes (7): assertTokenCount(), costNanos(), MODEL_RATES, ModelId, Rate, recordUsage(), RecordUsageInput

### Community 11 - "chat-client.tsx"
Cohesion: 0.43
Nodes (4): ChatClient(), Usage, describeError(), QuotaErrorBody

### Community 12 - "layout.tsx"
Cohesion: 0.40
Nodes (3): geistMono, geistSans, metadata

### Community 13 - "README.md"
Cohesion: 0.50
Nodes (3): Deploy on Vercel, Getting Started, Learn More

## Knowledge Gaps
- **142 isolated node(s):** `eslintConfig`, `nextConfig`, `name`, `version`, `private` (+137 more)
  These have ≤1 connection - possible missing edges or undocumented components.
- **6 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `devDependencies` connect `devDependencies` to `scripts`?**
  _High betweenness centrality (0.024) - this node is a cross-community bridge._
- **Why does `dependencies` connect `dependencies` to `scripts`?**
  _High betweenness centrality (0.023) - this node is a cross-community bridge._
- **Why does `db` connect `subscription.ts` to `chat/route.ts`, `usage.ts`, `cron/route.ts`?**
  _High betweenness centrality (0.013) - this node is a cross-community bridge._
- **What connects `eslintConfig`, `nextConfig`, `name` to the rest of the system?**
  _142 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `subscription.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.08315863032844165 - nodes in this community are weakly interconnected._
- **Should `chat/route.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.10676532769556026 - nodes in this community are weakly interconnected._
- **Should `compilerOptions` be split into smaller, more focused modules?**
  _Cohesion score 0.06896551724137931 - nodes in this community are weakly interconnected._