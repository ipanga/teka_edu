# Application architecture (Phase 2B proposal)

> **Status:** proposal for Codex review and owner acceptance, 2026-10-25. The stack below is the **owner-selected initial architecture, subject to compatibility verification**. Versions are *candidates* taken from Codex's primary-source research of 2026-10-25 (`/private/tmp/teka-phase2b-audit/codex-research-final.json`, `codex-package-compatibility.json`). **Nothing is installed, scaffolded, built or integration-tested.** Index: [README.md](README.md).

## 1. Shape: one proportionate application

```
 Browser (desktop, iPhone Safari / home-screen PWA, Android Chrome / PWA, tablets)
        │  HTTPS (Cloudflare → existing reverse proxy on the Web VPS)
        ▼
 ┌──────────────────────── Web VPS (OVHcloud, existing) ────────────────────────┐
 │  teka-web container (single Node.js 24 LTS process, Next.js App Router)      │
 │   ├─ UI routes: public, /app (family), /admin (Superadmin), /pedagogie       │
 │   ├─ /api/v1/auth/*   → authentication library handler (native routes)       │
 │   ├─ /api/v1/*        → versioned REST route handlers (thin)                 │
 │   └─ service layer    → actor resolution · authorisation · domain services   │
 │                         · Zod validation · audit · idempotency · aggregates  │
 └───────────────────────────────┬──────────────────────────────────────────────┘
                                 │ TLS, least-privilege DB roles, pooled
                                 ▼
 ┌──────── DB VPS (OVHcloud, existing PostgreSQL server) ────────┐
 │  NEW dedicated database + roles for Teka (to be created in an │
 │  approved later phase; none exists today)                     │
 └───────────────────────────────────────────────────────────────┘
```

No microservices, Redis, Kubernetes, queue service or separate admin app. Background work (e-mail sending, export preparation, aggregate snapshots, purges after grace periods) runs as **scheduled jobs inside the same codebase**, either a second process of the same image or a cron-invoked command. Rate limits use database storage, so no Redis is needed.

Infrastructure facts are dated: the Phase 0 audit (2026-10-25) observed the Web VPS running the old app and PostgreSQL 17.11 on the DB VPS with **no dedicated Teka database or role**. Nothing was re-audited in Phase 2B. A DB VPS existing does not mean a Teka database exists, and none is assumed. Production work stays separately gated ([PROJECT_CONTEXT.md](../../PROJECT_CONTEXT.md) §9–10).

## 2. Candidate stack and versions

| Concern | Choice | Candidate version (2026-10-25) | Verification status / limits |
|---|---|---|---|
| Runtime | Node.js LTS | **Node.js 24 LTS** (candidate patch 24.22.1 as recorded in Codex's source review; the exact patch is pinned and re-checked at Phase 3) | Node 26 is scheduled to move to LTS on 28 Oct 2026; do not call it LTS before then. Compatibility evidence is limited to Codex's 36 declared peer/engine comparisons (`codex-package-compatibility.json`), **not** an installation, resolved lockfile or production build. Local Node 22 was used only for static prototype QA |
| Framework | Next.js App Router + React | next **16.4.3**, react / react-dom **19.3.1** | Next documents Node ≥ 20.9 and TypeScript ≥ 5.1. Advisory GHSA-2464-fhr4-w9xw (Image Optimization SVG RCE) is patched in 16.4.1; the lockfile must also resolve a patched `sharp` (≥ 0.35.5). Re-check all advisories at Phase 3 lock time |
| Language | TypeScript | **7.0.2** listed by registry | Next's documented minimum is 5.1. Whether Next 16.4's build and type-check pipeline supports TS 7 must be **verified**; fall back to the latest supported 5.x/6.x line if not |
| Styling / components | Tailwind CSS + accessible primitives (shadcn/ui + Radix, per project context) | tailwindcss **4.3.3**; component library versions to pin in Phase 3 | Direction A tokens map to Tailwind theme variables; contrast check kept in CI |
| Authentication | Better Auth (+ Drizzle adapter, 2FA plugin; passkey candidate) | better-auth **1.7.13**, @better-auth/drizzle-adapter **1.7.13**, @better-auth/passkey **1.7.13** (core 1.7.13, utils 0.5.1) | 1.8.0-beta.2 is a prerelease (excluded). Declared peer ranges match the selected Next/React/Drizzle/pg versions (Codex read-only comparison of 36 declared peers/engines). Plugin decisions: [AUTHENTICATION_SECURITY.md](AUTHENTICATION_SECURITY.md) |
| Database | PostgreSQL | existing server observed at 17.11 (dated Phase 0 fact) | A dedicated Teka database and roles do not exist yet |
| ORM / migrations | Drizzle ORM + drizzle-kit (SQL migrations reviewed in PRs) | drizzle-orm **0.45.4**, drizzle-kit **0.31.11**, pg **8.23.1** | No schema generated, no migration written (Phase 2B scope) |
| Validation | Zod | **4.6.7** | Shared request/response schemas for `/api/v1` and forms |
| Tests | Vitest, Playwright, axe-core | vitest **5.0.5** (vite 8.3.5), @playwright/test **1.64.1**, axe-core **4.14.0** | axe-core was **not** run in Phase 2B (not installed) |
| Packaging / CI | Docker (one image), GitHub Actions, GHCR by digest | — | Manual, gated, reviewed production workflow only; never automatic deploys on push |

"Candidate" means latest stable as read from primary sources, with declared compatibility only. It is not a resolved lockfile, a production build or a security clearance. Phase 3 pins exact versions in a lockfile, runs the full test suite and re-checks advisories (direct and transitive) before any release.

## 3. Code organisation (proposed for Phase 3)

```
app/                       Next.js routes (UI) – no business rules
  (public)/  app/  admin/  pedagogie/
  api/v1/auth/[...all]/route.ts      library handler (basePath /api/v1/auth)
  api/v1/<domain>/…/route.ts         thin REST handlers → services
server/
  actor.ts        resolve the current adult from the session (status, verification, MFA/step-up, roles)
  authz/          can(actor, action, resource) – the production twin of the reference model
  services/       households, children, enrollments, sessions, observations, invitations,
                  account, admin, curriculum, aggregates, audit, idempotency
  db/             Drizzle schema, migrations, transaction helpers, RLS context setter
  jobs/           email outbox, exports, purges, aggregate snapshots
shared/
  contracts/      Zod schemas + TS types shared by UI, REST and future Flutter generation
  i18n/           French copy
```

**Rule:** UI pages and REST handlers call the same service functions with the same actor object. No page reads the database directly, and no handler re-implements authorisation. A future Flutter client calls the same `/api/v1` handlers ([API_FIRST_AND_PWA_STRATEGY.md](API_FIRST_AND_PWA_STRATEGY.md)).

## 4. Request pipeline (every protected request)

1. Resolve the session through the authentication library. The opaque session cookie is checked against the database; the cookie cache is disabled so a revocation is effective at the next request.
2. Build the **actor** from current database state: account status, e-mail verification, active staff roles, MFA/step-up state of this session. Never from the client.
3. Validate input with Zod; unknown fields are rejected.
4. `can(actor, action, resource)`: deny by default ([RBAC_AND_PERMISSION_MATRIX.md](RBAC_AND_PERMISSION_MATRIX.md)). For child data, membership and child grant are re-read; the client's household id is a hint only.
5. Open a transaction, set the RLS context (`SET LOCAL`), run the service, write the audit entry and the idempotency record, commit ([MULTI_TENANT_DATA_ISOLATION.md](MULTI_TENANT_DATA_ISOLATION.md)).
6. Respond with `Cache-Control: no-store` for every authenticated or admin response.

## 5. Environments

Local development: Docker Compose with an isolated local PostgreSQL, seeded only with fictional data. No permanent staging deployment. CI: typecheck, lint, unit (Vitest), contract tests, Playwright E2E at the four viewports, axe-core, token contrast, migration dry-run on an ephemeral database. Production: a later, separately approved phase with backups, a restore rehearsal and a rollback plan.

## 6. What Phase 2B did not do

No Next.js app, no package installation, no authentication or database code, no migrations, no Docker/CI files, no infrastructure or production access. The static prototypes and the reference model in `prototypes/phase2b/` are design aids only.
