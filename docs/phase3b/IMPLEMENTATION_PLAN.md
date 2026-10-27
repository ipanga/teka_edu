# Phase 3B implementation plan (prepare-00, approved by Codex with refinements)

> **Status (updated 2026-10-26, batch2-01; history, superseded by the dated updates below, newest first):** **Codex approved this plan with refinements (`codex-plan-review.json`, decisions D1–D10 in `codex-pre-batch-decisions.json`). Batch 3B.1 (§2) is implemented, corrected (batch1-fix-02) and verified by Codex — as-built deltas in §2.8. Batch 3B.2 (§3) is implemented and self-verified with Codex's batch-2 refinements 1–4 — as-built deltas in §3.4, results in [`CURRENT_BATCH.md`](CURRENT_BATCH.md); pending Codex review. Batch 3B.3 is not started. Nothing is owner-accepted.**
>
> **Update 2026-10-27 (batch3-final-docs-stage-01; current):** source CI run [40471883176](https://github.com/ipanga/teka_edu/actions/runs/40471883176) on exact `ae5fce2` **succeeded**, all 21 steps (unit 278, real-PG 388, privacy gate 36, remote E2E 60; [Root receipt](evidence/codex/batch3-rate-storage/codex-batch3-rate-storage-source-ci-review.json)). The CI excludes the 12 global visual cases and skips the pinned-PDF hashes; Root's local full 72 / 216 a11y and pinned PDFs passed separately. All three batches of this plan are implemented and their authorised local QA is complete. **Final verdict PASS WITH BLOCKERS (local development);** the pre-production gates remain. Next: Root's documentation-index review, the documentation commit and its CI. Not owner-accepted.
>
> **Update 2026-10-27 (batch3-rate-storage-final-package-00; history):**
> - **Repair-head CI FAILED.** Run [40459158973](https://github.com/ipanga/teka_edu/actions/runs/40459158973) on `5173dbc`: unit 276 passed; integration 370 / 1 failed / 371; build, privacy gate and E2E skipped. Not rerun.
> - **As-built addition (auth rate limiting).** The native auth routes used Better Auth's built-in database rate-limit storage inside the wrapper's request transaction. Three P2 defects were found in that combination:
>   - B3-RATE-LIMIT-FIRST-INSERT-RACE (the CI cause);
>   - B3-NATIVE-RATE-KEY-SECRET;
>   - B3-NATIVE-RATE-CLEANUP.
>
>   They are fixed in `7eb0fffc…`, committed and pushed as `ae5fce2`, by an L0 family advisory lock and by the library's documented `customStorage` on the existing table (opaque `native:v1:` keys, target-row-only UPSERT). The limits, the allowlist and the product scope are unchanged, with no schema or dependency change.
> - **Verified:** Root's final local QA passes: unit 278, real-PG 388, privacy gate 36, a single full E2E run of 72, 216 fresh a11y audits and probes; B app `f51c6832…`. Then pending: the actual result of CI run 40471883176 on `ae5fce2` (since succeeded, above), then the documentation commit and its CI.
>
> Final verdict then PENDING the actual source CI result (now PASS WITH BLOCKERS, above). Rate-storage evidence: [`evidence/codex/batch3-rate-storage/`](evidence/codex/batch3-rate-storage/).
>
> **Update 2026-10-27 (batch3-package-final-docs-02; history):**
> - **Correction verified.** Root's fresh full QA on the then-current source `151ee638…` passed: unit 276, real-PG 371, a single full E2E run of 72, 216 a11y, NONSECRET privacy controls, preservation and cleanup.
> - **Repair committed.** The repair is committed as `5173dbc` and pushed normally. Its CI run 40459158973 was then in progress (superseded: FAILED).
> - **Exposure wording.** The observed exposure was a NONSECRET sentinel only. The underlying gap could have affected credential-bearing failed assertions. No real credential leak was observed or is claimed.
> - **Scope.** No product, schema or plan change.
>
> The final verdict was then PENDING that CI (it failed). Correction evidence: [`evidence/codex/batch3-correction/`](evidence/codex/batch3-correction/).
>
> **Update 2026-10-27 (batch3-docs-ci-history-00; history):** the exact-head CI run 40453505332 on `e1808ea` **failed** at the integration privacy gate. Unit 268, integration 371 and build passed; E2E did not run. The cause is P2 B3-CI-GITHUB-ANNOTATION-REDACTION; the observed exposure was a NONSECRET gate sentinel. It is corrected in three test-infrastructure files outside this plan's product scope (source `151ee638…`), and Root's independent controls pass. Root's full regression, the repair commit and its CI were then pending.
>
> **Update 2026-10-27 (batch3-package-final-docs-01):**
> - All three batches of this plan are implemented. Root's final source/UI QA passes on the 296-file source `2ab86882…`.
> - Root's results: one full E2E run of 72 tests (0 skipped/flaky/failed), unit 268, real-PG 371 (from `86ec8e7e…`, reused by hash identity), 216 a11y audits and a manual four-width review.
> - 3B.3 is committed as `e1808ea` (parent `4fa3755`) and pushed normally. Its exact-head CI run 40453505332 was in progress when this was written; no result is claimed. (Superseded: that run later failed; see the updates above.)
> - Where the as-built design differs from §4, the record is [`BETTER_AUTH_2FA_REVIEW.md`](BETTER_AUTH_2FA_REVIEW.md) §13. The plan text below is kept as approved.
> - Owner acceptance pending. Phase 3C not authorised.
>
> **Update 2026-10-26 (batch3-implement-00/01):** Codex passed the 3B.3 source gate with refinements R1–R4 (`codex-batch3-source-final-review.json`). The 3B.3 account and MFA **backend** is implemented in the working tree (uncommitted) with Codex's corrections B3-SESSION-CASCADE-LOCK, B3-PRIVACY-ADAPTED-SPECS and the R2 post-wait clock; as-built record in [`BETTER_AUTH_2FA_REVIEW.md`](BETTER_AUTH_2FA_REVIEW.md) §13. **Pending Codex's backend review**; the French UI/E2E is the next internal task; nothing applied to `teka_dev`, nothing owner-accepted.
>
> **Update 2026-10-26 (batch3-source-review-00):** Codex passed batch 3B.2 (`codex-batch2-final-review.json`); the reviewed commit `4fa3755` is pushed. Batch 3B.3 step 0 (§4.0) is written: [`BETTER_AUTH_2FA_REVIEW.md`](BETTER_AUTH_2FA_REVIEW.md), a pinned-source note plus a concrete proposal. It replaces parts of §4.2/§4.3 and decides D3–D6 (§6), **pending Codex's review**. No MFA, account or schema code exists yet.
>
> Original status line: plan only — nothing in this document is implemented. Prepared 2026-10-26 by Claude Code CLI (owner's Claude Max subscription, native CLI authentication) under Codex orchestration, on branch `codex/phase3b-family-security` created from the owner-accepted Phase 3A head `a6dbcf73582e449d1ecd43710d1b2b3b671aaf6f`. Scope = the owner's « Phase 3A acceptance and Phase 3B authorization » instruction: three internal batches (3B.1, 3B.2, 3B.3), then STOP. No Phase 3C, no production, no SSH/VPS/DNS/Traefik/Cloudflare, no legacy code or data, fictional `exemple.test` adults and local Mailpit only. Not in 3B: lesson delivery, learning sessions/events, observations, statistics, full Superadmin operations, editorial publishing, PWA offline data, Flutter.
>
> Sources read for this plan: the owner instruction; `PROJECT_CONTEXT.md`; `CODEX_KICKOFF_PROMPT.md`; `TEKA_EDU_PHASE3A_FOUNDATION_AND_AUTH_REPORT.md`; `docs/phase3a/{SECURITY,DATABASE}.md`; `docs/architecture/{PHASE3_IMPLEMENTATION_HANDOFF,DATABASE_CONCEPTUAL_MODEL,RBAC_AND_PERMISSION_MATRIX,MULTI_TENANT_DATA_ISOLATION,AUTHENTICATION_SECURITY,ADMIN_API_CONTRACTS}.md`; `docs/design/{HOUSEHOLD_AND_CHILD_PROFILES,FAMILY_ACCOUNTS_PRODUCT_REQUIREMENTS,AUTHENTICATION_AND_ONBOARDING_UX,PAGE_SPECIFICATIONS}.md`; the Phase 2B review hub view list; the current Phase 3A source (schema, migrations 0000–0002, roles/bootstrap, actor, policy, auth config and wrapper, route helpers, family pages, tests, `compose.yaml`, CI workflow); Codex's `codex-accepted-baseline.json` and `codex-primary-research.json` (PostgreSQL 17 RLS / `SET` / `CREATE POLICY` pages; Better Auth 2FA guide with the explicit instruction to inspect the pinned 1.7.13 source).

## 0. Ground rules for every batch

| Rule | How |
|---|---|
| Preservation | Accepted pedagogy, prototypes, illustrations, historical reports (Phase 1/2/2B/3A) and migrations `0000`–`0002` (incl. their `meta/` snapshots and journal entries) stay byte-exact. New migrations are additive (`0003+`). Living docs only are edited. `tools/design2b/model_check.mjs` is **never** run in the repository (it overwrites accepted evidence); if needed, only against a scratch copy outside the repo |
| Accepted 3A stack | Project `teka-edu-phase3a` (ports 3000/5433/8025/1025), `.env` and volumes `teka-edu-phase3a-pgdata` / `teka-edu-phase3a-node-modules` are never touched, stopped, rebuilt or migrated |
| Git | Simple literal commands only (no variables, heredocs, pipes or compound wrappers around Git mutations); no force, amend, reset, stash, rebase, merge, default-branch or settings change. Commits and the normal push of `codex/phase3b-family-security` only after Codex's independent review |
| Dependencies | None added unless necessary. The only expected one is **no new package at all**: the Better Auth `twoFactor` plugin ships inside `better-auth@1.7.13` (to be confirmed in 3B.3 step 0). Any new package needs a compatibility and `npm audit` review before install |
| Secrets | Never printed, logged, put in URLs that are retained, in Git, evidence or prompts. Generated values only in git-ignored, mode-0600 env files |
| Honesty | RLS is defence in depth; it does **not** defend against a compromised server process or stolen runtime credentials (§3.7). Controlled-clock tests are labelled as such. Nothing is reported as passed without an actual run |

## 1. Isolated Phase 3B local stack (planned; not created in prepare-00)

**Method: a Compose override on the existing file**, with explicit files, project name and env file on every command:

```
docker compose -p teka-edu-phase3b --env-file .env.phase3b -f compose.yaml -f compose.phase3b.yaml up -d --build
docker compose -p teka-edu-phase3b --env-file .env.phase3b -f compose.yaml -f compose.phase3b.yaml run --rm tools <cmd>
```

| Item | Phase 3A (unchanged) | Phase 3B |
|---|---|---|
| Project | `teka-edu-phase3a` | `teka-edu-phase3b` (`name:` in the override + `-p`) |
| App | 127.0.0.1:3000 | **127.0.0.1:3001**, `APP_ORIGIN=http://localhost:3001` |
| PostgreSQL 17.11 | 127.0.0.1:5433 | **127.0.0.1:5434** (separate cluster, so the new `teka_authz` role exists only there) |
| Mailpit UI / SMTP | 8025 / 1025 | **8026 / 1026** |
| Volumes | `teka-edu-phase3a-pgdata`, `teka-edu-phase3a-node-modules` | **`teka-edu-phase3b-pgdata`, `teka-edu-phase3b-node-modules`** — `compose.yaml` hard-codes `volumes.*.name`, so the override **must** re-declare both names (verified with `docker compose … config` before the first `up`) |
| Env file | `.env` | **`.env.phase3b`** (already covered by the `.env.*` ignore rule) |

- `scripts/setup-env.mjs` gains a `--phase3b` mode: writes `.env.phase3b` with the 3B ports/origin/project name and freshly generated random secrets, mode `0600`, `flag: "wx"` (refuses to overwrite), prints names only. `.env` behaviour is unchanged.
- Same images and services (app, db, mailpit, migrate, tools); no new infrastructure.
- Caveat recorded: the `tools` service bind-mounts the same working tree, so host-side `.next/` and `test-results/` are shared ignored outputs; the running 3A app uses its frozen image and is unaffected. Host `node_modules/` is empty (dependencies live only in Compose volumes), and the host Node is 22.x, so all Node work runs in the 3B `tools` container (Node 24.22.1).

## 2. Batch 3B.1 — child profiles, enrollments, composite tenant constraints, RLS

### 2.1 Schema (Drizzle schema files + migrations)

`0003_children_enrollments_grants.sql` (generated by `drizzle-kit generate`, then reviewed) and `0004_rls_context_and_policies.sql` (hand-written), following the 3A pattern (generated DDL, then reviewed hand-written invariants/grants).

| Table | Columns (all `NOT NULL` unless marked) | Constraints |
|---|---|---|
| `academic_year` (global, seeded in 0004 from the accepted calendar) | `id` text PK (`'2026-2027'`), `start_date` date (`2026-09-01`), `end_date` date (`2027-07-02`), `created_at` | UNIQUE (`id`, `start_date`, `end_date`); CHECK `start_date < end_date`; bounds immutable once referenced (BEFORE UPDATE trigger); runtime SELECT only; no RLS (global) |
| `household_membership` (existing) | — | **new** UNIQUE (`id`, `household_id`, `role`) so grants can require a caregiver membership by FK |
| `child_profile` | `id` uuid (server-generated `gen_random_uuid()`), `household_id` uuid → household, `preferred_name` text (≤ 40 code points, trimmed, no `@`, not digits-only), `english_support_step` text (nullable, `S1`–`S4`), `archived_at` (nullable), `created_by_user_id`, `created_at`, `updated_at`, `version` int ≥ 1 | UNIQUE (`id`, `household_id`); index (`household_id`, `archived_at`). No name or level uniqueness (two same-name or same-level siblings are distinct rows). No birthdate, photo, surname, school. Privacy deletion (`deleted_at`) deferred (legal) and not added |
| `child_enrollment` | `id` uuid, `household_id`, `child_id`, `academic_year_id`, `year_start`, `year_end`, `level` (`PS`/`GS`), `start_date` (nullable), `opened_at`, `closed_at` (nullable), `close_reason` (nullable: `level_change`/`year_change`), `created_by_user_id` | **FK (`child_id`, `household_id`) → child_profile(`id`, `household_id`)**; **FK (`academic_year_id`, `year_start`, `year_end`) → academic_year(`id`, `start_date`, `end_date`)**; CHECK `start_date IS NULL OR start_date BETWEEN year_start AND year_end`; CHECK (`closed_at IS NULL`) = (`close_reason IS NULL`); partial UNIQUE (`child_id`) WHERE `closed_at IS NULL` (one open enrollment); UNIQUE (`id`, `child_id`, `household_id`) for future learning-session FKs; trigger: keys/level/year immutable, only `start_date` of an **open** row and a one-time close may change |
| `child_grant` | `id` uuid, `household_id`, `membership_id`, `membership_role` text (CHECK = `'caregiver'`), `child_id`, `permission` (`read`/`record`), `granted_at`, `granted_by_user_id`, `revoked_at` (nullable), `revoked_by_user_id` (nullable) | **FK (`membership_id`, `household_id`, `membership_role`) → household_membership(`id`, `household_id`, `role`)** (a grant can only target a caregiver membership of the same household); **FK (`child_id`, `household_id`) → child_profile(`id`, `household_id`)**; partial UNIQUE (`membership_id`, `child_id`) WHERE `revoked_at IS NULL`; CHECK revocation pair consistency; trigger: one-time revocation only, never deleted by the runtime |

All composite FK columns are `NOT NULL` (no MATCH SIMPLE escape). The grant table is created now, before invitations, so the RLS no-grant / read-only / revocation negatives are real in 3B.1 (grants seeded through the owner-only service path added in 3B.2, or in 3B.1 tests through a labelled superuser fixture, §2.6).

### 2.2 Roles, request context and RLS (0004 + `scripts/db/roles.ts`)

**Roles.**
| Role | Attributes | Purpose |
|---|---|---|
| `teka_migrator` (existing) | owner of every table; NOBYPASSRLS | Applies migrations. Under `FORCE ROW LEVEL SECURITY` it sees **no** household-zone rows (no policy for it) — intended separation |
| `teka_app` (existing) | NOSUPERUSER NOBYPASSRLS NOINHERIT, owns nothing | Runtime; every household-zone access goes through restrictive + permissive policies |
| **`teka_authz` (new, created by `ensureRoles` as admin)** | `NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS` | Owns **only** the reviewed `SECURITY DEFINER` helper functions. Privileges: `SELECT` on `auth_session`, `auth_user`, `staff_role_grant`, `household`, `household_membership`, `child_profile`, `child_grant` (later `household_invitation`, `invitation_child_grant`, assurance tables); **no** INSERT/UPDATE/DELETE anywhere; a permissive `FOR SELECT TO teka_authz USING (true)` policy on the RLS tables it reads. `teka_migrator` is granted membership `WITH INHERIT FALSE, SET TRUE` only so migrations can `ALTER FUNCTION … OWNER TO teka_authz` |

No role receives `BYPASSRLS`; no superuser is used at runtime.

**One shared, server-derived request context** — `src/server/db/context.ts`:
- `withRequestContext(db, actorSession, fn)` opens **one** Drizzle transaction per request unit, and as its first statement runs `select set_config('teka.session_id', $1, true), set_config('teka.user_id', $2, true), set_config('teka.ctx_xact', pg_current_xact_id()::text, true)` — transaction-local only (`is_local = true`), never session-level `SET`. Values come only from the library-validated session (`auth.api.getSession`, cookie cache off) — never from a URL, body, header or the displayed household.
- Pages (RSC), `/api/v1` handlers and services receive the transaction handle `tx`; repositories accept only `tx`, never the pool. A lint-visible convention + a unit test assert that household-zone repositories have no `Db` parameter.
- `resolveActor` is split: library session validation (identity tables, no RLS) → then inside the context transaction: re-read user status/verification/staff state and the actor's active memberships (now visible through RLS).

**Validated context in SQL** — `teka_ctx_user()` (`SECURITY DEFINER`, owner `teka_authz`, `STABLE`, `SET search_path = pg_catalog, pg_temp`, every relation schema-qualified `public.…`, `REVOKE ALL … FROM PUBLIC`, `GRANT EXECUTE … TO teka_app`) returns the user id or `NULL`:
1. both GUCs present (`current_setting(…, true)`), UUID-shaped (regex; malformed → `NULL`, no cast error);
2. `teka.ctx_xact` equals the current top-level transaction id → a value left by a session-level `SET`, a role default or an earlier transaction is **stale and refused**, so "a `user_id` setting alone" never counts;
3. `public.auth_session` row with that id **and** that user, `expires_at > now()`;
4. `public.auth_user` row `status = 'active'` and `email_verified`;
5. staff rule: an adult holding an unrevoked staff grant is refused unless the session carries the 3B.3 MFA assurance (until 3B.3 lands: refused, matching 3A).

Helper predicates (same ownership/search_path/EXECUTE rules; argument-free except the row keys they test; read-only):
`teka_rls_is_active_member(hid)`, `teka_rls_is_owner(hid)`, `teka_rls_can_read_child(hid, cid)` (owner of an active household, or active caregiver membership with an unrevoked grant on that child), `teka_rls_can_record_child(hid, cid)` (owner, or grant `record` — used by 3C tables; defined and unit-tested now), `teka_rls_household_is_bootstrappable(hid)` (household `created_by_user_id = teka_ctx_user()` and it has **no** membership yet). Each calls `teka_ctx_user()` itself; none accepts a user id argument, so no caller can ask "what may user X do".

**Policies** (each table: `ENABLE` + `FORCE ROW LEVEL SECURITY`):
- One **`AS RESTRICTIVE FOR ALL TO teka_app USING (teka_ctx_user() IS NOT NULL) WITH CHECK (teka_ctx_user() IS NOT NULL)`** policy on every household-zone table → missing, malformed, stale or expired context = 0 rows / rejected writes, whatever the permissive policies say.
- Permissive, per command, `TO teka_app` (anything not listed is denied by default):

| Table | SELECT (USING) | INSERT (WITH CHECK) | UPDATE (USING / WITH CHECK) | DELETE |
|---|---|---|---|---|
| `household` | `teka_rls_is_active_member(id)` | `created_by_user_id = teka_ctx_user()` (bootstrap; no `RETURNING` needed, id generated server-side) | owner (3B: display name only, column grant) | none |
| `household_membership` | own row (`user_id = teka_ctx_user()`) **or** active member of that household | bootstrap owner row: `user_id = teka_ctx_user() AND role = 'owner' AND teka_rls_household_is_bootstrappable(household_id)`; 3B.2 adds the invitation path (§3.2) | owner ends a caregiver membership; a caregiver ends their own (leave) | none |
| `child_profile` | `teka_rls_can_read_child(household_id, id)` | owner of an active household | owner (both clauses) | none |
| `child_enrollment` | `teka_rls_can_read_child(household_id, child_id)` | owner | owner (trigger limits columns) | none |
| `child_grant` | owner, or the grantee's own membership | owner (3B.2) | owner revokes (3B.2) | none |
| `idempotency_record` | `actor_user_id = teka_ctx_user()` | same | — | same (expired rows) |

- **Recursion:** policies never query an RLS table directly; they call the definer helpers, whose queries run as `teka_authz` and hit only its `USING (true)` SELECT policy (no function calls) → no policy recursion. A test asserts that no policy expression references a table (catalog check on `pg_policies`).
- **Existing invariant trigger:** `teka_household_requires_owner()` (0001) is replaced in 0004 by `CREATE OR REPLACE` with the same body, schema-qualified, `SECURITY DEFINER`, owner `teka_authz`, so the "at least one active owner" check sees every row regardless of the caller's RLS visibility (otherwise an invisible household could make it pass vacuously). The 0001 file stays byte-exact; new triggers (enrollment/grant guards) follow the same rule.
- `TRUNCATE` is not covered by RLS → `teka_app` holds no TRUNCATE privilege (asserted). No runtime DELETE on household-zone tables.
- **Trust boundary of the definer functions (documented in `docs/phase3b/SECURITY.md` at delivery):** they can only *read* identity and household rows to answer boolean/uuid questions about the **current validated context**; they write nothing, take no user-id argument, cannot be executed by `PUBLIC`, are owned by a role that cannot log in or bypass RLS, and pin `search_path`. Their correctness is part of the reviewed migration; a test enumerates every `prosecdef` function and checks owner, `proconfig` search_path, ACL and volatility.

### 2.3 Services and API (`/api/v1`, problem+json, strict Zod contracts)

| Method / path | Who | Notes |
|---|---|---|
| `GET /api/v1/households/{hid}/children?archived=false\|true` | member | only children the actor may read (RLS + service filter); caregiver without grant → empty list |
| `POST /api/v1/households/{hid}/children` (Idempotency-Key) | owner | `{ preferredName, level: "PS"\|"GS", academicYear: "2026-2027", startDate: null\|"YYYY-MM-DD" }` → `201 { child: { id, version }, enrollment: { id, level } }`; one transaction: child + open enrollment + audit + idempotency record. `422 invalid_name`, `422 date_outside_year`, `422 unknown_field` (any client `id`, `householdId`, `ownerId`) |
| `GET /api/v1/children/{cid}` | owner / granted caregiver | household derived from the child row; `{ id, householdId, preferredName, englishSupportStep, archivedAt, version, activeEnrollment, previousEnrollments }` |
| `PATCH /api/v1/children/{cid}` | owner | `{ preferredName?, englishSupportStep?, startDate?, expectedVersion }` (startDate edits the open enrollment) → `200 { version }`; `409 version_conflict` (`currentVersion`), `409 child_archived` |
| `POST /api/v1/children/{cid}/enrollments` | owner | `{ level, academicYear, startDate, expectedVersion }` → `201`; closes the open enrollment (`level_change`/`year_change`) and opens the new one in one transaction, history kept; `422 same_level` |
| `POST /api/v1/children/{cid}/archive` / `…/restore` | owner | `{ expectedVersion }` → `200`; archived = read-only, no edits/enrollment changes (`409 child_archived`) |

- Unknown, malformed, other-household and non-granted child ids → identical `404 not_found` (application check first; RLS would also return 0 rows). A path household that is not the child's household → `404`. Read-only caregiver attempting a write → `403 forbidden` (they can read the child, so 404 would be inconsistent; matches the RBAC matrix).
- Audit: `child.created`, `child.updated`, `child.enrollment_changed`, `child.archived`, `child.restored` with pseudonymous ids only — never the preferred name.
- `src/server/authz/policy.ts` gains `decideChildRead/Write/Record`, `decideEnrollmentChange`, ported from the reference rules (`M.can()` cases translated into unit tests, not the prototype code).
- No `/children/{cid}/today`, sessions or stats endpoints (3C).

### 2.4 UI (Direction A, French, existing tokens/components)

Reuse `AppShell`, `Button`, `Field`, `ErrorSummary`, `Notice`, `StateCard`, `Icon`, `useFocusOnReveal`, forms `api.ts`; patterns from Phase 2B views V06 (add/edit child, closed enrollment, archived profile), V07 (child chooser pills on phones, cards side by side on wide screens), V08 denial page « Profil introuvable » (statistics part **not** implemented).

| Route | Content / states |
|---|---|
| `/app` « Mes enfants » | Real list of readable children (preferred name, level, start date or « Non définie — rien n'est compté avant »), child selector, « Ajouter un enfant » (owner only), archived section link. Empty state (owner: add CTA; caregiver without grant: « Aucun profil ne vous a été confié »). Each child card says « Aucune séance enregistrée pour l'instant » (no fictional progress) |
| `/app/enfants/ajouter` | Name, level radio PS/GS, academic year (2026-2027 only), optional start date within bounds; error summary, loading, success focus, idempotent retry |
| `/app/enfants/[childId]` | Profile, active enrollment, « Inscriptions précédentes » history; owner actions; caregiver read-only view |
| `/app/enfants/[childId]/modifier` | Edit + level change (explains that history is kept) + archive / restore (separate wording from deletion; deletion shown as a deferred, non-operational notice) ; `409` conflict « modifié par un autre adulte » without overwriting |
| `/app/enfants?archives=1` | Archived profiles with « Restaurer » |

Display household: a non-authoritative display cookie (`teka.display_household`, HttpOnly, SameSite=Lax) validated against current memberships on every request (fallback: owned household, then first). Opening a child aligns the displayed household to **the child's** household with the notice « Foyer affiché : …, celui de ce profil »; a denied child changes nothing on screen.

### 2.5 Carry-over changes to 3A code (not weakened)

- `resolveActor` / `withActor` / page actor helpers move household reads into `withRequestContext`; `createInitialHousehold` inserts with a server-generated id (no `RETURNING` on the RLS-filtered table), keeps its row lock and stale-actor re-reads, and still forces the deferred check.
- 3A auth flows (registration, verification, login, logout, reset, rate limits, staff denial) are unchanged; they touch only identity tables (no RLS).
- **Migration upgrade test:** apply 0000–0002, seed 3A-shaped data (adults, a household with its owner), apply 0003+, then prove the owner still reads/creates through the runtime role with a valid context and gets nothing without one.

### 2.6 Tests (real PostgreSQL 17, restricted runtime role)

New `tests/integration/rls/*.test.ts`, `children.test.ts`, `enrollments.test.ts`, `request-context.test.ts`; unit tests for contracts/policy; E2E `children.spec.ts`.

Fixture rule: arrange data through the real services with a valid context; where a state cannot be reached through a 3B.1 service yet (e.g. a caregiver grant before 3B.2), a clearly labelled **superuser fixture connection** (`teka_admin`, disposable `teka_test_*` databases only) inserts it; **every assertion runs as `teka_app`**. 3A tests that arranged household rows through `migratorHandle()` are migrated to this rule, with a provenance comment (FORCE RLS intentionally removes the migrator's household visibility); no assertion is weakened.

Mapping of the owner's **12 mandatory RLS negatives**:

| # | Requirement | Test (API = real handler + HTTP in E2E; SQL = direct statements as `teka_app`) |
|---|---|---|
| 1 | Household A cannot read/modify B's children | SQL: with A's valid context, `SELECT`/`UPDATE`/`INSERT` on B's child → 0 rows / RLS error; API: B's child id → 404, PATCH → 404, nothing changed |
| 2 | Manipulated child ids | API: random UUID, malformed id, B's child under A's household path → identical 404; SQL: `UPDATE … WHERE id = B_child` → 0 rows |
| 3 | Manipulated household ids | API: body/path `householdId` of B on create → 422 `unknown_field` / 404; SQL: `INSERT child_profile(household_id = B)` with A's context → WITH CHECK violation; enrollment with mismatched `(child_id, household_id)` → FK violation |
| 4 | Caregiver without grant | caregiver of A with no grant: list empty, child 404 (API), `SELECT` 0 rows (SQL) |
| 5 | Read-only caregiver | grant `read`: reads child; PATCH/archive/enrollment → 403 (API); `UPDATE`/`INSERT` → 0 rows / violation (SQL); `teka_rls_can_record_child` false; no learning-record table exists in 3B, so the positive « record » path is exercised in 3C — stated, not faked |
| 6 | Same-level siblings | two PS children of A: distinct ids/enrollments; editing/archiving one leaves the other unchanged; a caregiver granted one sees only that one |
| 7 | Membership/grant change | revoke the grant (or end the membership) while the caregiver's session stays valid → next request 404 / 0 rows; re-grant → visible again |
| 8 | Missing / malformed / expired context | no GUC, non-UUID GUC, session id of another user, expired session (controlled clock and a real `expires_at` in the past), deleted session, suspended/unverified adult, stale `ctx_xact` from a session-level `SET` → 0 rows and rejected writes |
| 9 | Reused pooled connection | pool `max = 1`: tx A (context A) commits, next tx without context → 0 rows; next tx with context B → only B's data |
| 10 | Failed transaction | tx sets context A then throws → rollback; next tx on the same client sees nothing; savepoint: context set inside a rolled-back savepoint reverts |
| 11 | SQL role restrictions | `teka_app`/`teka_authz`/`teka_migrator` attributes (no superuser/BYPASSRLS/CREATEROLE), table ownership, `relforcerowsecurity` on every household-zone table, no TRUNCATE/DELETE, cannot `SET ROLE teka_authz`, cannot execute helpers as `PUBLIC`, definer function owner/search_path/ACL inventory, `teka_app` cannot `ALTER TABLE … DISABLE ROW LEVEL SECURITY` or create policies |
| 12 | Direct SQL and API | each negative above appears both as a direct-SQL case and as an API (integration handler + E2E over real HTTP) case |

Plus: composite-FK negatives (enrollment/grant pointing to another household's child or membership; grant to an owner membership), one-open-enrollment race (two concurrent level changes → one succeeds, other `409 version_conflict`), idempotent child creation (same key replay, different body 409, concurrent same key), optimistic concurrency, academic-year bound checks, archive/restore state guards, `decide*` unit tests ported from the reference cases, E2E at 360/390/768/1440 with axe-core.

### 2.7 CI

`.github/workflows/quality.yml`: add `codex/phase3b*` to the push trigger (today only `codex/phase3a*` runs, so a 3B push would **not** be tested), run the new integration files (already picked up by the integration project) and add `children.spec.ts` (later `invitations.spec.ts`, `account.spec.ts`, `staff-mfa.spec.ts`) to the E2E list. No deployment, SSH or secrets added.

### 2.8 As-built deltas of batch 3B.1 (Codex refinements applied; self-review corrections)

| Topic | Plan | As built |
|---|---|---|
| Expiry clock (D1) | `expires_at > now()` | `expires_at > statement_timestamp()`; tested with a session expiring during an open transaction (real `pg_sleep`) |
| Cookie namespace (D2, isolation) | — | Every cookie prefixed `teka3b` (session and display); `src/server/config/cookies.ts`; tests adapted without weakening attributes |
| Display household (D2) | `teka.display_household` | `teka3b.display_household`, written only by `POST /api/v1/display-household` (Origin + membership check); pages re-validate; child pages display the child's own household; `DisplayAlign` client call remembers it |
| Child name rule | ≤ 40, no `@`, not digits-only | 1–40 code points, ≥ 1 letter, no `@`, no run of ≥ 2 digits, no control/format character (DB CHECK: same minus the letter rule); duplicates allowed |
| `teka_authz` privileges | SELECT on the tables it reads | **Column-level** SELECT on exactly the columns the helpers read (no token, password, e-mail, name); `USING (true)` SELECT policies on household, membership, child_profile, child_grant only |
| `child_grant` runtime access | owner INSERT/UPDATE (3B.2) | SELECT only in 3B.1 (no INSERT/UPDATE privilege or policy); caregiver states in tests and review data are labelled superuser fixtures |
| One open enrollment | partial UNIQUE (`child_id`) | partial UNIQUE (`child_id`, `household_id`): equivalent, but never answers before the composite FK for another household's child (self-review: existence oracle) |
| Archived-child enrollment guard | not planned as trigger | SECURITY DEFINER **AFTER** trigger `child_enrollment_requires_active_child` (a BEFORE trigger ran before the RLS check: archive-state oracle, corrected) |
| Row guards | key immutability | Also: created at version 1 / open / unrevoked; version advances by exactly 1; archived profile read-only except restore |
| Archived list route | `/app/enfants?archives=1` | `/app/enfants/archives`; `/app/enfants` redirects to `/app` |
| Household/child path | 404 on mismatch | `GET /api/v1/households/{hid}/children/{cid}` implemented (mismatch = same 404) |
| Problem codes | `invalid_name`, `date_outside_year` | promoted to the top-level code when they are the only field error; `child_not_archived` added for restore |
| Actor resolution | split | `resolveIdentity` (proxy, staff pages) + `loadActor` inside the context transaction; bodies and Idempotency-Keys parsed before the transaction opens |
| Migration safety | tests | `runMigrations(url, folder?)` for temporary partial/broken copies; upgrade from 0002 with 3A data and failed-migration atomicity tested on clean and upgraded databases |

## 3. Batch 3B.2 — invitations and per-child caregiver permissions

### 3.1 Schema (`0005_invitations.sql` generated + `0006_invitation_rls.sql` hand-written)

| Table | Columns | Constraints |
|---|---|---|
| `household_invitation` | `id` uuid, `household_id`, `invited_email` (lowercase, CHECK), `token_hash` (SHA-256 hex of a 32-byte random token), `purpose` (= `household_invitation`), `inviter_membership_id`, `inviter_role` (= `owner`), `status` (`pending`/`accepted`/`revoked`), `expires_at` (created + 7 days), `accepted_by_user_id`, `accepted_membership_id`, `accepted_at`, `revoked_at`, `created_at` | UNIQUE (`id`, `household_id`); UNIQUE (`token_hash`); FK (`inviter_membership_id`, `household_id`, `inviter_role`) → membership(`id`, `household_id`, `role`); FK (`accepted_membership_id`, `household_id`) → membership(`id`, `household_id`); CHECK (`status = 'accepted'`) = (`accepted_membership_id IS NOT NULL` and `accepted_by_user_id IS NOT NULL`); partial UNIQUE (`household_id`, `invited_email`) WHERE `status = 'pending'`; "expired" is derived (`expires_at <= now()`), never a client choice |
| `invitation_child_grant` | `invitation_id`, `household_id`, `child_id`, `permission` (`read`/`record`) | PK (`invitation_id`, `child_id`); FK (`invitation_id`, `household_id`) → invitation; FK (`child_id`, `household_id`) → child_profile |
| `household_membership` (existing) | `invitation_id` (nullable, new) | FK (`invitation_id`, `household_id`) → invitation (MATCH SIMPLE is acceptable here because NULL means "owner bootstrap"; the caregiver insert policy requires it NOT NULL); partial UNIQUE (`invitation_id`) WHERE NOT NULL (one membership per invitation) |

### 3.2 Flows

- **Create** (owner, Idempotency-Key, rate limit per household per day): `{ email, grants: [{ childId, permission }] }` (none pre-selected in the UI; may be empty); refuses self-invitation (`422 self_invitation`), an active member (`409 already_member`), an existing pending one for that address (`409 invitation_pending`). Token: `crypto.randomBytes(32)` base64url; only `token_hash` stored. E-mail (Mailpit) contains no child name and no household label.
- **Link and handoff (no secret retained in URLs):** the e-mail link is `/invitation/ouvrir#jeton=<token>` (fragment: never sent to the server, never in access logs or `Referer`). The page reads the fragment once, removes it with `history.replaceState`, and POSTs it to `POST /api/v1/invitations/handoff`, which validates only the format and sets a short-lived (30 min), HttpOnly, SameSite=Lax cookie scoped to `/invitation` and `/api/v1/invitations`, then navigates to `/invitation` (no token in the URL). Not signed in → `/connexion?suite=invitation` (fixed allow-listed `suite` value; no open redirect) → after sign-in back to `/invitation`. The cookie is cleared on accept, refusal, wrong account or expiry. Tokens never appear in logs, audit, evidence or screenshots.
- **Preview** (`POST /api/v1/invitations/preview`): only a signed-in, active adult with a **verified** e-mail equal to `invited_email`, holding the token, on a pending, unexpired invitation → `{ grants: [{ preferredName, permission }], expiresAt }`; no household id/label, no child id. Everyone else gets the generic states (`401 sign_in_required`, `403 email_unverified`, `403 invitation_wrong_account` without detail, `410 invitation_expired|revoked|used`, `404 invitation_invalid`).
- **Accept** (`POST /api/v1/invitations/accept`, Idempotency-Key): one transaction — lock the invitation row `FOR UPDATE` (by `token_hash`), re-check every preview condition, insert exactly one caregiver membership (`invitation_id` set) and exactly the invited grants, mark `accepted`, audit, set constraints immediate. Same adult replay → `200` with the same `membershipId`, nothing duplicated; a stale child (archived or moved) → `409 invitation_grants_stale`; already a member → `409 already_member`.
- **RLS for the invitee bootstrap (no generic owner-privilege function):** the server additionally sets `teka.invitation_token_hash` (transaction-local) for preview/accept. Narrow policies: invitee `SELECT`/`UPDATE` on `household_invitation` only where `token_hash = current_setting('teka.invitation_token_hash', true)` **and** `invited_email` = the validated context user's verified e-mail **and** pending and unexpired; `UPDATE` WITH CHECK only to `status = 'accepted'`, `accepted_by_user_id = teka_ctx_user()`, `accepted_membership_id` = the new membership; caregiver membership `INSERT` WITH CHECK `user_id = teka_ctx_user() AND role = 'caregiver' AND teka_rls_invitation_acceptable(invitation_id, household_id)`; grant `INSERT` WITH CHECK requires an exactly matching `invitation_child_grant` row for that membership's invitation; preview names come from a purpose-specific definer function `teka_invitation_preview()` (reads the token-hash GUC; returns only `(preferred_name, permission)` rows) — not a broad child read path.
- **Owner management:** `GET /households/{hid}/members` (owner sees e-mails and grants; caregivers see masked e-mails and only their own grants), `PUT /households/{hid}/members/{mid}/grants` (`expectedVersion` on the membership or a household-level grant version; revokes and inserts in one transaction), `DELETE /households/{hid}/members/{mid}` (owner removes a caregiver: membership `removed`, all grants revoked), `POST /households/{hid}/members/me/leave` (caregiver), `GET/POST …/invitations`, `POST …/invitations/{iid}/revoke`. All audited (`invitation.*`, `grant.*`, `member.*`).
- **Immediate revocation:** RLS helpers read grants live on every statement; services re-read in the request transaction; no cookie cache. A revoked caregiver with a live session gets `404` on the next request.
- **Multiple households:** the switcher lists active memberships; every resource request derives its household from the resource; switching clears transient UI state; unauthorized resources stay 404 after switching (N19).
- **UI:** `/app/foyer` members, grants per child (none / « Lire les progrès » / « Lire et enregistrer séances et observations »), pending/accepted/revoked/expired invitations, invite dialog (no child ticked by default); `/invitation` generic/preview/accept/wrong-account/expired/revoked states (Phase 2B V10 wording).

### 3.3 Tests

Fixtures from the owner instruction: Household A with two same-class children, Household B with an unrelated child, a caregiver granted only one child of A, a read-only caregiver, expired (controlled clock + real past `expires_at`), revoked, wrong-adult, unverified-invitee, concurrent acceptance (same adult ×5 → one 201 + replays; accept vs revoke race → exactly one outcome), a caregiver whose grant is revoked while the session remains active, household switching (N19), duplicate-membership attempts, stale grants, rate limit, token-in-log/URL scan of captured server output and E2E traces, problem+json consistency.

### 3.4 As-built deltas of batch 3B.2 (Codex refinements 1–4 applied; self-review)

| Topic | Plan | As built |
|---|---|---|
| Handoff cookie (refinement 1) | one cookie on `/invitation` **and** `/api/v1/invitations` | A cookie has ONE path: `teka3b.invitation`, `Path=/api/v1/invitations`, HttpOnly, SameSite=Lax, Secure on HTTPS; 30 min from the anonymous, format-only handoff (no database lookup), re-issued shorter by an authenticated preview when the invitation expires sooner (until then the cookie may outlive the invitation; the server's expiry check is authoritative on every preview and accept — R45). The generic page `/invitation` carries nothing: it calls `POST /api/v1/invitations/preview` same-origin. Kept on 401 / unverified / 409 / 429 / 500, cleared on wrong account, invalid, expired, revoked, used, acceptance (and replay) and cancel (`POST /api/v1/invitations/handoff/clear`) |
| Token transport | preview/accept body `{ token }` | Cookie only: preview and accept take an empty strict body (`{ token }` in a body is `422 unknown_field`); no token in a URL query or path, response, log, audit, idempotency record or evidence. `/invitation/ouvrir` reads the fragment once (React Strict Mode guarded), `history.replaceState` removes it before the request, then `location.replace('/invitation')` |
| Return after sign-in | `suite=invitation` | Fixed allowlist (`src/shared/links.ts`): only `invitation` → `/invitation`; sign-in, sign-up and the verified-address page carry it; no URL from the request is ever followed |
| Token → database | GUC `teka.invitation_token_hash` | Same, plus `teka.invitation_xact` = the top-level transaction id (bound like the request context); internal helper `teka_ctx_invitation_hash()` returns it only with a valid `teka_ctx_user()`; the runtime never reads `token_hash` (column privilege) |
| Replay (refinement 2) | same adult → same membership | `200 { membershipId, replay: true }` only — no household, no grants; nothing created, restored or re-granted, also after grant revocation or member removal (database: `household_membership_invitation_uq`, ended memberships never reactivated, accepted invitations final) |
| Wrong account | `403 invitation_wrong_account` | `teka_invitation_lookup()` returns, for a valid context and an existing token, either the invitation id (addressee) or only "not yours" (no id); every other read (row, preview, proposals) requires token AND address |
| Preview path | definer function | `teka_invitation_preview()` returns `(preferred_name, permission, child_archived)` of an acceptable invitation for its verified addressee only; the accept service reads the proposals through a narrow invitee SELECT policy (pending, acceptable) |
| Resend (refinement 3) | "expired" derived | A creation takes a per-household advisory lock, retires the address's expired pending rows (`status = 'expired'`, `retired_at`, history kept), then checks the pending rule; concurrent resends → one 201, one 409 (tested) |
| Expiry | created + 7 days | Set by the database (guard trigger: `created_at = now()`, `expires_at = now() + 7 days`), immutable; acceptance after expiry refused by the trigger too |
| Accept exactness | insert exactly the invited grants | Policy per grant row (`teka_rls_invitation_grant_matches`: same child, same permission, granted by the inviter, active child) + AFTER trigger `teka_invitation_accept_exact` (the accepted membership comes from this invitation and holds exactly the proposed grants) |
| Membership | `invitation_id` FK MATCH SIMPLE | FK `(invitation_id, household_id)` in 0006 (circular with 0005); CHECK no invitation on an owner membership; caregiver insert policy requires an acceptable invitation; pre-3B.2 fixture caregivers keep NULL (R47); `version` +1 on every update (trigger); ended memberships historical |
| Grant API | `PUT …/grants`, `DELETE …/members/{mid}`, leave | As planned; DELETE carries a JSON body `{ expectedVersion }` (same-origin JSON guard); removal and leave answer 204; revocation of a single grant = PUT without that child |
| Accept idempotency | Idempotency-Key | Not required: the invitation row is the idempotency record (row lock + status); nothing token-related is stored elsewhere |
| E-mail | after commit | `AfterCommit` in `withActor`: sent after the transaction committed; `emailDelivery: "sent" \| "failed" \| "not_resent"` (replay), failure audited (`invitation.email_delivery`), never claimed sent (R46) |
| Rate limits | per household per day | 20 creations per household per 24 h (row count, under the lock); 30 preview/accept attempts per adult per 10 min (`auth_rate_limit`, key `teka:invitation-access:<user>`, counted before the transaction opens); handoff (format only, no database) not limited (R48) |
| Write integrity | rules of §2.8 | Every new write through `writeExactly` (exact row count, savepoint, diagnosed refusal thrown); reads that decide an outcome after a lock wait are confirmed on the live context on a later statement (a no-op grant replacement answered a false 200 before this; found and fixed in the batch) |
| Display (refinement 4, R44) | DisplayAlign best effort | Removed. Every family link carries `?foyer=<displayed household>`; pages (and, through a proxy-set header, the not-found boundary) re-validate it against current memberships; a non-member hint is a 404, never another household; a child page still displays the child's own household; the display cookie is written only by the acknowledged switcher (control disabled while pending; answers ignored once superseded or after the page changed — one switcher instance per location, a soft-navigation drift found by the runtime test and fixed) |
| UI | `/app/foyer`, `/invitation` | As planned (Direction A, existing components); members list with masked addresses for caregivers, per-child none / read / read + record (none by default) in the invite form and the grants dialog, invitation list (pending → cancel, expired → resend), confirmation dialogs (remove, leave, cancel), honest note that recording arrives with 3C; invitee states: generic, unverified, wrong account, expired, revoked, invalid, preview, joined, already joined, set aside |

## 4. Batch 3B.3 — parent account settings, staff MFA, comprehensive regression

### 4.0 Step 0 (gate before any MFA code): pinned-source inspection

prepare-00 could not inspect the plugin source: host `node_modules/` is empty and the 3A dependency volume must stay untouched. In the 3B `tools` container (`npm ci` into `teka-edu-phase3b-node-modules`), Claude inspects `better-auth@1.7.13` `twoFactor` (TOTP + backup codes) and records, with file/line references, in `docs/phase3b/BETTER_AUTH_2FA_REVIEW.md`: exported plugin options; schema (`getAuthTables()` with the plugin) and secret/backup-code storage (encryption vs hashing, key derivation from `BETTER_AUTH_SECRET`); whether sign-in creates then deletes a session or intercepts before creation (interaction with Teka's `session.create.before` refusal); challenge cookie, attempt limits and expiry; native endpoints added (`enable`, `disable`, `get-totp-uri`, `verify-totp`, `verify-backup-code`, `generate-backup-codes`, `send-otp`/`verify-otp`, trusted-device option…) and which must be blocked; whether `disabledPaths` also blocks server-side `auth.api.*` calls; the server-side password verification primitive usable for step-up. Decisions D3–D6 (§6) are settled from these facts, and Codex reviews the note before integration code.

**Step 0 done, pending Codex review:** [`BETTER_AUTH_2FA_REVIEW.md`](BETTER_AUTH_2FA_REVIEW.md). Where it differs from §§4.1–4.3 below, the note wins once Codex accepts it:
- session assurance as `auth_session.teka_*` columns set atomically by the session hook, not a separate `auth_session_assurance` table;
- a Teka challenge cookie `teka3b.mfa` with one path, `/api/v1/mfa` (not two paths);
- no session from enrolment;
- recovery codes never re-enrol a **staff** factor without an operator authorisation (accepted AUTHENTICATION_SECURITY §5);
- `/change-password` leaves `disabledPaths` and enters the wrapper allowlist;
- migrations `0007` (generated) + `0008` (hand-written).

**Correction 01 (batch3-source-review-fix-01), still pending Codex's source-gate review:**
- **One auth request = one PostgreSQL transaction.** Better Auth is built on that transaction (`createAuth(tx)`), so its own transactions become savepoints, and every hook uses the same connection. The separate hook pool is withdrawn.
- **One per-adult lock first.** Every credential/security-state path (native sign-in, change-password, reset, verify-email, all MFA and account security routes, operator commands) first takes the adult's `auth_user` row lock. The canonical lock order, including implicit FK locks, is in note §5.4.5.
- **Monotonic security epoch.** `auth_security_state` (`credential_version`, `security_epoch`) is bumped by DB triggers on every password, status, verification, grant and factor change, and by revoke-others/all and operator authorisations. Every pending proof is bound to it, so a flip-back (reactivation, regrant) never revives an old proof. Those changes also delete the adult's sessions.
- **Artifact privacy is the first must-pass gate** of the MFA E2E work (note §10.1): redaction inside the named step, worker output redacted before capture, runner output captured and redacted before printing, `PLAYWRIGHT_NO_COPY_PROMPT=1`, media off. It is proven with a non-secret sentinel before any live MFA material exists.
- **Evidence.** Real-PostgreSQL and pinned-Playwright scratch proofs (note §11.1–11.2), outside the repository.

### 4.1 Parent account settings (`/app/compte`, Teka endpoints under `/api/v1/account/*`)

| Feature | Plan |
|---|---|
| Profile | `GET/PATCH /api/v1/account` — optional display name (new nullable `auth_user.display_name`, ≤ 40, version-checked); e-mail shown read-only; e-mail change stays disabled with a clear deferred notice |
| Recent authentication | `POST /api/v1/account/step-up` `{ password, totpCode? }` → `204`; proof row in `auth_step_up` (`session_id` FK cascade, `method` `password` / `password+totp`, `verified_at`); valid iff `0 ≤ now − verified_at ≤ 10 min`; required assurance inferred from the actor (staff or enrolled → TOTP required); verification only through the library's own primitives (no custom crypto); rate-limited; generic errors |
| Password change | Wrapper-exposed native `/change-password` (strict body `{ currentPassword, newPassword }`, NFKC, Teka policy, `revokeOtherSessions` forced true server-side) → other sessions closed, alert e-mail, audit. The current password is itself the re-authentication (plus TOTP for staff via step-up) |
| Sessions / devices | `GET /api/v1/account/sessions` (own rows only: coarse label, last activity date, `current`; never the token), `DELETE /api/v1/account/sessions/{id}` (own only, else 404), `POST /api/v1/account/sessions/revoke-others`, `POST /api/v1/account/sessions/revoke-all` (incl. current → signed out) |
| Notifications | E-mail on password change, sessions revoked everywhere, MFA enabled, recovery codes regenerated (no secrets in mail) |
| Audit | `account.profile_updated`, `account.password_changed`, `account.step_up`, `account.session_revoked`, `account.sessions_revoked_all`, `auth.mfa.*` |
| Deferred (contract kept, clearly labelled, not presented as working) | export, account deletion and its withdrawal route, e-mail change, ownership transfer, child/household privacy deletion |

### 4.2 Staff MFA (TOTP first; passkeys later)

- **Session lifetimes:** parents 14 days sliding (unchanged); staff sessions **8 h absolute / 30 min idle**, enforced by Teka in `teka_ctx_user()` / `resolveActor` from a Teka assurance row (`auth_session_assurance`: `session_id` PK FK cascade, `method` `password+totp` / `recovery_code` / `enrollment_only`, `verified_at`, `last_activity_at`); expiry deletes the session row.
- **Enrollment ≠ assurance:** enrollment = verified `two_factor` row of the adult; assurance = how *this* session was established. The account page shows both.
- **Pending-staff bootstrap (narrow, purpose-scoped):** a staff grant holder still cannot open a normal session. A dedicated route `POST /api/v1/staff/enrollment/challenge` (e-mail + password, same rate limits and generic errors as sign-in) issues a **purpose-bound enrollment credential** valid 15 minutes, single-use for completing enrollment, path-scoped to `/api/v1/staff/enrollment` and `/personnel/securite` (decision D3: either a Teka `staff_enrollment_grant` row with a hashed opaque token, or a library session flagged `enrollment_only` that `resolveActor` and `teka_ctx_user()` refuse everywhere else). It carries **no** household, child, account-settings or admin scope (`teka_ctx_user()` returns NULL for it, every family/admin route refuses it). With it: start TOTP (QR + manual key shown once, secret stored by the library's mechanism), **verify the first code before activation**, then recovery codes shown once with a « J'ai enregistré ces codes » confirmation; the credential is consumed, all sessions of the adult are revoked, audit `auth.mfa.enrolled`. No secret in URLs, logs, audit, analytics, evidence or Git; QR rendered server-side as inline SVG/data without logging.
- **MFA-aware staff login:** password → TOTP challenge (library flow if D4 confirms it is compatible) → session with assurance `password+totp`. A recovery code can open only a **restricted recovery state** (a Teka challenge, not a session): it **never** counts as staff assurance and opens no family, account or admin access; the used code is invalidated. *Reconciled with the accepted AUTHENTICATION_SECURITY §5 in [`BETTER_AUTH_2FA_REVIEW.md`](BETTER_AUTH_2FA_REVIEW.md) §6.1:* a staff member (any grant held) can replace a lost factor only with a short-lived, audited operator authorisation (project-owner identity check). Adults without a staff grant may self-replace with a recovery code. Codes are regenerated only from a TOTP-assured session with a TOTP step-up. No "trust this device" bypass (option off / route blocked).
- **Blocked or wrapped native routes:** `two-factor/disable` → `409 staff_mfa_mandatory` for any staff grant holder (parents: only with step-up, if parent MFA is enabled at all — D5); backup-code regeneration allowed only after a step-up that included TOTP, old codes revoked, audited; OTP-by-e-mail and trusted-device routes not exposed; password reset revokes all sessions and never yields staff assurance; every non-allowlisted native route stays 404 (the enumeration test is extended to the plugin's endpoint table).
- **Privileged functions stay disabled:** `STAFF_FUNCTIONS_AVAILABLE` remains `false`; `/admin` and `/pedagogie` show only an MFA-aware safe access state (« Accès vérifié par second facteur — les fonctions d'administration arriveront dans une phase ultérieure ») and no data. Suspended/deletion-requested/revoked-grant staff are refused at every step.
- **Qualification guards:** qualified Superadmin = unrevoked grant + active + verified + verified TOTP enrollment (explicit true values). Every path that can remove a qualification (2FA disable/reset — refused for staff; operator grant revocation if added; suspension by operator) takes `SELECT … FROM staff_guard WHERE id = 1 FOR UPDATE` and recounts before applying (`409 last_superadmin`). No route can grant or self-promote a role (runtime keeps SELECT-only on `staff_role_grant`; the activation column stays immutable; qualification is derived, decision D6). Concurrent removal test through two different paths.
- **Parent MFA:** recommended **deferred** (D5): the account page states that a second factor for parents will come later, without a dead control; native routes stay blocked for parents.

### 4.3 Migration

`0007_account_and_staff_mfa.sql` (generated for library/Teka tables, then reviewed) + hand-written grants/RLS where needed: plugin tables/columns exactly as `getAuthTables()` of the pinned plugin reports, `auth_step_up`, `auth_session_assurance`, the enrollment credential table if D3 selects it, `auth_user.display_name`; runtime grants minimal; secrets columns never readable by `teka_authz`.

### 4.4 Tests and comprehensive regression

Integration: TOTP enrollment requires a valid first code (wrong/expired/replayed code refused); controlled-clock TOTP windows; recovery codes single-use, regenerated codes invalidate the old ones, recovery session never staff-assured; enrollment credential scope (family, account, admin, native routes all refuse it; expiry; single use; wrong purpose); staff 8 h / 30 min (controlled clock); suspended/revoked staff; direct calls to every plugin native route; step-up window boundaries (future-dated proof refused) and actor-inferred assurance (password-only proof refused for staff on account routes); password change revokes other sessions and leaves the current; session list/revoke ownership (other adult's session id → 404); last-qualified-Superadmin concurrency; log-capture scan for secrets/codes/tokens. E2E: account settings, sessions on two browser contexts (multi-device), staff enrollment and MFA login with a fictional staff adult, invalid code/recovery states, axe-core at four widths. Full regression of 3A suites plus 3B.1/3B.2 suites; clean migration on an empty DB, idempotent re-run, upgrade from a 0002 database with 3A data; `drizzle-kit generate` reports no drift; typecheck, lint, unit, integration, E2E, production build, `npm audit` (full and `--omit=dev`), pedagogy baseline check (`--require-sources` locally), preservation hash check against `codex-accepted-baseline.json`.

## 5. Threat model summary (RLS, context, roles, bootstrap)

| Threat | Control | Residual |
|---|---|---|
| Client supplies another household/child id | Server derives scope from the resource; strict contracts reject `householdId`/`ownerId`; RLS hides rows; 404 indistinguishable | Timing not measured (R34 class) |
| Stale context on a pooled connection | Transaction-local `set_config`, xact-id binding, restrictive policy; tests 8–10 | — |
| Session-level `SET` or role default injected | `ctx_xact` must equal the current transaction id; `teka_app` cannot `ALTER ROLE` | A process that can run arbitrary SQL as `teka_app` can set a fresh context for any live session id it can read (it can read `auth_session`) — **RLS is not a defence against runtime credential or server compromise** |
| Expired/revoked session or suspended adult still holding a context | `teka_ctx_user()` re-validates session expiry, user status, verification and staff rule on every statement | Clock skew between app and DB: DB `now()` is authoritative |
| Policy recursion / vacuous trigger checks | Definer helpers owned by `teka_authz` with `USING (true)` SELECT policies; owner-invariant trigger re-owned | Correctness of helpers rests on review + catalog tests |
| SECURITY DEFINER abuse | NOLOGIN owner, read-only privileges, no user-id arguments, pinned `search_path` (`pg_catalog, pg_temp`), schema-qualified objects, EXECUTE only for `teka_app`, inventory test | — |
| Household/invitee bootstrap opening broad write paths | Bootstrap only for an empty household created by the context user; invitee path bound to token hash + verified e-mail + pending row + exact invited grants | — |
| Migrator/owner bypass | FORCE RLS on every household-zone table; migrator has no household policy | Superuser `teka_admin` (local bootstrap, test fixtures in disposable DBs) bypasses RLS by definition |
| TRUNCATE / DDL by runtime | No TRUNCATE/DDL privileges; asserted | — |
| Staff password-only use | Session refusal for grant holders without assurance; enrollment credential has no scope; recovery never assures | TOTP is not phishing-resistant (passkeys later) |

## 6. Open implementation decisions (for Codex review; Claude's recommendation first)

| Id | Decision | Recommendation |
|---|---|---|
| D1 | Request-context binding beyond session/user ids | Add the `ctx_xact` transaction-id binding (§2.2); do not bind to the session token (the runtime can read it anyway) |
| D2 | Display-household state | Validated HttpOnly display cookie, child pages override from the resource; alternative: household id in the URL path |
| D3 | Pending-staff enrollment credential | **Proposed after step 0 (pending Codex review, [`BETTER_AUTH_2FA_REVIEW.md`](BETTER_AUTH_2FA_REVIEW.md) §3):** a Teka `auth_mfa_challenge` with these properties: hashed 32-byte opaque token; purpose `enrollment`/`recovery`/`replacement`/`sign_in`; 10–15 min; ≤ 5 attempts; single use; bound to the adult's monotonic `security_epoch` (correction 01; any status, verification, grant, factor, password or revoke-all change invalidates it permanently, even after a flip-back) and re-checked for status, verification and grant at every step under the per-adult lock. Cookie `teka3b.mfa`, `Path=/api/v1/mfa`, HttpOnly, SameSite=Strict. It is **not** a library session, and enrolment never creates a session |
| D4 | Staff login integration | **Proposed (§4 of the note):** the plugin's own challenge is **not** used: it creates then deletes a password-only session and keeps a uid-only challenge. The library still verifies the password. Teka's session hook refuses MFA-required accounts (unchanged refusal, never relaxed). Before refusing, it binds the proof to the exact stored hash the library verified (`emailAndPassword.password.verify` delegate + per-request store). *Correction 01:* the compare happens under the per-adult `auth_user` lock, in the same request transaction that inserts the challenge or session and commits. Change-password and reset take that lock before the library's own work. This fixes Codex's confirmed B3-LOGIN-RESET-RACE for all adults (note §5.4), still open until implemented and independently probed. `/api/v1/mfa/totp` verifies with `@better-auth/utils/otp` `hotp` plus an atomic counter claim. In the same transaction, a server-only Teka endpoint issues the library session from a single-use DB permit classified by the hook |
| D5 | Parent optional MFA in 3B | Defer; honest notice, no dead control, native routes blocked for parents. Former staff who still have a verified factor sign in with password + TOTP and get family access only (no dead end) |
| D6 | `staff_role_grant.activation` | Keep immutable; qualification derived = unrevoked `superadmin` grant ∧ active ∧ verified e-mail ∧ verified factor row (UNIQUE user, `CHECK (verified)`). The runtime never removes qualification; operator paths lock `staff_guard` (then the per-adult lock) and recount, with a DB backstop trigger (note §6). Staff factor reset needs the project-owner-verified guarded operator authorisation, as already settled by the accepted architecture; it is not a new owner gate |
| D7 | Read-only caregiver write attempt | `403 forbidden` (child readable) vs `404` for non-readable children, per the RBAC matrix |
| D8 | Test fixtures under FORCE RLS | Real services first; labelled superuser fixture connection in disposable DBs for unreachable states; all assertions as `teka_app` |
| D9 | Migration rollback safety | Forward-only reviewed migrations, each applied atomically; tests for clean apply, idempotent re-run, failed-migration atomicity (scratch DB) and 0002→latest upgrade; no down migrations (documented; local rebuild from the 3B volume) |
| D10 | Invitation token handoff | URL fragment + `history.replaceState` + short-lived path-scoped HttpOnly cookie (§3.2) |

## 7. Batch exits (each reviewed by Codex before the next)

| Batch | Exit evidence |
|---|---|
| 3B.1 | 3B stack up on 3001/5434/8026/1026 with the 3A stack untouched (volume/port inventory before/after); migrations 0003–0004 clean + idempotent + upgrade test; all 12 mandatory negatives green as `teka_app`; children CRUD/enrollment/archive API + UI at 4 widths with axe; 3A suites green; CI trigger widened |
| 3B.2 | Invitation/grant/member flows and every §3.3 scenario green; secret-handoff scan clean; UI states at 4 widths |
| 3B.3 | Step-0 source review accepted by Codex; account settings, staff MFA, guards and the full regression matrix green; final report `TEKA_EDU_PHASE3B_CHILDREN_HOUSEHOLDS_AND_SECURITY_REPORT.md` with actual counts; remote CI only claimed from an actual completed run on the exact commit |

## 8. Risks specific to this plan

See `docs/RISKS.md` R35–R40: CI trigger excludes the 3B branch until widened; RLS not a defence against runtime compromise; definer-function correctness; FORCE RLS removes migrator-based fixtures (test migration with provenance); plugin behaviour unknown until the step-0 source review; shared working tree between the two local stacks.
