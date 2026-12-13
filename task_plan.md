# Task Plan: Repository Standardization & Refactoring (`token-ledger`)

## Goal
Standardize `token-ledger` (`ai-chat-saas`) for Google Antigravity (`agy`) with unified agent instructions, close critical security/build/reliability gaps, add route-level TDD coverage for every HTTP entry point, and pass full offline lint, typecheck, test, and production build checks using minimal (`/ponytail`) diffs.

## Phase 1: Instruction-File & Skill Normalization
- [x] Inspect root, `.agents/`, `.gemini/`, `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, and global instructions/skills.
- [x] Update `AGENTS.md` (4,845 chars, under 12,000 limit) preserving the Next.js 16 managed block and all repo invariants while inheriting global standards.
- [x] Replace duplicate `CLAUDE.md` with relative symlink `CLAUDE.md -> AGENTS.md` and add relative symlink `GEMINI.md -> AGENTS.md`.

## Phase 2: Audit Findings

### Critical
- **C1 — Unvalidated request body in `POST /api/chat` (`src/app/api/chat/route.ts:39-44`):** Calls `req.json()` without catching parse errors or validating `messages` with Zod; malformed JSON or invalid/empty/oversized `messages` causes unhandled `500` instead of `400`.
- **C2 — Eager module-level env throw in `src/lib/nara.ts:4-10`:** Unlike lazy `stripe()` in `src/billing/stripe.ts`, `src/lib/nara.ts` throws on import when `NARA_BASE_URL` / `NARA_API_KEY` are absent, breaking builds and offline route unit tests without live provider keys.
- **C3 — Dev auth fails open on non-`production` `NODE_ENV` (`src/auth.ts:10-29`):** Registers the password-free `dev` credentials provider unconditionally and only checks `NODE_ENV === 'production'` inside `authorize()`. An unset or staging `NODE_ENV` allows password-free sign-in.
- **C4 — Offline `npm run build` fails + missing security headers (`src/app/layout.tsx`, `src/app/globals.css`, `next.config.ts`):** `layout.tsx` fetches `Geist` / `Geist_Mono` from `fonts.googleapis.com` at build time (breaks offline/CI builds) and retains `Create Next App` starter metadata. `next.config.ts` omits standard security response headers (`HSTS`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`).

### High
- **H1 — `GET /api/cron` lacks per-customer failure isolation & fails loudly on unset `CRON_SECRET` (`src/app/api/cron/route.ts`):** A single Stripe error in `reconcileCustomer` aborts the remaining customers (unlike `syncMeterEvents`). Unset `CRON_SECRET` throws `500` via `requireEnv` instead of failing closed (`401`) through `isAuthorizedCron`.
- **H2 — Missing route-level test coverage for HTTP entry points:** Only `POST /api/stripe/webhook` has route tests; `POST /api/chat`, `GET /api/cron`, `GET /api/usage`, `POST /api/stripe/checkout`, and `POST /api/stripe/portal` lack direct route-level tests.
- **H3 — Client error-path bugs (`src/app/upgrade/upgrade-button.tsx`, `src/app/chat-client.tsx`):** `UpgradeButton` lacks `try/catch` around `fetch`, leaving the button permanently stuck in pending state on network failure. `ChatClient` hides the `Upgrade to Pro` link on a `402 quota_exceeded` response when local `usage` state is stale.
- **H4 — Missing CI workflow & unified verification script (`package.json`, `.github/workflows/ci.yml`):** No `typecheck` or `check` script in `package.json`, and no CI workflow verifying lint, types, Postgres-backed tests, and build.

### Medium / Low
- **M1 — Minor config/doc/graph hygiene:** `package.json` lacks `typecheck`/`check` scripts; `graphify-out/GRAPH_REPORT.md` is behind `HEAD` (`0de42338` vs `d708258`); `src/app/layout.tsx` still has starter metadata.

## Phase 3: File-by-File TDD Execution Checklist
- [x] **1. Lazy Nara client (`src/lib/nara.ts`, `src/app/api/chat/route.ts`, `tests/unit/nara.test.ts`):** Write failing test verifying module imports without Nara env vars and throws a named error only on call; make `nara()` lazy using `requireEnv`.
- [x] **2. Chat payload validation & route tests (`src/app/api/chat/usage-guard.ts`, `src/app/api/chat/route.ts`, `tests/unit/chat-guard.test.ts`, `tests/unit/chat-route.test.ts`):** Write failing tests for invalid JSON, empty/non-array/oversized `messages`, unauthenticated `401`, over-quota `402`, and valid streaming path; add minimal Zod validator + parse error handling returning `400`.
- [x] **3. Fail-closed dev auth selector (`src/auth-providers.ts`, `src/auth.ts`, `tests/unit/auth-providers.test.ts`):** Write failing tests verifying `isDevAuthEnabled(nodeEnv)` returns `true` only for `'development'` and `false` for `'production'`, `'staging'`, or `undefined`; register `dev` provider conditionally and keep in-handler `NODE_ENV !== 'development'` throw.
- [x] **4. Cron resilience & route tests (`src/app/api/cron/route.ts`, `tests/unit/cron-route.test.ts`):** Write failing tests for missing/wrong `CRON_SECRET` (`401`), per-customer reconciliation failure isolation (`failed` count without aborting remaining customers), and drift reporting; update `GET /api/cron`.
- [x] **5. Remaining HTTP route tests (`tests/unit/usage-checkout-portal-routes.test.ts`):** Add focused offline tests covering `GET /api/usage`, `POST /api/stripe/checkout`, and `POST /api/stripe/portal` auth, conflict (`409`), and happy paths.
- [x] **6. Offline build, metadata, security headers, and client error resilience (`src/app/layout.tsx`, `src/app/globals.css`, `next.config.ts`, `src/app/upgrade/upgrade-button.tsx`, `src/app/chat-client.tsx`):** Replace build-time Google Fonts fetch with system font variables + accurate `token-ledger` metadata; add security headers and `turbopack.root` in `next.config.ts`; guard `UpgradeButton` fetch with `try/catch` and refresh usage / show upgrade CTA on `quota_exceeded` in `ChatClient`.
- [x] **7. Scripts & CI workflow (`package.json`, `.github/workflows/ci.yml`):** Add `typecheck` and `check` scripts to `package.json`, and add a minimal GitHub Actions CI workflow with a pinned Postgres 16 service container.
- [x] **8. Deployment code tasks (`src/auth-providers.ts`, `src/auth.ts`, `src/app/signin/page.tsx`, `.env.example`, `vercel.json`, `tests/unit/auth-providers.test.ts`):** Wire GitHub OAuth provider with `findOrCreateUser` sign-in mapping, fail-closed `providerIdsFor`, GitHub sign-in UI + dev-only email form, and daily `vercel.json` cron (`0 3 * * *` -> `/api/cron`).

## Phase 4: Final Verification & Handoff
- [x] Run full verification: `npm run lint`, `npx eslint src tests --max-warnings=0`, `npx tsc --noEmit`, `npm test`, `npm run build`.
- [x] Update `graphify` knowledge graph (if `graphify` CLI is available locally) or record status honestly.
- [x] Check `git status`, `git diff --stat`, symlink integrity, and confirm zero secrets or stray temporary files.

## Antigravity Migration Pass 2: Audit Findings & Follow-up Refactoring

### Phase 1: Workspace Normalization (Pass 2)
- [x] Confirm zero legacy `.claude/`, `.mcp.json`, or `.gemini/` directories and verify relative symlinks (`GEMINI.md -> AGENTS.md`, `CLAUDE.md -> AGENTS.md`).
- [x] Create real `.agents/skills/` and `.agents/agents/` directories (`.gitkeep`, no directory symlinks).
- [x] Sync `AGENTS.md` with global `~/.agents/AGENTS.md` standards (`typecheck`, timeout/abortSignal bounds, lazy `db`, `.agents/` real directories, release gates) under 12,000 chars.

### Phase 2: Read-Only Codebase Audit (Remaining Gaps)

#### Critical
- **C5 — System-role prompt injection & unguarded message conversion in `POST /api/chat` (`src/app/api/chat/usage-guard.ts:11`, `src/app/api/chat/route.ts:55`):** `chatRequestSchema` accepts client-supplied `role: 'system'` (prompt-injection vector), and malformed `parts` pass `.passthrough()` only to throw unhandled `500` inside `convertToModelMessages`.
- **C6 — Missing timeout / abort signal on LLM stream (`src/lib/nara.ts`, `src/app/api/chat/route.ts:53-57`):** `streamText` has no `abortSignal` (`req.signal` + `CHAT_TIMEOUT_MS`), allowing hung upstream requests or disconnected clients to hold resources indefinitely.

#### High
- **H5 — Eager module-level `DATABASE_URL` throw (`src/db/index.ts:5-12`):** Importing `src/db/index.ts` throws when `DATABASE_URL` is unset, breaking clean offline builds (`next build` without `.env.local`) and unit test isolation; make `db` lazy via Proxy to match `stripe()` and `nara()`.
- **H6 — Missing `STRIPE_WEBHOOK_SECRET` returns `400` instead of `500` (`src/app/api/stripe/webhook/route.ts:16-25`):** `requireEnv('STRIPE_WEBHOOK_SECRET')` runs inside the signature `try/catch`, returning `400 invalid_signature` on server misconfiguration and causing Stripe to stop retrying valid webhooks.
- **H7 — Unordered, starvation-prone meter sync batch query (`src/billing/meter-sync.ts:43-55`):** `syncMeterEvents` queries unsynced rows with `leftJoin` + `.limit(limit)` and no `orderBy`; >`limit` unsynced free-user rows (whose `synced_at` stays `NULL`) can starve paying Pro customers from syncing to Stripe.

#### Medium / Low
- **M2 — Unhandled promise rejection in `ChatClient.refreshUsage()` (`src/app/chat-client.tsx:19-22`):** `void refreshUsage()` lacks `try/catch` for transient network errors.
- **M3 — Config, documentation & graph hygiene (`vitest.config.mts`, `drizzle.test.config.ts`, `.env.example`, `README.md`, `graphify-out/`):** Guard undefined `DATABASE_URL` in test configs; align `.env.example` (`token_ledger`, `https://router.bynara.id/v1`); add Dual Mermaid architecture diagrams (`flowchart LR` + `sequenceDiagram`) and Node 24 note to `README.md`; refresh `graphify-out/GRAPH_REPORT.md`.

### Phase 3: File-by-File TDD Checklist (Pass 2)
- [x] **P2-1 (C5 + C6):** Reject `role: 'system'` in `src/app/api/chat/usage-guard.ts`, catch `convertToModelMessages` errors as `400`, export `CHAT_TIMEOUT_MS` from `src/lib/nara.ts`, and pass `abortSignal: AbortSignal.any([req.signal, AbortSignal.timeout(CHAT_TIMEOUT_MS)])` in `src/app/api/chat/route.ts` (TDD via `tests/unit/chat-guard.test.ts`, `tests/unit/nara.test.ts`, `tests/unit/chat-route.test.ts`).
- [x] **P2-2 (H5):** Make `src/db/index.ts` lazy via Proxy so module import succeeds without `DATABASE_URL` and throws `DATABASE_URL is not set` only on first DB call (TDD via `tests/unit/db-lazy.test.ts` + full Postgres integration suite).
- [x] **P2-3 (H6):** Separate webhook env loading from signature verification in `src/app/api/stripe/webhook/route.ts` so missing config returns `500 webhook_misconfigured` (TDD via `tests/integration/webhook.test.ts`).
- [x] **P2-4 (H7):** Order `syncMeterEvents` query in `src/billing/meter-sync.ts` so linked Stripe customers come before unlinked free rows, oldest first (TDD via `tests/integration/meter-sync.test.ts`).
- [x] **P2-5 (M2 + M3):** Guard `refreshUsage` in `src/app/chat-client.tsx`, harden `vitest.config.mts` & `drizzle.test.config.ts`, align `.env.example`, and add Dual Mermaid diagrams (`flowchart LR` + `sequenceDiagram`) + Node 24 note to `README.md`.

### Phase 4: Verification & Cleanup (Pass 2)
- [x] Verify `.agents/skills/` and `.agents/agents/` structure, symlinks, and zero `.claude/` leftovers or secrets.
- [x] Run full offline gate (`npm run check`, `npx eslint src tests --max-warnings=0`, and clean-env `DATABASE_URL="" npm run build` check) + refresh `graphify-out/`.
- [x] Inspect `git status` and `git diff --stat`.

## Decisions
- **Preserve all billing invariants:** No changes to `usage_events` append-only contract, integer nano-dollar math, pre-flight quota semantics, or report-only reconciliation.
- **No CSP added yet:** Preserves the documented deliberate decision in `README.md` and `docs/superpowers/plans/2026-08-21-deployment.md`.
- **No speculative GitHub OAuth credentials required locally:** Fix the fail-closed `dev` provider guard now without breaking local development when GitHub OAuth env vars are absent.
- **Offline-first fonts:** System sans/mono stacks avoid build-time network fetches (`fonts.googleapis.com`) so `npm run build` is deterministic offline and in CI.
- **Ponytail discipline:** Reuse installed `zod`, `vitest`, and `requireEnv`; keep helpers tiny and colocated; no extra dependencies.
