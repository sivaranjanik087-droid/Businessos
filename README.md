# BusinessOS AI

> **AI-Powered Operating System for Modern Businesses**
>
> Run your business from one intelligent workspace. Sales, CRM, finance,
> inventory, HR, support and business intelligence — with an AI copilot that
> turns your business data into decisions and actions.

**Status: Phase 16 of 16 — all phases complete.** The repository is a real
full-stack application (React SPA ⇄ NestJS API ⇄ PostgreSQL) with all core
domain modules built, tested, secured, documented, and deployment-ready.

---

## What works today

### Backend (NestJS API — 13 modules)

* **Auth** — register, login, logout, refresh token rotation with reuse detection
* **Organizations** — create, list, switch org; `PATCH /organizations/me` (owner-only)
* **CRM** — customers, contacts, deals (full pipeline), leads (convert-to-customer)
* **Finance** — customers, invoices (create, mark paid/partial), payments, expenses
* **Inventory** — products, warehouses, stock levels, low-stock alerts
* **HR** — departments, employees, job openings, candidates, applications
* **Support** — tickets with SLA tracking, priority, assignee, resolve/close
* **Analytics** — cross-domain dashboard rollups (sales pipeline, finance, inventory, people, support)
* **AI Copilot** — chat endpoint with 10 Zod-schema tools, deterministic insight engine, pending action confirm/reject flow
* **Notifications** — create, list, mark read, mark all read, broadcast vs user-targeted
* **Search** — cross-domain search across customers, deals, tickets, invoices, employees, products
* **Org Settings** — update org name/slug/currency
* **Health** — real DB connectivity and latency reporting

### Frontend (React 19 + Vite + Tailwind v4)

* Auth pages (login, register) with JWT + AuthProvider
* Dashboard layout with sidebar nav, notifications bell (30s polling), global search bar
* Dashboard page with analytics widgets
* CRM page — Customers, Deals (pipeline view), Leads tabs
* Finance page — Invoices, Expenses tabs
* Inventory page — Products, Stock levels, Warehouses tabs
* HR page — Employees, Departments, Job openings tabs
* Support page — Ticket list with SLA status, filterable
* Analytics page — KPI cards, pipeline chart, AI insights panel, finance summary
* AI Copilot page — Full chat UI with conversation list, message thread, send form
* Reusable components: DataTable, Modal, FormField, ProtectedRoute, DashboardLayout

### Testing

* 12 e2e test suites (29+ tests) covering auth, CRM, finance, inventory, HR, support, analytics, notifications, AI, tenancy, health, and edge cases (RBAC, validation, tenant isolation, 404s)
* Unit tests for search service
* Unique email generation with `randomUUID()` for parallel worker safety

### Security

* Argon2 password hashing with timing-attack equalization
* JWT refresh token rotation with reuse detection (revoke all sessions on theft)
* Helmets with explicit CSP, HSTS, and referrer policy
* CORS restricted to configured origin (https required in production)
* Rate limiting: 10 req/60s on auth endpoints, 100 req/60s global
* Sensitive field stripping in response interceptor (passwordHash, token hashes)
* ValidationPipe whitelist + forbidNonWhitelisted (mass-assignment protection)
* PostgreSQL bound to 127.0.0.1 only (not exposed to network)

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 19, Vite, TypeScript (strict), Tailwind CSS v4, React Router v7, TanStack Query v5 |
| Backend | NestJS 11, TypeScript (strict), Zod-validated config |
| Database | PostgreSQL 16 via Docker Compose, Prisma ORM |
| AI | Provider abstraction (Ollama local / OpenAI-compatible cloud), deterministic insight engine first |

## Prerequisites

* Node.js ≥ 20.19 (developed on Node 24)
* PostgreSQL 16, either way works:
  * **Docker Desktop** → start the bundled database with `npm run db:up`
  * **Native install** (`winget install PostgreSQL.PostgreSQL.16`) → see "Native PostgreSQL" below

## Setup

```bash
npm install          # installs all workspaces
npm run build        # builds shared types, api, web (one-time, enables TS cross-links)
npm run db:up        # Docker path only: starts PostgreSQL
npm run db:migrate   # creates/apply migrations (Phase 2 adds domain models)

npm run dev          # runs API (:3333) + web (:5174) together
```

### Native PostgreSQL

If you installed PostgreSQL natively instead of using Docker, run once as the
`postgres` superuser:

```sql
ALTER ROLE postgres WITH PASSWORD 'businessos_dev_pw';
CREATE ROLE businessos LOGIN PASSWORD 'businessos_dev_pw' CREATEDB;
CREATE DATABASE businessos OWNER businessos;
GRANT ALL PRIVILEGES ON DATABASE businessos TO businessos;
```

(`CREATEDB` lets Prisma Migrate manage its shadow database.) The resulting
connection string is identical to the Docker one, so `apps/api/.env` needs no
changes between backends.

Verify:

* API → http://localhost:3333/api/v1/health → `"status": "ok"` when Postgres is up, `"degraded"` with an explicit reason when it isn't.
* Web → http://localhost:5174 → landing page shows live system status.

## Scripts

| Command | Purpose |
|---|---|
| `npm run dev` | API + web in watch mode |
| `npm run build` | Build types → api → web |
| `npm run typecheck` | Strict typecheck across all workspaces |
| `npm run lint` | ESLint over the monorepo |
| `npm test` / `npm run test:e2e` | API unit tests / e2e smoke (`TEST_REQUIRE_DB=true` also asserts DB connectivity) |
| `npm run db:up` / `db:down` / `db:logs` | Docker Postgres lifecycle |
| `npm run db:migrate` / `db:studio` | Prisma migrate dev / Prisma Studio |

## Environment variables

Copy `apps/api/.env.example` to `apps/api/.env` (a working copy ships for
local dev). Root `.env.example` mirrors the Docker Compose defaults.

| Variable | Where | Purpose |
|---|---|---|
| `DATABASE_URL` | apps/api | PostgreSQL connection string |
| `PORT` | apps/api | HTTP port (default 3001) |
| `CORS_ORIGIN` | apps/api | Allowed browser origin |
| `NODE_ENV` | apps/api | development / test / production |

The API refuses to boot if required variables are missing or malformed.

## Project structure

```
businessos-ai/
├── apps/
│   ├── api/                # NestJS REST API (/api/v1)
│   │   ├── Dockerfile      # Multi-stage production build
│   │   └── src/
│   │       ├── auth/       # register, login, JWT, RBAC
│   │       ├── organizations/
│   │       ├── crm/        # customers, contacts, deals, leads
│   │       ├── finance/    # invoices, payments, expenses
│   │       ├── inventory/  # products, warehouses, stock
│   │       ├── hr/         # employees, departments, job openings
│   │       ├── support/    # tickets, SLA tracking
│   │       ├── analytics/  # cross-domain dashboard rollups
│   │       ├── ai/         # copilot, tools, insights, actions
│   │       ├── notifications/
│   │       ├── search/     # cross-domain search
│   │       ├── tenancy/    # Prisma client extension + AsyncLocalStorage
│   │       └── common/     # mailer, audit, filters, interceptors
│   └── web/                # React SPA
│       ├── Dockerfile      # Multi-stage build → nginx
│       ├── nginx.conf      # SPA fallback + API proxy
│       └── src/
│           ├── pages/      # all route pages (CRM, Finance, HR, etc.)
│           ├── components/ # DashboardLayout, Modal, DataTable, etc.
│           └── lib/        # api-client, auth-context
├── .github/workflows/
│   └── ci.yml              # lint, typecheck, unit tests, e2e, docker build
├── packages/
│   └── types/              # shared API contract types
├── prisma/                 # schema + migrations
├── docs/                   # architecture, database, ai, security, deployment
├── docker-compose.yml      # Full stack: PostgreSQL + API + Web (nginx)
└── package.json            # npm workspaces root
```

## Deployment

### Docker (recommended)

```bash
# Copy and configure environment
cp apps/api/.env.example .env
# Edit .env with production secrets (JWT_ACCESS_SECRET, JWT_REFRESH_SECRET, etc.)

# Build and start all services
docker compose up -d --build

# Apply database migrations
docker compose exec api npx prisma migrate deploy --schema=prisma/schema.prisma
```

The stack runs on:
* **Web** → http://localhost:8080 (nginx serving SPA + proxying /api/ to backend)
* **API** → http://localhost:3333 (proxied through nginx)
* **Database** → 127.0.0.1:5432 (localhost only, not exposed to network)

### CI/CD

GitHub Actions pipeline (`.github/workflows/ci.yml`) runs on every push/PR:
1. Lint + typecheck (both apps)
2. Unit tests
3. E2E tests against real PostgreSQL
4. Docker image build verification

## Documentation

* [docs/architecture.md](docs/architecture.md) — system design, tenancy model, module map
* [docs/database.md](docs/database.md) — entity design (implemented Phase 2)
* [docs/ai.md](docs/ai.md) — copilot grounding, tools, action confirmation
* [docs/security.md](docs/security.md) — auth, RBAC, isolation strategy
* [docs/deployment.md](docs/deployment.md) — release plan

## Roadmap

Phases with hard gates (build ✓ · tests ✓ · manual verification ✓):

1. ✅ Architecture + repository setup
2. ✅ Database schema + migrations (33 models across tenancy, CRM, finance, inventory, HR, support, AI platform)
3. ✅ Authentication + multi-tenancy (register, login, refresh, tenant-scoped queries via Prisma extension)
4. ✅ Core CRM (customers, contacts, deals pipeline, leads with convert)
5. ✅ Finance (invoices, payments, expenses, accounts receivable)
6. ✅ Inventory & suppliers (products, warehouses, stock levels, low-stock alerts)
7. ✅ HR (departments, employees, job openings, candidates)
8. ✅ Support (tickets with SLA, priority, assignee, resolve/close)
9. ✅ Analytics (cross-domain dashboard rollups, KPI cards)
10. ✅ AI Copilot (10 tools, deterministic insight engine, chat endpoint)
11. ✅ AI action system (propose → confirm/reject → execute pending actions)
12. ✅ Notifications + audit logs + cross-domain search
13. ✅ Marketing landing page (features, pricing, multi-section)
14. ✅ Testing hardening (unit tests, edge-case e2e, RBAC/validation/tenant isolation)
15. ✅ Security review (helmet CSP/HSTS, CORS tightening, sensitive field stripping, DB port lockdown)
16. ✅ Deployment preparation (Dockerfile, docker-compose, GitHub Actions CI/CD, nginx SPA proxy)

## License

Proprietary — all rights reserved until otherwise decided.
