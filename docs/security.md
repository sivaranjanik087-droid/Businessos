# Security

Status: strategy committed; implementation begins in Phase 3.

## Authentication & sessions

* Password hashing with argon2id (bcrypt fallback if native builds fail).
* JWT access tokens (15 min) + rotating refresh tokens (7 d), refresh tokens
  stored **hashed** in `RefreshToken` so sessions are revocable.
* Email verification and password reset via single-use expiring tokens; mail
  delivery sits behind a transport interface (console logger in dev — an
  honest, documented limitation until SMTP is configured).

## Authorization

Role matrix (OWNER → EMPLOYEE) enforced per-route by a roles guard; OWNER-only
surfaces: organization settings, invitations, billing view. AI tools carry
their own minimum-role metadata checked server-side.

## Multi-tenant isolation

Row-level tenancy enforced in three layers (guards → Prisma client extension →
isolation test suite). See docs/architecture.md §4.

## Platform hardening

* helmet security headers from the first commit (already enabled).
* CORS restricted to configured origins; credentials only for first-party.
* Global rate limiting from Phase 3; stricter buckets on auth and AI routes.
* Zod/class-validator input validation on every endpoint; global exception
  filter strips internals from error responses.
* Audit log for auth events, CRUD on sensitive entities, permission changes,
  AI actions (`source=AI`), organization changes.

## Secrets

`.env` files are gitignored; `.env.example` documents required variables.
Real secrets never enter the repository or client bundles.
