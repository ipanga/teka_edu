# Phase 3D implementation plan

> **Status (updated 2026-10-28, task `phase3d-batch1-stage-06`): G0 and G1a passed; G1b passed (Root's SQL apply gate); the D stack runs and migration 0016 is APPLIED to the D canonical database and FROZEN; Root's independent D1 re-verification of source 412 `ef2cdd9c…` passed its offline, real-PostgreSQL, privacy-gate, mail-preview, preservation and audit-classification checks ([`MAIL_DELIVERY.md`](MAIL_DELIVERY.md) §12). Root's browser QA passed (46 / 46), and Root's final local D1 gate is PASS WITH BLOCKERS (local D1 only; [`MAIL_DELIVERY.md`](MAIL_DELIVERY.md) §13). The exact D1 index is staged, with Root's actual-index review, the commit, push and actual exact-head CI (the rest of G1) pending.** Written by Claude Code CLI (native Claude Max subscription) under Codex (Root) orchestration. The D stack of `compose.phase3d.yaml` (project `teka-edu-phase3d`) is up: canonical app 3004, PostgreSQL 5436, Mailpit 8028 / 1028, with `.env.phase3d` (0600, no Resend key); the fixture app 3005 is not started. D canonical `teka_dev` has 17 applied migrations (0000–0016) and zero content, staff, user and outbox rows. Exactly Root's 96 allowlisted paths are staged; nothing is committed or pushed, and there is no D1 commit or CI run yet. D2 / D3 not started. Not owner-accepted; Phase 3D is not complete. *History:* until task `phase3d-batch1-db-tests-03`, 0016 and the compose override were authored only, with no D stack (MAIL_DELIVERY §9).

Authority: the owner's « Phase 3C acceptance and Phase 3D authorization » (2026-10-28; private copy hashed by Root in `/private/tmp/teka-phase3d-audit/codex-accepted-3c-baseline.json`, `owner_authority_sha256 8a3064bd…`). Phase 3D = **Pedagogical Editorial Administration, Monthly Content Approval and Transactional Email Integration**, in three internal batches 3D.1–3D.3. Not authorised: real monthly lesson authoring (September 2026 or any month), production deployment or any production operation, a real Resend send, a public webhook endpoint, DNS / Cloudflare / TLS / VPS changes, real staff or owner capability provisioning, the full Superadmin, Flutter, private offline PWA data, Phase 4.

## 0. Verified baseline (2026-10-28, read-only, before any change)

| Item | Value | How verified |
|---|---|---|
| Accepted head | `de339f71f73e454d1b61b1cc5913ec5d22b6ae8c` (branch `codex/phase3c-learning-engine`) = `origin/codex/phase3c-learning-engine` | `git status --porcelain=v2 --branch` (`+0 -0`, clean), `git rev-parse` |
| Tree | `7617c4b04b5b49a7d56e28a5de4640bcb18aaf4f` | `git rev-parse HEAD^{tree}` |
| Tracked files | 977, all equal to Root's baseline hashes | Claude's own verifier `/private/tmp/teka-phase3d-audit/claude-d0-verify.py` |
| Protected files | 591 exact (superset of the earlier 540) | same |
| Applied SQL + snapshots | 32 exact (0000–0015); journal 16 entries, prefix equal | same |
| Source digest | 384 files, `51dbbd38e91b9bf5e75d6514d072871b3037b23993a6f29a1447501748f6282f` (Root's formula), every file equal to Root's per-file map | same |
| Final CI of the accepted head | run 40612445327 (job 122566979557, 23 steps successful) — **Root's verification; not re-verified by Claude** | Root's task statement |
| Branch | `codex/phase3d-editorial-resend` created from `de339f7` with one `git switch -c` | `git switch -c` |

**Docker (read-only inventory, 2026-10-28):** A (`teka-edu-phase3a`, 3000/5433/8025/1025), B (`teka-edu-phase3b`, 3001/5434/8026/1026) and C (`teka-edu-phase3c`, 3002 canonical + 3003 fixture / 5435 / 8027/1027) containers are running and healthy; their volumes (`teka-edu-phase3{a,b,c}-{pgdata,node-modules}`) and images are present. None was touched. **Proposed D ports 3004, 3005, 5436, 8028 and 1028 are closed** on 127.0.0.1 and ::1 (connect probe, with the A/B/C ports as positive controls answering on 127.0.0.1).

**External facts read (read-only, no API call, no e-mail):** npm registry `resend` latest `6.35.0` (MIT, Node ≥ 20, runtime dependencies `postal-mime@2.7.6`, `standardwebhooks@1.1.1`; modified 2026-10-27). Resend official docs: idempotency keys 1–256 characters, kept **24 hours**, 409 `invalid_idempotent_request` (same key, different payload), 409 `concurrent_idempotent_requests` (retry later); 429 `rate_limit_exceeded` / `daily_quota_exceeded` / `monthly_quota_exceeded` with `retry-after` and `ratelimit-*` headers, default 10 requests/s per team; 401 `restricted_api_key` for a Sending-access key on non-send endpoints; webhooks signed Svix-style (`svix-id`, `svix-timestamp`, `svix-signature`) over the **raw** body, verifiable with `resend.webhooks.verify`; event types include `email.sent`, `email.delivered`, `email.delivery_delayed`, `email.bounced`, `email.complained`, `email.failed`, `email.suppressed`; retries keep the same `svix-id`. These are re-checked at implementation time (§3, D1 step 0).

**Owner-reported facts (not independently verified):** `notify.tootiye.com` is verified in Resend; a Resend API key exists and is securely saved; it was **not** supplied, read, located or installed; the intended identity is `Teka Edu <notifications@notify.tootiye.com>`. No domain or DNS test was performed.

## 1. Ground rules for every batch

1. Claude Code CLI is the only writer of project files and Git; Root (Codex) reviews and writes only private QA scratch. Native Claude Max only (`apiKeySource: none`); never the Anthropic API. The Resend SDK is e-mail software, not inference.
2. Accepted reports, pedagogy, design, prototypes, `docs/phase3{a,b,c}/` notes and evidence, and every applied migration SQL/snapshot stay byte-exact. Schema changes are new forward migrations from `0016`.
3. Every batch ends with Claude's self-checks recorded as self-checks, then Root's gate. Nothing is committed before Root's index review; push is normal (no force, amend, rebase, merge or PR).
4. No real e-mail leaves the machine: local, test and CI use Mailpit or an injected fake Resend client; a network guard makes any call to `api.resend.com` fail the test.
5. Only fictional `.test` adults, fictional children and `[FICTIF]` content, only in disposable `teka_test_*` / `teka_e2e_*` databases. Lifecycle tests use `fixture_authorization`; no test or fixture records an `owner_acceptance` (already a database rule, migration 0012).
6. `STAFF_FUNCTIONS_AVAILABLE` stays `false` (it keeps gating `/admin`). The editorial area gets its own feature-level gate (§4, CONTRACT_REVIEW §3.4).
7. Every service write follows the existing rules: one request transaction, context first, fixed lock order, fresh context and facts after every lock wait, `RETURNING` checks, typed refusals that roll everything back (R43, 3C decisions).
8. Docker changes (D compose override, env file, volumes, images) only after Root's architecture review of this plan.

## 2. Isolated Phase 3D stack (proposed here; created after Root's G1b gate in task `phase3d-batch1-db-tests-03`)

*Current:* the stack below exists except the fixture review app (3005, not started; its database is not created). Migration 0016 is applied and frozen in D canonical `teka_dev`, which holds 0 packages, revisions, decisions, publications, users, staff grants and outbox rows (Root's `codex-d1-final-physical-preservation.json`).

| Item | Value |
|---|---|
| Compose project | `teka-edu-phase3d` via a new override `compose.phase3d.yaml` on the unchanged `compose.yaml` (same pinned images: PostgreSQL 17.11-bookworm, Mailpit v1.32.0, Node 24.22.1-bookworm-slim; same runtime hardening: UID 1000, read-only root, tmpfs `/tmp`, `cap_drop: ALL`, `no-new-privileges`, loopback ports) |
| Canonical app | `127.0.0.1:3004` → 3000, `APP_ORIGIN=http://localhost:3004`, database `teka_dev` (must keep **0** packages, revisions, decisions and publications) |
| Fixture review app | profile `fixture`, `127.0.0.1:3005`, `APP_ORIGIN=http://127.0.0.1:3005`, `TEKA_ENV=test`, database `teka_e2e_editorial_review` (disposable; fictional editorial fixtures only) |
| PostgreSQL | `127.0.0.1:5436` → 5432, with the C error-log privacy settings |
| Mailpit | UI `127.0.0.1:8028`, SMTP `127.0.0.1:1028` |
| Volumes | `teka-edu-phase3d-pgdata`, `teka-edu-phase3d-node-modules` (re-declared names, as in 3C, so no A/B/C volume is reused) |
| Env file | `.env.phase3d` from `node scripts/setup-env.mjs --phase3d` (git-ignored, mode 0600, never overwritten); **no `RESEND_API_KEY`** |
| Cookies | `COOKIE_PREFIX = "teka3d"` (source constant in `src/server/config/cookies.ts`) |
| Commands | always `docker compose -p teka-edu-phase3d --env-file .env.phase3d -f compose.yaml -f compose.phase3d.yaml …` |

Root's existing C private QA helpers are reference only; Claude never overwrites Root receipts, oracles or Root-created records. A/B/C containers, env files, volumes, rows and images are inventoried before and after each D stack operation (ids, images, ports, mounts, status, env hash and mode, per-table fingerprints), as in 3C.

## 3. Batches

### 3D.1 — E-mail provider abstraction, templates, configuration, contracts

**As implemented (task `phase3d-batch1-source-01`):** see [`MAIL_DELIVERY.md`](MAIL_DELIVERY.md) for the delivered design and self-checks. Differences from the plan below: the catalogue module is `catalog.ts` (+ `codes.ts`, `outcome.ts`, `outbox.ts`, `resend-client.ts`); the migration is `0016_mail_outbox.sql` (one table for outbox jobs and ledger traces, Root Q1 = C); there is **no** `webhook.ts` (Root Q2 = W2); the invitation route file is unchanged (its 8 s budget lives in `Mailer.sendInvitation`); timeouts use a real `AbortSignal` (never `Promise.race`); notice call sites stage in-transaction through `stageNotice` on the request scope; the network guard is `tests/support/network-guard.ts` (Vitest setup file of the unit and integration projects); `scripts/test/mail-bundle-scan.ts` (`npm run test:mail-bundle`, new CI step after the build) scans the client bundle. Step 0 was done (registry + 6.35.0 source read; Root pre-approved the exact pin); the lockfile was generated in a one-off container of the pinned C tools image with the new `teka-edu-phase3d-node-modules` volume.

**Step 0 (no install yet):** re-verify `resend` on the registry (exact version, publish date, tarball integrity, licence, transitive tree `postal-mime`, `standardwebhooks`), re-read the official idempotency / errors / rate-limit / webhook pages, and confirm the SDK's request options (idempotency key, abort/timeout support, error object shape: `{ data, error }` with `name`/`statusCode`, response headers availability). Root reviews the proposed exact pin and lockfile delta **before** `npm install --save-exact` runs in the D tools container.

**Touch points (planned):**

| Path | Change |
|---|---|
| `src/server/auth/mailer.ts` | Keep the exported `Mailer` type and its five methods **unchanged** (`sendVerification`, `sendPasswordReset`, `sendPasswordChanged`, `sendInvitation`, `sendSecurityNotice`) and `SECURITY_NOTICE_KINDS`; `createMailer(cfg)` becomes a thin composition of the new modules. Callers (`auth.ts`, `http.ts`, `transaction.ts`, `instance.ts`, `account/service.ts`, `mfa/service.ts`, the invitation route) keep their call shapes |
| `src/server/mail/templates.ts` (new) | Pure renderer `renderMail(message, renderCtx)` → `{ subject, text, html }`; `renderCtx = { origin, mode: "local" \| "production", supportLine }`; French subjects/bodies, plaintext equivalent, mobile-first table layout, Direction A colours, `lang="fr"`, descriptive link text plus the visible URL; production mode has **no** local disclaimer and a post-render assertion refusing `localhost`, `127.0.0.1`, `[::1]`, `.test`, `http://` and « développement » |
| `src/server/mail/messages.ts` (new) | The closed message catalogue (kind → required variables), lifetimes taken from the existing auth constants (verification 24 h, reset 30 min, invitation 7 days; never duplicated literals) |
| `src/server/mail/config.ts` (new) | Pure `parseMailConfig(env)` and `validateProductionMailConfig(env)`; never reads a credential store, never prints values |
| `src/server/mail/transports/mailpit.ts` (new) | The current nodemailer transport behind `assertLocalSmtp` (unchanged behaviour) |
| `src/server/mail/transports/resend.ts` (new) | `createResendTransport({ client })` where `client` is injected (`{ emails: { send(payload, { idempotencyKey }) } }`); the real SDK client is constructed only by a factory that requires a validated production config; maps SDK results to outcomes (§CONTRACT_REVIEW §1.4) |
| `src/server/mail/delivery.ts` (new) | Bounded attempts, backoff with jitter, `Retry-After`, per-attempt timeout, opaque idempotency key per logical message, privacy-safe logging |
| `src/server/mail/ledger.ts`, `outbox.ts`, `recovery.ts` + migration `0016_mail_outbox.sql` (**Root chose Q1 = C**) | One table: token-free notice outbox + metadata-only ledger of token-bearing mails |
| ~~`src/server/mail/webhook.ts`~~ (**Root chose Q2 = W2**: deferred) | Not written; event mappings and verification requirements documented only (CONTRACT_REVIEW §1.8) |
| `src/server/config/env.ts`, `local-guards.ts` | Optional `MAIL_PROVIDER` (`mailpit` default when absent, for the existing A/B/C env files); `resend` refused while `TEKA_ENV` is local/test/ci; `getEnv` stays local-only; `RESEND_API_KEY` refused (present = configuration error) in local/test/ci |
| `src/server/config/cookies.ts` | `COOKIE_PREFIX = "teka3d"` |
| `src/app/api/v1/households/[householdId]/invitations/route.ts` | Uses the delivery outcome (`sent` / `failed` = failed or unconfirmed) with a bounded total budget; wording unchanged |
| `scripts/setup-env.mjs` | `--phase3d` flag (3004/5436/8028/1028; mutually exclusive with `--phase3b/--phase3c`) |
| `compose.phase3d.yaml` (new) | §2 |
| `.github/workflows/quality.yml` | Add `codex/phase3d*` to the push branches (otherwise this branch gets **no** CI); no Resend secret; new unit/integration suites are picked up automatically; the editorial E2E spec is added in 3D.3 |
| `package.json` / `package-lock.json` | `resend` exact pin (after Root's dependency gate) |
| `scripts/e2e/redaction.ts`, `scripts/test/integration-privacy-gate.ts`, `tests/integration/helpers/secrets.ts` | Register recipient addresses, links/tokens and provider error texts as guarded values; add NONSECRET sentinels for « provider error containing the recipient » and « idempotency key » under both reporters |

**Planned tests (counts are not claimed until run):**

- unit: `mail-templates` (every kind × local/production; no localhost/disclaimer in production; HTML escaping; plaintext parity; links only to the configured origin; no child name, household label, inviter, code, key or token outside the single action link); `mail-config` (provider selection, production validator refusals: wrong origin, http, localhost, missing/blank key, key with whitespace, wrong `from` domain/display, SMTP variables present, `RESEND_API_KEY` in local/test/ci); `mail-resend-transport` (fake client: success id → `accepted`; 400/401/403/422 → `rejected`; 409 `invalid_idempotent_request` → `rejected` (bug, never retried with a new key); 409 `concurrent_idempotent_requests`, 429, 500, 503 → `retryable`; thrown network/abort → `unknown`; same key reused on every retry of the same payload); `mail-delivery` (fake clock: attempt cap, backoff bounds, `Retry-After` honoured up to the cap and otherwise stop as `deferred`, per-attempt timeout → `unknown`, total budget); `mail-privacy` (captured console has no address, URL, token, key or provider message); no `mail-webhook` suite (Root Q2 = W2).
- integration (real PostgreSQL + real Mailpit): existing `auth-flows`, `invitations`, `mfa-*`, `account` suites unchanged and passing through the new mailer; ledger/outbox semantics if chosen (no token column, crash simulation between COMMIT and send, sweep within / after 24 h).
- E2E: the existing Mailpit journeys (verification, reset, invitation) unchanged.
- static: a build-output scan that `RESEND_API_KEY`, the key shape `re_…` and the `resend` module never appear in client chunks.

**Exit (D1):** type, lint, unit, integration, privacy gates (both reporters), build, Mailpit E2E subset; `npm audit --omit=dev --audit-level=high` unchanged at high/critical; Root's D1 gate, index review, commit and push (CI on `codex/phase3d*`).

### 3D.2 — Editorial backend, immutable revisions, approval, local publication

**Reuses** `monthly_package`, `package_revision`, `lesson_revision`, `lesson_activity`, `lesson_activity_competency`, `owner_decision`, `published_lesson` and the 0012 guards; the applied migration bytes stay unchanged. Everything new is additive (CONTRACT_REVIEW §2–§3). *(Corrected per Root Q7: the effective-visibility lookup used by `teka_lesson_revision_is_publishable` / `teka_current_lesson` needs a narrow forward SQL extension for the append-only `owner_visibility_change`, so those helpers are **not** behaviourally unchanged; Root reviews the exact function delta before application.)* Further Root requirements for D2: MFA **and** recent authentication enforced and the step-up proof consumed inside the authoritative SQL decision / visibility / publication functions (Q10); bounded raster assets in PostgreSQL (Q11); editorial feature disabled by default, fixture mode only in test/ci with a strict disposable database (Q6/Q12); canonical positive acceptance never executed (Q6).

**Additive migrations (proposal; names indicative, SQL reviewed by Root before it is applied anywhere):**

| Migration | Content |
|---|---|
| `0017_editorial_workflow.sql` | `editorial_revision_event` (append-only workflow transitions), `editorial_finding` + `editorial_finding_resolution` (append-only), `editorial_qa_gate` (append-only gate outcomes), `editorial_asset` (immutable, content-addressed by SHA-256 with provenance), `editorial_presentation` (immutable record of what was shown to the editorial owner), `owner_decision_attestation` (1:1 with `owner_decision`: actor, presentation, step-up), `editorial_publication_event` (append-only publish / withdraw / supersede); immutability triggers; deferred constraint triggers (every canonical `owner_acceptance` has an attestation; manifest asset entries exist with matching hashes) |
| `0018_editorial_roles_and_functions.sql` | NOLOGIN role `teka_editor` (no BYPASSRLS) owning narrow `SECURITY DEFINER` functions with pinned `search_path`, no PUBLIC execute, EXECUTE for `teka_app` only: import revision, transition, record finding / gate, record presentation, record decision, publish locally, withdraw. Each re-derives the actor from `teka_ctx_user()` and refuses everything else. *(Root D2 refinement: inside a PL/pgSQL function a new internal statement does NOT refresh `statement_timestamp()` — it stays the outer statement's start. So, after every actor / session / proof / package lock wait, each function captures `clock_timestamp()` and validates the unrevoked role grant, the epoch, the session's `password_totp` assurance and staff lifetime, and the step-up proof age (0 ≤ age ≤ 600 s, consumed atomically, session before proof) against that fresh value, revalidating at the decision before any side effect. A mandatory deterministic real-PG lock-wait test lets an expiry cross DURING the wait — the D1 mail guard applies the same rule, see MAIL_DELIVERY.md.)* |

**Touch points:** `src/server/editorial/*` (new services: import, validation, coverage, state machine, presentation, decision, publication), `src/shared/contracts/editorial.ts` (strict Zod request/response shapes), `src/server/authz/policy.ts` (feature-level editorial gate, actor-inferred capability decisions; `STAFF_FUNCTIONS_AVAILABLE` untouched), `src/server/http/staff-api.ts` + `src/app/api/v1/editorial/**` (real routes replacing the reserved 404 for the editorial area only), `src/server/db/schema/editorial.ts`, the C fixture seeder extended into `tests/fixtures/editorial/` (fictional packages only).

**API (fits ADMIN_API_CONTRACTS §8, extended):** `GET /editorial/packages`, `POST /editorial/packages` (create month), `POST /editorial/packages/{id}/revisions` (import JSON; Idem), `GET …/revisions/{n}` (manifest, coverage, gates, findings), `GET …/revisions/{n}/lessons/{level}/{date}`, `POST …/findings`, `POST …/gates`, `POST …/transitions` (`submit_for_review`, `request_changes`, `mark_ready_for_owner`), `POST …/presentations` (editorial owner opens the decision view), `POST …/decisions` (editorial owner, step-up), `POST …/withdrawals` (step-up). Every mutating route: same-origin, JSON, strict body, `Idempotency-Key`, `no-store`, problem+json.

**Planned tests:** see CONTRACT_REVIEW §4 (owner §13 mapping). Real PostgreSQL for all transaction, publication and authorisation tests; lock-based barrier tests for stale and concurrent operations, including the fresh-clock proof (a proof / session / role lifetime that expires WHILE the function waits on a lock is refused after the wait); the effective-visibility helper delta (Q7) reviewed by Root and tested before it is applied; catalog tests (definer inventory, owners, ACLs, `proconfig`, grants, no runtime UPDATE/DELETE on content); pinned-session continuity after supersession and withdrawal; canonical `teka_dev` fingerprint unchanged.

**Exit (D2):** migrations reviewed and applied forward to the D canonical database (0 content rows) and the D fixture database; type, lint, unit, real-PG integration, privacy gates, build; actual HTTP probes on the D apps; Root's D2 gate, index review, commit and push.

### 3D.3 — Editorial UI, browser workflows, full regression, final exact-head CI, report

**Touch points:** `src/app/pedagogie/**` (replacing the safe-state page only when the editorial gate allows; otherwise the existing denial states), `src/components/editorial/*` (editorial shell distinct from the family `AppShell` and from `/admin`), reuse of `LessonGuide` in read-only preview mode, A4 print stylesheet (`@page { size: A4 }`), French copy in `src/shared/i18n/editorial-fr.ts`. Screens: monthly overview; PS/GS coverage by teaching date; lesson list and preview; competency traceability (tag → activity); illustration review with provenance and alt text; findings and correction requests; revision history; owner decision page (plain-language summary, the system-bound fingerprint shown for reference only, owner's words field, visibility scope); publication status; withdrawal and supersession. Unknown outcomes follow the 3C frozen-intent rules.

**Tests:** `tests/e2e/editorial.spec.ts` (fixture lifecycle end to end with `fixture_authorization`, role refusals, MFA and step-up, stale presentation, publication visible to a fictional parent only after the decision, pinned session unchanged), axe at 360 / 390 / 768 / 1440, print emulation of the A4 preview; full regression (unit, real PG, full E2E including `visual-a11y.spec.ts` locally), privacy gates under both reporters, `npm audit`, production build. CI list gains `editorial.spec.ts`.

**Exit (D3):** Root's full independent QA, manual four-width review, index review, commit, push, **actual** exact-head CI success, then `TEKA_EDU_PHASE3D_EDITORIAL_AND_RESEND_REPORT.md` with the owner's 18 sections, its own documentation commit, and Root's out-of-band verification of the documentation head's CI. No owner acceptance is claimed.

## 4. Review gates and dependencies

| Gate | Before | Root reviews |
|---|---|---|
| G0 | any source or Docker change | this plan and CONTRACT_REVIEW; decisions on Q1–Q16 — **passed** (Root's architecture gate) |
| G1a | `npm install` | exact `resend` pin, tarball integrity, lockfile delta, audit delta — **pin pre-approved by Root**; the actual lock delta is reported for Root's review in the D1 source result |
| G1b | D stack creation, applying 0016 anywhere, any real-PG / E2E run | the **actual** `compose.phase3d.yaml` (dry review passed: `codex-d1-compose-review.json`), migration `0016_mail_outbox.sql`, `setup-env --phase3d`, A/B/C inventory before — first review returned six required corrections (`codex-d1-preliminary-findings.json`), corrected in task `phase3d-batch1-correct-resume-03`; **passed** (Root's SQL apply gate `codex-d1-sql-apply-gate-03.json`); 0016 applied on D and frozen (`codex-d1-applied-migration-freeze.json`) |
| G1 | D1 commit | D1 source, tests, privacy gates, Mailpit regression — Root's independent checks on source 412 `ef2cdd9c…` passed (MAIL_DELIVERY §12); Root's browser QA (46 / 46), curated evidence and final local D1 gate passed: PASS WITH BLOCKERS (MAIL_DELIVERY §13); exact index staged; **the actual-index review, commit, push and actual CI pending** |
| G2a | applying 0017/0018 anywhere | migration SQL, definer inventory, grants, lock order |
| G2 | D2 commit | D2 source, PG suites, actual HTTP probes |
| G3 | D3 commit | UI, E2E, axe, manual four widths, full regression |
| G4 | report | actual exact-head CI receipt; report review; documentation commit |

D2 depends on D1 only for the cookie prefix, the D stack and CI triggers; D3 depends on the D2 API. Routine corrections between gates need no owner approval; a material architecture change or anything outside the local scope stops for the owner.

## 5. Explicit non-goals in 3D

No real lesson content (the 44 September guides are future owner-gated authoring), no canonical package in any canonical database, no production config wired into a running app, no Resend key anywhere in the repository, CI or local env files, no real send, no webhook route, no change to Better Auth flows, token lifetimes, single-use semantics, invitation recipient rules, MFA, step-up, RLS or tenant isolation, no queue broker, Redis or new service.
