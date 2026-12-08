# Phase 07-C: security stream

Branch `claude/v2-p07c-security` from `fed6462`. Worktree: `/Users/Apple/.codex/worktrees/teka-v2-p07c-security/teka_edu`.
Evidence (append-only): `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07c/security/`.
All work is local. Nothing was deployed, pushed, published or activated. V2 stays disabled. Migration 0029 was applied
only to disposable `teka_test_*` databases that the tests create and drop.

Every review in this document is a self-review unless it says otherwise. One fresh-context reviewer session (same model,
same owner, read-only, ran nothing) read the diff; it is **not** an independent review. See "Fresh-context review" below.

## A. TD-19: a replayed TOTP code was "accepted" at step-up

**Verdict: test-environment defect (test clock). The server behaves correctly; there is no app defect.**

The failing assertion was in `tests/integration/account.test.ts` (step-up staff test, at commit 2fa3163). It "replayed"
the sign-in code by calling `codeAt(secret, 1)` again on the live clock. When the test crossed a 30-second TOTP
boundary between sign-in and step-up, the recomputed value was `hotp(slot + 2)`. That is a different code, inside
the ±1 window and never used, so the server was right to accept it. The code actually used at sign-in (`hotp(slot + 1)`)
is always refused, because `claimSlot` only moves `last_totp_counter` forward.

Evidence:
- The original failure: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07b1/final/integration-2fa3163/integration.log`.
  The test took about 400 ms, so a boundary crossing was possible.
- The deterministic reproduction `tests/integration/security-totp-clock.test.ts` ("TD-19 reproduction") freezes the clock
  250 ms before a boundary, signs in at slot s+1, then moves past the boundary.
  - The exact replayed string gets 401.
  - The recomputed `codeAt(secret, 1)` equals `hotp(s+2)` and gets 200, with the counter moving to s+2.
  - Evidence: `.../phase07c/security/td19-repro-before/` (8/8 passed).
- The fixed tests (`account.test.ts`, `mfa-flows.test.ts`) freeze the clock with `advanceSlots(0)`, replay the *exact*
  string used before, and use `wrongTotpFor(secret)` instead of `"000000"`.
  - Evidence: `.../phase07c/security/td19-fixed-tests/` (31/31 passed).
  - No assertion was weakened and no retry was added.
- Pure slot arithmetic: `tests/unit/totp-slot-boundaries.test.ts`.

New deterministic-clock coverage (`security-totp-clock.test.ts`):
- same-slot replay;
- sign-in → step-up replay and step-up → sign-in replay;
- concurrency:
  - 5 parallel step-ups with one code → exactly one 200;
  - two sessions → exactly one 200;
  - a SQL-level claim race between two `teka_app` clients;
- window boundaries at the last and first millisecond;
- staff session expiry: 29/31 minutes idle and 8 hours absolute.

The following are covered in `tests/integration/security-admin.test.ts`:
- role revocation and its effect on existing sessions;
- unauthorized access to admin and audit functions.

## B–E. Migration 0029 (`src/server/db/migrations/0029_v2_security_admin.sql`)

New functions are `SECURITY DEFINER`, owned by `teka_migrator`, with a pinned `search_path`. `REVOKE ... FROM PUBLIC`
applies to all of them. `teka_app` gets EXECUTE on the three entry points only. **No table grant is added.**
`teka_app` stays INSERT-only on `audit_event`; `teka_app`, `teka_editor` and `teka_authz` have no SELECT on it. A
self-check `DO` block in the migration asserts all of this.

| Object | Purpose |
|---|---|
| `public.teka_admin_actor()` (no EXECUTE for anyone) | Resolves the actor from the validated request context (`teka_ctx_user()`): unauthenticated / forbidden (not a live superadmin) / mfa_required (session not `password_totp`) / ok. |
| `public.teka_admin_staff_grants(include_revoked)` | Lists staff grants. Superadmin + MFA session. Each read is audited as `admin.staff_roles.read`, including denials. |
| `public.teka_admin_revoke_staff_grant(grant, reason, request_id)` | Revokes a staff grant. Details below. |
| `public.teka_admin_audit_page(before, limit, action_prefix, outcome, since, until, request_id)` | Restricted audit read: a keyset page of at most 100, newest first. Superadmin + MFA session. Each read is audited as `admin.audit.read`, including denials. |
| `teka_v2_pilot.edition_event_step_up()` + trigger `edition_event_step_up` (BEFORE INSERT) | Enforces step-up on pilot publish / correction / withdrawal at the SQL level. Details below. |
| `teka_v2_pilot.edition_resumable(uuid)` (redefined) | Returns **NULL when `teka_ctx_user()` IS NULL** (0028 review NOTE-1). The rest of the body is unchanged. |
| `GRANT EXECUTE ON public.teka_ctx_user() TO teka_migrator` | Needed because the definer functions above run as `teka_migrator`. The grant is issued via `SET ROLE teka_authz`, since `teka_migrator` is a non-inheriting member of `teka_authz`. |

`teka_admin_revoke_staff_grant` works as follows:
- It requires a superadmin with an MFA session.
- It takes locks in this order: actor session, proofs, target adult, staff guard, grant.
- It refuses `already_revoked` and `last_superadmin` (the remaining *qualified* superadmins) **before** it consumes the proof.
- It then consumes one fresh (≤600 s, current epoch) `password_totp` step-up proof of **this session**, or returns
  `step_up_required`.
- It sets `revoked_at`, `revoked_by_operator = 'superadmin:<uuid>'` and `revoke_reason`.
- The existing 0008 trigger then bumps the target's security epoch and **deletes all of the target's sessions**, so the
  revocation applies to existing sessions immediately. Roles are also re-read on every request.
- It writes the audit row `admin.staff_role.revoked`, or `admin.staff_role.revoke` / denied for refusals.

The `edition_event_step_up` trigger works as follows:
- It applies when `current_user = 'teka_app'` and the event kind is `published` or `withdrawn`. A correction is a
  `published` event with a superseded edition.
- It requires `teka_ctx_user() = actor_user_id`.
- It consumes the newest fresh `password_totp` proof of the context session, or raises 23514 with constraint
  `teka_v2_pilot_step_up_required`.
- The proof id is exposed to the server in the transaction setting `teka.pilot_step_up_id`.

### D. Pilot editorial (`src/server/v2/pilot/editorial.ts`)

This mirrors V1:
- Before inserting the event, the server locks the session and then the proofs (`lockStepUpProofs`, the same lock order as
  `account/step-up.ts`).
- The SQL trigger consumes the proof.
- The server writes `audit_event` rows `pilot.edition.published`, `pilot.edition.correction_published` and
  `pilot.edition.withdrawn` (target `v2_pilot_edition`, metadata including `stepUpId`).
- The refusal maps to 403 `step_up_required`.
- The UI (`src/components/v2/pilot-editorial/ReviewPanel.tsx`) asks for the password and TOTP code (`StepUpFields`)
  before each publication or withdrawal.

### B. Operator CLI mirror

`npm run operator:revoke-staff -- --email <adult@x.test> --role <role> --reason "<text>" --operator <label> [--execute --confirm <adult@x.test>]`
(`scripts/operator/revoke-staff.ts`, `scripts/operator/revoke-staff-lib.ts`) mirrors the provisioning CLI:
- it runs as the migrator only, on `.test` addresses only;
- without `--execute --confirm <email>` it is a dry run that reports the sessions it would end;
- it refuses the last superadmin;
- it writes the audit row `staff.role.revoked` with an operator actor.

## API contract for the Superadmin UI

The base is `/api/v1/admin/security`.

**Gate (local only for now):**
- `canUseV2Foundations()` must be true, otherwise 404.
- The request is resolved by `withActor`, and the SQL purpose class must be `fictional_fixture`.
- The header `X-Teka-Editorial-Actor: <userId>` must match the session (409 `version_conflict` otherwise), like the editorial API.

Refusals use the shared problem format (`code`):

| Status | Codes |
|---|---|
| 401 | `unauthenticated` |
| 403 | `forbidden`, `mfa_required`, `step_up_required` |
| 404 | `not_found` |
| 400 / 422 | `validation_failed` |
| 409 | `last_superadmin`, `staff_grant_already_revoked`, `version_conflict` |
| 429 | rate limit |

| Method / path | Request | 200 response |
|---|---|---|
| `GET /staff-grants?includeRevoked=0\|1` | none | `{ staffGrants: StaffGrantView[], includeRevoked }` |
| `POST /staff-grants/{grantId}/revocation` | `{ "reason": string(1..300) }` (strict). Requires a fresh step-up via `POST /api/v1/account/step-up` in the same session. Rate limit 10 per 10 min. | `{ status: "revoked", grantId, userId, role, revokedAt, sessionsEnded, self }` |
| `GET /audit?before=&limit=&action=&outcome=&since=&until=` | `limit` 1..100 (default 50); `before` = id cursor; `action` = lowercase prefix; `outcome` ∈ success/denied/failure; `since`/`until` = ISO instants with offset. Unknown or repeated parameters → 400. | `{ events: AuditEventView[], nextBefore: string\|null, filters }` |

`StaffGrantView` = `{ grantId, userId, email, role, grantedAt, grantedBy, reason, revokedAt, revokedBy, revokeReason,
accountStatus, mfaEnrolled, self }`.

`AuditEventView` = `{ id, occurredAt, actorType, actorUserId, actorLabel, action, targetType, targetId, outcome, reason,
requestId, metadata }`. The types are in `src/server/admin/security.ts`.

If a Superadmin revokes their own grant (with another qualified superadmin present), all of their own sessions end. The UI
must then expect to be signed out (`self: true`).

## Rollback

`docs/v2-phase07c/security/rollback-0029.sql`. This is an emergency down script for superusers only.
- It refuses to run unless the database is exactly at 0029 and the recorded journal hash equals the SHA-256 of the
  reviewed 0029 file. The hash literal is pinned by `tests/unit/security-0029.test.ts`.
- It drops the trigger and the five new functions, restores the 0028 `edition_resumable`, revokes the migrator's EXECUTE
  on `teka_ctx_user()`, and deletes the journal row.

`tests/integration/security-0029-rollback.test.ts` rehearses it on disposable databases:
- the 0028 script is refused while 0029 is recorded;
- a wrong hash is refused, with no change;
- after the rollback, the catalog (functions, ACLs, triggers, policies, relations, journal) equals a database migrated to 0028 only;
- a second run is refused;
- the reviewed runner re-applies 0029 cleanly, giving the full catalog again.

## Tests

The final counts and exit codes are in the final report and in the evidence directory. The main test files are:
- `tests/integration/security-totp-clock.test.ts`
- `tests/integration/security-admin.test.ts`:
  - gate;
  - anonymous / parent / editor / owner / both → refused and audited;
  - `teka_app` 42501 on `SELECT audit_event` and on staff grant UPDATE;
  - functions without context or with a forged context;
  - ACL table;
  - reads and pagination;
  - revocation flow;
  - last superadmin;
  - concurrency (one proof → exactly one revocation);
  - superadmin → pilot editorial 403 (separation);
  - CLI mirror.
- `tests/integration/security-0029-rollback.test.ts`
- `tests/integration/v2-pilot-storage.test.ts`. A new SQL-level step-up case refuses each of the following:
  - no proof;
  - a password-only proof;
  - an expired proof;
  - another session's proof;
  - a used proof.
  The existing guard cases add a proof in the same transaction.
- `tests/integration/v2-pilot-editorial.test.ts`:
  - 403 `step_up_required` with nothing written;
  - one proof per action;
  - audit rows for publish, correction and withdrawal.
- `tests/integration/v2-pilot-family.test.ts`: `edition_resumable` returns NULL without context and booleans in context.
- Updated unit pins: journal length / last tag, and the lock inventory, which now allows the pilot pre-lock of
  session → proofs.

## Results (local, this branch)

| Check | Result | Evidence |
|---|---|---|
| Typecheck, eslint `--max-warnings=0`, unit tests | exit 0 / 0 / 0; unit 83 files, 1720 passed | `.../phase07c/security/static-final/` |
| Full integration (`run-integration.sh`) | exit 0; 54 files passed, 2 skipped; 944 passed, 28 skipped; no leftover database | `.../phase07c/security/integration-full-2/` |
| Earlier full run, before the pin updates | exit 1; 5 failures, all migration / definer pins, fixed afterwards | `.../phase07c/security/integration-full-1/` |

The 28 skipped tests are skipped in the 07-B.1 baseline runs too:
- 21 in `production-purpose.test.ts`;
- 7 in `v2-media-history.test.ts`, which needs the external media store.

So the step-up line added to `v2-media-history.test.ts` was **not executed**.

## Fresh-context review (read-only, not independent)

Verdict: no BLOCKER, no MAJOR. Five MINOR findings and seven NOTEs.

| Finding | Status |
|---|---|
| M1: `GET /staff-grants` validated the query before the config gate (400 instead of the generic 404 while disabled) | Fixed. Gate first; regression assertions added to the gate test. |
| M2: an instant JavaScript accepts but PostgreSQL refuses at the cast (e.g. year 0000) could give a 500 | Fixed. Years 2000–2999 only in `parseAuditFilters`, and 22007/22008 map to 400. Unit cases added. |
| M3: denied GET calls write one audit row each, with no rate limit | **Open.** Owner/UI-stream decision: per-adult limit or sampled denials. Only reachable while the local fixture gate is open. |
| M4: the 0029 header overstated the trigger's lock order (BEFORE triggers fire in name order, so the guard's route lock comes first) | Fixed (comment). The code was already correct: the server pre-locks session → proofs before the insert. |
| M5: a revocation racing the target's own request can deadlock (aborted cleanly) | Pilot side now maps 40P01/40001 to 409 `version_conflict` (it was a 500). `FOR UPDATE` → `FOR NO KEY UPDATE` on `auth_user` was not changed; recorded. |
| N1: one Superadmin with a step-up can revoke every other Superadmin (no two-person rule) | Owner decision (below). |
| N2: a proof is not bound to a purpose; a proof left by a failed publish can authorize another sensitive action within 10 min | Same as V1; owner decision (below). |
| N3–N7 | Existing trust model, error-code order, audit content, style (`SET ROLE` vs `SET LOCAL ROLE`), read-race. No change. |

## Integration pins changed for 0029

0029 is the first V2 migration that changes `public`. The pins that compared `public` with 0023 (`v2-foundation-sql.test.ts`),
listed the journal (`migrations.test.ts`, `database.test.ts`) or listed definer owners (`rls/roles.test.ts`) now:
- remove exactly the 0029 delta in a rolled-back transaction before comparing (the storage test does the same); or
- pin the new entries explicitly: journal idx 29, and the three `teka_migrator`-owned definers with their ACLs and
  `search_path`.

No comparison was loosened beyond that delta. The rollback test proves the delta is exactly these objects.

## Owner decisions

1. **Batch and correction tools now need a step-up per publication.** This affects
   `docs/v2-december/tools/publish-december.mjs` and `scripts/v2/publish-correction.ts`. Both publish with a session
   cookie only and will now get 403 `step_up_required`.
   - Each publication needs its own TOTP code, at least 30 s apart because of replay protection.
   - Alternatively, the owner can decide on a batch-scoped proof. Not implemented; it would weaken the gate.
2. **Audit read policy.** The current policy is superadmin + MFA session, with every read audited, but no step-up per read.
3. **Superadmin API gate.** The API is limited to local fixture data (`fictional_fixture`) until a release decision.
4. **`teka_migrator` EXECUTE on `public.teka_ctx_user()`.** This is required for the definer functions.
5. **Production adoption of 0029.** The production runbooks still pin 0027. 0028 and 0029 are prepared only.
6. **Definer ownership.** The three Superadmin definers are owned by `teka_migrator` (table owner), not by a narrow role
   like `teka_authz` / `teka_editor`. A narrow owner would need its own grants on `staff_role_grant`, `audit_event` and
   the session tables.
7. **No two-person rule for Superadmin revocation** (review N1), and **step-up proofs are not purpose-bound** (N2, as in V1).
8. **Throttling of denied audit reads** (review M3).
