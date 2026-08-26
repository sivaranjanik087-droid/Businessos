# BusinessOS AI — Architecture

> AI-Powered Operating System for Modern Businesses

## 1. Overview

BusinessOS AI is a multi-tenant SaaS platform that brings sales, CRM, finance,
inventory, HR, customer support and business intelligence into one workspace,
with an AI copilot grounded in the tenant's own data.

```
apps/web (React SPA)  ──HTTPS──▶  apps/api (NestJS REST)  ──▶  PostgreSQL (Prisma)
        public marketing site            │
        authenticated app                ├─▶ LlmProvider abstraction (Ollama / OpenAI-compatible)
                                         └─▶ deterministic insight engine (no LLM required)
```

## 2. Repository layout

| Path | Purpose |
|---|---|
| `apps/api` | NestJS REST API (`/api/v1`), modular by business domain |
| `apps/web` | React + Vite SPA (marketing site = public routes, app behind auth) |
| `packages/types` | Shared API contract types (response envelopes, DTO shapes) |
| `prisma` | Prisma schema + migrations |
| `docs` | Architecture, database, AI, security, deployment documentation |

Note: `packages/ui` and `packages/config` from the original blueprint are
intentionally deferred — a shared `tsconfig.base.json` covers configuration
today, and shared UI primitives will be extracted when the second app surface
actually needs them. No speculative packages.

## 3. Backend module map (NestJS)

`auth · users · organizations · customers · sales · finance · inventory ·
suppliers · hr · support · analytics · ai · notifications · audit · search`

Cross-cutting concerns live in `src/common`: global exception filter (uniform
error envelope), response transform interceptor (`{ data }` envelope), guards,
decorators. Controllers stay thin; logic lives in services; cross-domain read
aggregations live in `analytics`.

## 4. Multi-tenancy model

Row-level tenancy: one database, every business row carries
`organizationId`. Enforcement is layered:

1. JWT guard resolves the caller's active organization membership.
2. Role guard authorizes the route against the role matrix.
3. A Prisma client extension injects `organizationId` filters into every query
   on tenant-scoped models — forgetting a `where` clause cannot leak data.
4. Dedicated integration tests assert cross-tenant isolation.

(Phases 3+; the health slice in Phase 1 predates tenancy.)

## 5. AI architecture

* **Provider abstraction** — `LlmProvider` interface with an Ollama adapter and
  an OpenAI-compatible adapter (works for OpenAI/Groq/OpenRouter via base URL).
  Selected through env config; never hardcoded.
* **Deterministic-first** — the insight engine and business health score are
  pure SQL/statistics and run with no LLM configured. The copilot serves
  precomputed analytics summaries and states honestly that the LLM layer is not
  configured. No simulated AI text.
* **Grounding** — copilot answers come from tool calls (`getRevenueData`,
  `getCustomerRisk`, …) executed through the org-scoped Prisma client.
* **Actions** — the AI proposes a `PendingAiAction`; the user previews and
  confirms; execution goes through the same service layer as the UI (same
  validation and permissions); every action is audit-logged with `source=AI`.

## 6. API conventions

* Base path `/api/v1`.
* Success envelope `{ data }` (+ `{ data, meta }` for lists).
* Error envelope `{ statusCode, message, code?, path, timestamp }`.
* Global rate limiting lands with auth (Phase 3); stricter buckets on auth and
  AI endpoints.

## 7. Development phases

Phase gates: build ✓ · tests ✓ · manual API verification ✓ before proceeding.

1. Architecture + repository setup ← **current**
2. Database schema + migrations
3. Authentication + multi-tenancy
4. Core CRM
5. Finance
6. Inventory & suppliers
7. HR
8. Support
9. Analytics (InsightIQ)
10. AI Copilot (tools)
11. AI action system
12. Notifications + audit logs
13. Marketing website
14. Testing hardening
15. Security review
16. Deployment preparation
