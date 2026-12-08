# Phase 07-C · Local Superadmin console (owner order 2026-12-08)

Stream: superadmin · branch `claude/v2-p07c-superadmin` (from `fed6462`) · LOCAL ONLY. Nothing deployed, pushed,
migrated in production or activated. Human gates G4, G5a–g, G6, G9, G10, G11 stay open; the console closes none.

## What it is

A real, secure Superadmin interface at `/admin` (pages) and `/api/v1/admin/*` (JSON), Oka design system
(`src/app/styles/admin.css` uses only `oka-tokens.css` variables; no inline `style` attribute anywhere; images and
SVG sized by attributes). Read-only except ONE write: recording a media review / rights-evidence decision.

| # | Module | Page | State |
|---|---|---|---|
| 1 | Dashboard and system status | `/admin` | done (counts, DB class, media store, last backup rehearsal) |
| 2 | Households and accounts | `/admin/foyers` | done (opaque 8-char reference, status, member/child/enrollment COUNTS; keyset pages of 25; no creation date: teka_authz has no grant on `household.created_at`) |
| 3 | Enrollment, class, academic year | `/admin/inscriptions` | done (counts per source V1/V2 × year × class; active children without open enrollment) |
| 4 | Curriculum and calendar | `/admin/programme` | done (classes, calendar versions, school days per month; read only) |
| 5 | Lesson inventory and edition history | `/admin/lecons` | done (per month × class; event history, keyset pages of 50, actor by ROLE only) |
| 6 | Media inventory, provenance, rights, review + management | `/admin/medias`, `/admin/medias/revue` | done (filters, 50/page, preview, decision form with step-up + audit) |
| 7 | Staff roles and revocation | `/admin/roles` | done after the security merge (8b35cd1): grant list (role, holder e-mail, dates, account / MFA state; `?revoques=1` adds revoked) read by 0029 `teka_admin_staff_grants` in the page transaction; « Révoquer » form = reason + password + new TOTP (step-up) → `POST /api/v1/admin/security/staff-grants/{id}/revocation` with the actor header |
| 8 | Editorial publication readiness | `/admin/publication` | done (visible days vs school days per month × class; open gates) |
| 9 | Restricted audit records | `/admin/journal` | done after the security merge: 0029 `teka_admin_audit_page`, keyset pages of 50 (API max 100), newest first, filters action prefix + outcome; adults by 8-char reference, metadata by keys only; each read audited by SQL |
| 10 | Backup and restoration status | `/admin/sauvegardes` | done (rehearsal receipts: exit line, steps, verify JSON, commit; never `private/`, keys, dumps or paths) |

Staff-only accounts (staff role, no household): « Mon compte » now shows an « Espace équipe » menu (Mon compte +
Superadministration / Administration pédagogique when that area's mode is on), never the family menus
(`src/components/shell/AppShell.tsx` `staffOnly`, `src/app/app/compte/page.tsx`).

## Gate: how /admin opens, and why release builds are unchanged

- `STAFF_FUNCTIONS_AVAILABLE` (`src/server/authz/policy.ts`) **stays `false`**; `decideStaffArea` is unchanged.
- New, separate gate `TEKA_SUPERADMIN_CONSOLE` (`src/server/admin/config.ts`):
  - absent / empty / `off` (**default**): `/admin` and `/api/v1/admin/*` answer exactly as Phase 3B (401 / 403
    `mfa_required` / 403 `staff_functions_unavailable` / 403 `forbidden`) — pinned by the integration test « console
    disabled ».
  - `fixture`: only with `TEKA_ENV` `test` or `ci` AND a strictly disposable `DATABASE_URL` (`teka_test_*`/`teka_e2e_*`).
  - `TEKA_ENV=production` with any value but absent/`off`: configuration error, the app refuses to start (validated in
    `src/server/config/env.ts` for both production and local environments).
  - No file under `deploy/` sets it (unit-pinned). It is not a `TEKA_V2_*` variable.
- Every request ALSO requires, in SQL, the database class `fictional_fixture` (a leaked variable on a sealed,
  canonical or production database still yields a closed console: `superadmin_closed` → 404).
- To run it locally: add `TEKA_SUPERADMIN_CONSOLE=fixture` (and optionally `TEKA_SUPERADMIN_BACKUP_EVIDENCE=<absolute
  dir of backup-rehearsal-* receipts>`) to a local test instance's environment. The owner preview (4500) is NOT
  changed by this branch; the coordinator decides whether to add the variable there.

## Authorisation chain (defence in depth)

1. Proxy (`src/proxy.ts`): `decideAdminArea(resolution, mode)` — only an MFA staff identity (password_totp,
   staff_absolute, 8 h / 30 min) with an unrevoked **superadmin** grant passes in fixture mode; editorial roles never
   (403), parents / caregivers 403, anonymous 303 to sign-in.
2. Page guard (`src/server/pages/admin.ts`) repeats it, then in the request transaction `loadActor` and
   `teka_superadmin.session_ok()`; only then does the page loader run.
3. API (`src/server/admin/routes.ts`): `withActor` (session, context, same-origin JSON for the POST, strict bounded body)
   + superadmin pre-check, then ONE SQL function.
4. SQL (migration **0030**, `src/server/db/migrations/0030_v2_superadmin_console.sql`): schema `teka_superadmin`, 9
   SECURITY DEFINER functions (owner `teka_migrator`, `search_path` pinned, EXECUTE for `teka_app` only — not PUBLIC,
   `teka_editor`, `teka_authz`), each first re-deriving the actor (`teka_superadmin.actor`): request context of THIS
   transaction, live session, credential version, active + verified adult, unrevoked `superadmin` grant,
   password_totp staff session with factor, 8 h / 30 min, DB class `fictional_fixture`. Explicit, minimal columns.
   Cross-household reads exist only inside these functions and return aggregates or opaque ids.
   - V1 household tables (`public.household`, `household_membership`, `child_profile`, `child_enrollment`, FORCE RLS):
     read ONLY through 4 SECURITY DEFINER helpers `teka_superadmin.authz_*` owned by **teka_authz** (the existing
     reviewed cross-household reader; its 0004/0006/0012 policies and column grants are used as they are). EXECUTE for
     `teka_migrator` only (the definers' owner; granted by the new owner via one `SET LOCAL ROLE teka_authz`
     statement); each refuses (`superadmin_closed`) unless the transaction setting of a console definer is present.
     **The real boundary is EXECUTE for `teka_migrator` only** (07-C fresh review): any role can set that custom setting,
     so a migrator session that sets it to its own transaction id reads the aggregates. Not a new escalation (the
     migrator already holds SET ROLE teka_authz and owns the tables), but the setting is an accident guard, not a wall. teka_authz
     gets no USAGE/CREATE on the schema (granted for the ownership change only, revoked at once, as 0004/0006/0012).
     **The public catalog is not changed at all** — a pinned invariant of every migration after 0023
     (`tests/integration/v2-foundation-sql.test.ts`, `tests/integration/rls/roles.test.ts`). A first design with
     migrator policies on the public tables failed exactly those tests and was replaced.
   - `teka_v2.child_grade_enrollment` (V2 enrollments): one `SELECT … TO teka_migrator USING
     (teka_superadmin.reading())` policy, true only while a console definer runs in the current transaction.
   - `teka_app` gains no policy; outside a definer the table owner still sees 0 household rows (tested, including a
     forged setting); the authz helpers refuse when called directly by the migrator, and teka_app cannot execute them.
   - Residual: the migrator owns the schema and could forge the transaction setting itself; the gate protects against
     accidental use, not against the migration role (which can alter any of this anyway).

### Data minimisation
No household name, e-mail, child first name, birth date, note or user id is returned by any console function.
Households appear as an 8-character prefix of their id (the full id is used only as the next-page cursor). Edition
events name the actor's ROLE. Media decisions say « par vous » or nothing. First names were judged not necessary for
read-only overviews (owner decision listed below if a per-household drill-down is wanted).

## The one write: media review / rights evidence

`POST /api/v1/admin/media/reviews` `{ mediaId, version, sha256, decision, rights, note }`:
- the asset must be an exact entry (id, version AND digest) of THIS server's media store, else 404;
- vocabulary — decision: `in_review`, `changes_requested`, `rejected`, `content_review_passed`; rights:
  `unknown`, `evidence_requested`, `evidence_received_pending_owner`, `problem_reported`. There is **no** « rights
  cleared » or « approved for release » value (zod enum AND SQL CHECK);
- the UI asks for password + a NEW authenticator code (`POST /api/v1/account/step-up`, 10 min, single use); SQL
  `teka_superadmin.record_media_review` locks adult → session → proofs, consumes the newest valid password_totp proof
  of THIS session, appends one `teka_superadmin.media_review_event` row (append-only: UPDATE/DELETE/TRUNCATE refused by
  triggers) and one `audit_event` row (`superadmin.media_review.record`, metadata `rightsCleared: false`) in the same
  transaction; any refusal rolls everything back;
- not idempotent by key: a lost response is never re-sent automatically (the page asks to reload); a second decision
  needs a new confirmation (the proof is consumed);
- production eligibility is computed and is **always false** here: every fixture entry is
  `isolated_evaluation_only`; the G4 blocker is always present; synthetic placeholders (`SYNTH`, `DSP`,
  `PLACEHOLDER` id segments) are flagged and never eligible; unreviewed assets carry « jamais relu ».
- Refused attempts are not audited (the refusal rolls back the transaction); noted as a residual.

## Modules 7 and 9 (security stream, merged from `8b35cd1`)

- Server side, SQL and API contract: `docs/v2-phase07c/security/README.md` (migration 0029). This branch adds only the
  pages (`src/app/admin/roles/page.tsx`, `src/app/admin/journal/page.tsx`) and the client form
  `src/components/admin/StaffRevokeForm.tsx`. No new SQL.
- Both pages run behind the console gate (proxy + `withAdminPage` + `teka_superadmin.session_ok()`), and the 0029
  functions re-check superadmin + MFA themselves. The security API has its OWN gate (`canUseV2Foundations()` +
  database class `fictional_fixture`), independent of `TEKA_SUPERADMIN_CONSOLE`; when it is not configured the pages say
  so and read nothing.
- A self-revocation (allowed only if another qualified superadmin remains) ends all of this Superadmin's sessions; the
  form then goes to the sign-in page.

## Migration 0030

- After the security merge: journal `idx 30`, `when 1797400000000`, after 0029 (`idx 29`, `when 1797300000000`); count pins
  31 in `tests/unit/{editorial,production-purpose,phase3e-canonical,lesson-rules,mail-outbox}.test.ts` and
  `tests/integration/{migrations,database}.test.ts`; `0030_snapshot.json` chained to 0029's snapshot.
- `tests/integration/security-0029-rollback.test.ts` now builds its database exactly at 0029 (journal prefix), since
  `rollback-0029.sql` refuses unless 0029 is the last migration. Emergency order on a full database: run
  `rollback-0030.sql` first, then `rollback-0029.sql`.
- Snapshot `meta/0030_snapshot.json` = 0028's tables with a new id (the new table is outside the Drizzle schema, like
  0028's objects).
- Self-check inside the migration: 9 migrator definers + 4 teka_authz helpers / 21 functions, owners, search_path,
  privileges, exactly 1 migrator policy (teka_v2), none in public, no schema privilege left to teka_authz.
- `tests/integration/v2-pilot-storage.test.ts` rollback simulation now also drops `teka_superadmin` first (same
  convention as 0026 / 0027).
- Rollback: `docs/v2-phase07c/superadmin/rollback-0030.sql`, rehearsed on a disposable clone (drop → schema gone, 0
  migrator policies, teka_authz functions back to 31, 29 journal rows → re-applied cleanly).
- Production: not applied, not authorised.

## Verification (local)

Instance: standalone `NODE_ENV=production` build of this branch, port 4661, DB `teka_test_p07c_superadmin` (pg_dump
clone of the owner preview, migrated to 0030), fixture day 2026-10-14, `TEKA_SUPERADMIN_CONSOLE=fixture`. Scripts:
`/Users/Apple/.codex/worktrees/teka-v2-p07c-superadmin/run/{db.sh,migrate.sh,build.sh,instance.sh,shots.cjs}`.
Evidence: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07c/superadmin/` (see the stream report for
exact runs and counts).

## Also changed

- `src/components/forms/api.ts`: `zod.config({ jitless: true })` on the client. zod's JIT probe `Function("")` was
  blocked by the strict CSP and reported one `securitypolicyviolation` on every page that parses a response (« Mon
  compte » for every account, measured before the change; the console's review form). Harmless functionally; removes
  the report.

## Owner decisions genuinely needed

1. Whether this local console may be shown on the owner preview (coordinator adds `TEKA_SUPERADMIN_CONSOLE=fixture`
   there) and, later, whether any console function may ever exist outside fixture databases (today: impossible by
   design; would need a new mode, reviewed SQL and a production-shaped rehearsal).
2. Whether a per-household drill-down with children's FIRST NAMES is wanted (not built: counts only).
3. Whether a Superadmin (not the editorial owner) should be the one recording media content-review decisions, or
   whether the form should move to the editorial area later (built in the console as ordered).
4. Migration 0030 is a release-candidate component only if adopted; production application needs its own authorization.
