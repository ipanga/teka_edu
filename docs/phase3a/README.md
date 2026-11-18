# Phase 3A — local foundation, database and authentication (runbook)

> Status: **implemented locally; Codex's independent final local review: PASS WITH BLOCKERS for pre-production requirements** ([`evidence/codex/`](evidence/codex/README.md)); committed as `1fea46df25eadb0d4c9ba2043a0ca656cb067cda` on `codex/phase3a-foundation-auth` and pushed normally; first remote CI run [40258019495](https://github.com/ipanga/teka_edu/actions/runs/40258019495) succeeded (Codex review PASS); ready for owner review, not accepted by the owner. Local only: no deployment, no production resource, no real user or child data. Report: [`../../TEKA_EDU_PHASE3A_FOUNDATION_AND_AUTH_REPORT.md`](../../TEKA_EDU_PHASE3A_FOUNDATION_AND_AUTH_REPORT.md).

Related: [DEPENDENCIES.md](DEPENDENCIES.md) · [SECURITY.md](SECURITY.md) · [DATABASE.md](DATABASE.md) · [evidence/README.md](evidence/README.md)

## 1. What runs

One isolated Docker Compose project, **`teka-edu-phase3a`** (`compose.yaml`). Every published port is bound to `127.0.0.1` only.

| Service | Image | Local URL / port | Role |
|---|---|---|---|
| `app` | built from `Dockerfile` target `runtime` (Node `24.22.1-bookworm-slim@sha256:55fb5f5a…`) | **http://localhost:3000** | Next.js 16.4.3 standalone server, non-root, read-only filesystem, no capabilities |
| `db` | `postgres:17.11-bookworm@sha256:858bb5e9…` | `127.0.0.1:5433` → 5432 | PostgreSQL 17.11, volume `teka-edu-phase3a-pgdata`, database `teka_dev` |
| `mailpit` | `axllent/mailpit:v1.32.0@sha256:0790692b…` | UI/API **http://localhost:8025**, SMTP `127.0.0.1:1025` | Local test inbox; no relay; version check disabled |
| `migrate` | `Dockerfile` target `migrator` | — | One-shot: bootstrap roles + database, apply reviewed migrations |
| `tools` (profile `tools`) | `Dockerfile` target `tooling` | — | Typecheck, lint, unit/integration/E2E tests, Playwright Chromium 1.64.1 |

Use exactly `http://localhost:3000`: it is the configured origin. `http://127.0.0.1:3000` is a different origin and its state-changing requests are refused (`origin_mismatch`).

## 2. First start

```sh
# 1. Generate the git-ignored .env with random secrets (refuses to overwrite an existing one;
#    prints variable names only). Plain Node; inside Docker if the host has no Node 24:
docker run --rm -v "$PWD":/work -w /work node:24.22.1-bookworm-slim node scripts/setup-env.mjs
node scripts/setup-env.mjs --check            # optional: which variables are present

# 2. Build and start db + mailpit + one-shot migrate + app
docker compose up -d --build

# 3. Open http://localhost:3000 and the inbox at http://localhost:8025
```

`.env.example` documents the variables with placeholders only. There is **no default administrator** and no working default credential anywhere.

## 3. Everyday commands

```sh
docker compose ps                                   # state of the four services
docker compose logs -f app                          # application log (no tokens, bodies or cookies are logged)
docker compose run --rm migrate                     # re-run bootstrap + migrations (idempotent)
docker compose up -d --build migrate app            # rebuild after code changes
docker compose stop                                 # stop this project only
```

Never use `docker compose down -v` unless you deliberately want to erase the local dev database volume.

## 4. Tests (Node 24 inside the `tools` container)

```sh
docker compose --profile tools build tools                         # once
docker compose --profile tools run --rm tools npm ci               # once (fills the node_modules volume)
docker compose --profile tools run --rm tools npm ci --prefix tools/test-runner --engine-strict   # once: vitest + vite from their own lockfile (2026-11-18, test-runner isolation)
docker compose --profile tools run --rm tools npm run typecheck
docker compose --profile tools run --rm tools npm run lint
docker compose --profile tools run --rm tools npm run test:unit
docker compose --profile tools run --rm tools npm run test:integration   # real PostgreSQL 17, disposable teka_test_* DBs
docker compose --profile tools run --rm tools npm run build
docker compose --profile tools run --rm tools npm run test:e2e           # real Next server + Mailpit + Chromium, disposable teka_e2e_* DB
docker compose --profile tools run --rm tools npm run audit:prod
```

Integration and E2E suites create their own databases named `teka_test_<random>` / `teka_e2e_<random>`, refuse any other name for destructive operations, and drop them at the end. They never touch `teka_dev`. Rate-limit windows are reset **only** inside those disposable databases between tests; the limits themselves stay enabled.

## 5. Database operations

```sh
npm run db:bootstrap      # (tooling) create/realign roles teka_migrator + teka_app and the database
npm run db:migrate        # (tooling) apply src/server/db/migrations as teka_migrator
npm run db:generate       # (development) generate SQL from the Drizzle schema for review; never connects
```

Role model, invariants and the migration list: [DATABASE.md](DATABASE.md).

## 6. Local operator: initial Superadmin grant (Phase 3A: unusable by design)

```sh
docker compose run --rm migrate npm run operator:provision-staff -- \
  --email someone@exemple.test --role superadmin --reason "why" --operator "who"            # dry run
docker compose run --rm migrate npm run operator:provision-staff -- \
  --email someone@exemple.test --role superadmin --reason "why" --operator "who" \
  --execute --confirm someone@exemple.test                                                     # apply
```

Only an existing, active, e-mail-verified, fictional (`.test`) adult; only `superadmin`; one grant in the state `pending_mfa_enrollment`; all of that adult's sessions are revoked; audited. Staff functions stay disabled until staff MFA exists, so the grant unlocks nothing and the adult can no longer sign in with a password alone. See [SECURITY.md §8](SECURITY.md#8-staff-areas-and-provisioning).

## 7. Implemented vs deferred

| Implemented (Phase 3A) | Deferred (later, separately authorised) |
|---|---|
| Registration (e-mail + password), e-mail verification (24 h, each link reported successful at most once, atomic ledger), login, logout, forgotten password, reset (30 min, single use, all sessions revoked), database sessions (14 days sliding), restricted native auth surface, DB-backed rate limits | Parent 2FA and staff MFA (TOTP/passkeys), step-up re-authentication, account settings (password change in-app, devices, export, deletion), e-mail change |
| Initial household + owner membership (atomic, idempotent, audited), `/api/v1/me`, `/api/v1/households[/{id}]` | Child profiles, enrollments, caregiver invitations and grants, sessions, observations, statistics |
| `/admin`, `/pedagogie` and `/api/v1/admin/*`, `/api/v1/editorial/*` guarded server-side (always closed in 3A) | Superadmin dashboard and user management, editorial workflow, monthly lessons |
| Direction A public pages, auth pages, onboarding, parent shell with truthful empty state | PWA (manifest, service worker), offline, Flutter |
| Local Docker stack, reviewed SQL migrations, restricted runtime role | Row-level security (see DATABASE.md §5), production database, deployment |

Legal texts are **drafts** (not legally validated); real-device, Safari/Firefox, screen-reader and native-zoom checks are still pre-production prerequisites.
