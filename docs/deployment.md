# Deployment

Status: planned for Phase 16. Notes recorded now so early choices don't paint
us into a corner.

## Targets (provisional)

* API: Node 22+ container behind any container host (Render/Fly/Railway/ECS).
* Web: static build (`apps/web/dist`) served from Vercel/Netlify/CDN with
  `/api` routed to the API origin.
* Database: managed PostgreSQL 16 with automated backups; migrations applied
  via `prisma migrate deploy` in the release step — never `db push`.

## Release gates before Phase 16

* CI: lint + typecheck + unit tests + e2e against a real Postgres service.
* Health endpoint used as liveness/readiness probe (`/api/v1/health`).
* Environment variables documented in `.env.example`; no secrets in images.
