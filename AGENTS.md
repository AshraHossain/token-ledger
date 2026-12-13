# token-ledger (`ai-chat-saas`) — Repository Agent Instructions

> Single source of truth for `agy`, `gemini`, `claude`, and `codex` (`GEMINI.md` and `CLAUDE.md` symlink here). Inherits `~/.agents/AGENTS.md` and `~/.agents/PARTNERSHIP_PROTOCOL.md`.

## Source of Truth
- **Design Spec & Architecture:** [docs/superpowers/specs/2026-08-20-ai-chat-saas-design.md](docs/superpowers/specs/2026-08-20-ai-chat-saas-design.md)
- **Active Refactoring Plan:** [task_plan.md](task_plan.md)
- **Overview & Invariants:** [README.md](README.md)
- **Knowledge Graph:** `graphify-out/GRAPH_REPORT.md` (run `graphify update .` after sizable changes)
- **Workspace Customizations:** `.agents/skills/` and `.agents/agents/` (real directories only; never symlink skill directories)

## Repo Commands
- **Install:** `npm install`
- **Dev:** `npm run dev`
- **Lint:** `npm run lint` (strict CI: `npx eslint src tests --max-warnings=0`)
- **Typecheck:** `npm run typecheck`
- **Test (offline, dedicated `_test` DB):** `npm test`
- **Build:** `npm run build`
- **Full gate:** `npm run check`
- **Migrations:** `npm run db:generate`, `npm run db:migrate`, `npm run db:migrate:test`

## Non-Negotiable Billing & Domain Invariants
- **Append-only ledger:** `usage_events` is append-only; the only permitted `UPDATE` stamps `synced_at` and `stripe_meter_event_id` **after** Stripe confirms.
- **Idempotency everywhere:** `usage_events` deduplicates via `UNIQUE (request_id)` + `ON CONFLICT DO NOTHING`; Stripe writes carry deterministic `idempotencyKey`s; webhooks claim `processed_webhooks` inside the same DB transaction as state updates.
- **Exact integer math:** All costs use integer nano-dollars (`cost_nanos`), never floats. Token counts come exclusively from provider-reported usage — never estimate with a local tokenizer; log and skip billing when usage is absent.
- **Single plan source:** `users.plan` is authoritative (never duplicate `plan` on `subscriptions`). `past_due` stays `pro`; `unpaid`/`canceled` drops to `free`.
- **Pre-flight quota:** Free-plan quota (`100,000` tokens) blocks with `402` before calling the LLM; Pro overage meters to Stripe.
- **Reconciliation reports, never repairs:** Drift between local ledger and Stripe summaries is logged and surfaced, never auto-corrected.
- **Retired rates stay:** Keep historical entries in `src/billing/rates.ts` so past ledger rows remain priceable.

## Inherited Engineering Standards
- **AI / Google Cloud / Vertex AI / ADK discipline:** Pick the simplest abstraction first (single model call -> deterministic workflow -> agent only when ambiguity justifies cost). For Google AI / GCP workloads, use native `@google/genai` / `google-genai` / Vertex AI / ADK SDKs; keep pricing, quota, and billing math in deterministic code, never prompts. Enforce explicit token/latency bounds (`MAX_OUTPUT_TOKENS`, `CHAT_TIMEOUT_MS` + `abortSignal`), bounded retries (max 3), and lazy client initialization (`db`, `stripe()`, `nara()`) so builds and unit tests need no live keys.
- **TDD & Testing:** Follow Red -> Green -> Refactor. Keep all default unit/integration tests deterministic and offline (no live Stripe or LLM network calls; use `Stripe.webhooks.generateTestHeaderString` and typed stubs). Tests target `TEST_DATABASE_URL` (or `${DATABASE_URL}_test`) so dev data is never truncated. Exercise every HTTP route and failure path.
- **Security & Trust Boundaries:** Validate all untrusted HTTP inputs with Zod (`400` on malformed JSON/schema, never `500`); reject client-supplied `system` roles on `/api/chat`. Verify Stripe webhook signatures on the raw body before parsing and return `500` on missing webhook config so Stripe retries. Fail closed on auth (`NODE_ENV === 'development'` only for dev credentials, plus in-handler guard) and cron (`timingSafeEqual` bearer check). Never commit secrets (`.env*` stays local and gitignored); use Drizzle parameterized queries only; return security headers via `next.config.ts`.
- **Containers & CI:** Pin base images by version/digest (never `:latest`), use multi-stage non-root builds with `.dockerignore` and `HEALTHCHECK`, and never bake secrets into image layers. CI must mirror local verification (`lint`, `typecheck`, `test`, `build`) and enforce release gates (`check -> fix -> re-check`, max 3 cycles; never lower thresholds or delete tests).
- **Token Efficiency & Minimalism (`/ponytail`):** Read target files before editing, apply Write / Select / Compress / Isolate for context hygiene, prefer stdlib/platform/installed deps, and ship the smallest correct diff without speculative abstractions. Run real verification commands before claiming done; report unrun checks as `not verified`.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
