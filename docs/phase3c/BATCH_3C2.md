# Batch 3C.2 — publication contracts, learning sessions and activity events (current batch note)

> **Current status (updated in C5, 2026-10-28):** commit `2f31ff6` was pushed on 2026-10-28 with the 3C branch (`origin/codex/phase3c-learning-engine`, head `de4fb7b`). The exact-head CI of `de4fb7b` (run 40607242298) succeeded. Final report (scoped local verdict PASS WITH BLOCKERS): [`../../TEKA_EDU_PHASE3C_LEARNING_SESSIONS_AND_PROGRESS_REPORT.md`](../../TEKA_EDU_PHASE3C_LEARNING_SESSIONS_AND_PROGRESS_REPORT.md). The "not pushed" wording below is history. No owner acceptance.

> Claude Code CLI. Latest task `phase3c-batch2-fix-04` (2026-10-27). After Root's index review, batch 3C.2 was **committed locally** as `2f31ff61bff9c5f853f92c0a6a30aabd5037048a` « Implement publication contracts and child learning sessions » (tree `e8de76fc`, parent `8108b1f7`; task `phase3c-batch3-01`), **not pushed**. Later forward-only change to its tables: C3-R41 reference guards and server-issued ids in migration 0015 ([BATCH_3C3.md](BATCH_3C3.md)). No phase or batch PASS and no owner acceptance is claimed. Private evidence: `/private/tmp/teka-phase3c-audit/` (receipt `phase3c-batch2-fix-04-result.json`).

## What was built

| Area | Files |
|---|---|
| Schema | `src/server/db/schema/learning.ts` → generated `0011_publication_and_sessions.sql` (10 tables: `monthly_package`, `package_revision`, `lesson_revision`, `lesson_activity`, `lesson_activity_competency`, `owner_decision`, `published_lesson`, `learning_session`, `session_day_binding`, `activity_event`); `children.ts` adds the composite candidate key the tenant FKs use. Hand-written `0012_learning_rls_and_invariants.sql` adds 25 functions, the test clock table, triggers, RLS and grants. Journal: 11 old entries byte-exact, 2 appended. 0000–0010 SQL and snapshots unchanged |
| Services and HTTP | `src/server/services/learning.ts`, `src/server/learning/http.ts`, contracts `src/shared/contracts/{learning,lesson}.ts`, 8 route files under `src/app/api/v1/{children/[childId]/{today,calendar,sessions},lessons/[level]/[date],sessions/[sessionId]{,/events,/resume,/complete}}`; 11 new problem codes and `existingSessionId` / `existingEventId` in `problem.ts`; read-only `findLiveRecord` and exact-scope `storeRecordReplacingExpired` added to `idempotency.ts` (existing helpers unchanged) |
| Fixtures (test only) | `tests/fixtures/learning/{lessons,seed,review-db}.ts`: six fictional `[FICTIF]` lessons (PS 10-13/10-21/10-23, GS 10-20/10-21/10-22). Seeded through the privileged fixture connection of a strictly disposable database only, with a fixture authorisation (never an owner acceptance) |
| Infrastructure | `teka3c` cookie namespace (value and literal tests only; no auth logic); C PostgreSQL error-log privacy flags (`compose.phase3c.yaml`, `scripts/db/log-privacy.ts`, CI step); `fixture-app` compose profile on 127.0.0.1:3003 |
| Tests | `tests/unit/learning.test.ts`; `tests/integration/learning-{contracts,sessions,concurrency,corrections}.test.ts`; inherited suites updated (13 migrations, the new tables named explicitly in the RLS inventories, the FK-aware TRUNCATE assertion, `teka3c` literals) |

## API (accepted contract §5–§6)

Reads (`child:read` on current facts, never write): `GET /children/{id}/today`, `GET /children/{id}/calendar?month=`, `GET /lessons/{level}/{date}` (current published revision only, otherwise 404 `lesson_not_available`), `GET /children/{id}/sessions` (newest first, **at most 50, no cursor yet**, see Remaining), `GET /sessions/{id}` (pinned revision and events).
Writes (`child:record`, same origin, `Idempotency-Key`, strict body, `no-store`, problem+json): `POST /children/{id}/sessions` (start), `POST /sessions/{id}/events` (`activity_done` / `activity_skipped` / `session_paused`, optional `catchUp`), `POST /sessions/{id}/resume`, `POST /sessions/{id}/complete` (`completed` iff every required block is done, otherwise `ended_partial`; never creates an observation).

## Database and security

- **Publication zone.** Global tables are immutable for every role. Hashes, manifest binding, scope and matrix links are re-checked in SQL. `content_origin` / `decision_kind` are paired by CHECK. Fixture rows are refused outside `teka_test_*` / `teka_e2e_*`, and an owner acceptance is refused inside them. The runtime role has SELECT only and no path to accept or publish. A new start needs the CURRENT valid publication; a started session stays pinned to its revision.
- **Household zone.** ENABLE + FORCE RLS on the three private tables, a restrictive context policy, reader read and recorder write. Bindings and events are append-only; the session changes only through a guarded transition. AFTER triggers (`teka_authz`) re-validate the household, the archive state, the open enrollment and the date window. Tenant-aware composite FKs. At most one session per child and actual day. One authoritative DONE per (session, slot) by a partial UNIQUE index.
- **Order of a write.** Idempotency advisory lock → live context → current facts → caregiver membership then grant `FOR SHARE` → child row `FOR SHARE` through `teka_learning_lock_child` → fresh context and facts → stored replay → session row `FOR UPDATE` → fresh context and facts again → dates, versions, semantic slot rule → binding, event, version, success audit, idempotency record. Every refusal is thrown, so nothing of the request is kept, and refusals are not audited.
- **R65 (archive / enrollment race).** Owner archive and enrollment change hold the child row `FOR UPDATE`, so every learning write serialises with them. The helper's owner `teka_authz` has a lock-only `updated_at` column privilege and a purpose-specific policy whose WITH CHECK is false.
- **Clock.** A fixed "today" exists only in a strictly disposable database and is accepted only with `TEKA_ENV` test/ci. Canonical uses PostgreSQL's Africa/Kinshasa date; ingestion is real UTC.
- **Logs.** C PostgreSQL logs keep the error category and SQLSTATE, never the statement, parameters or DETAIL.

## Root review corrections (task `phase3c-batch2-fix-04`)

| Finding (P2) | Correction (`src/server/services/learning.ts`) | Regression (`learning-corrections.test.ts`, real PG barriers) |
|---|---|---|
| C2-AUTH-AFTER-LOCK: a request whose own auth session was revoked while it waited answered 409 `version_conflict` with `currentVersion` (session-row wait) or 404 (advisory wait) | Live context is checked first after the advisory wait, before any read; a denied fact decision re-checks context first; after the session `FOR UPDATE`, context and child:record facts (household, open original enrollment) are re-read before any version check, replay or result. Lock order unchanged; no auth-session lock; no auth/MFA change | Controls without revocation: 409 with `currentVersion`, stored replay 201. Revoked while waiting: stale complete, semantic DONE replay (row wait), new event, stored replay, complete and start (advisory wait) all 401 `unauthenticated` with no private field, no `Idempotent-Replay`, learning zone unchanged |
| C2-START-REPLAY-ENROLLMENT: a stored START was replayed after its original PS enrollment closed | Before answering a stored START, its session must belong to this child and household and its ORIGINAL enrollment must be the open one; otherwise 409 `enrollment_closed` (read-only). The publication is not re-checked | Replay while open 201; after PS → GS 409 with zero mutation; history still 200. After a draft makes the lesson non-current, the same enrollment's stored start still replays 201 |
| C2-CATCHUP-PINNED-REPLAY: the same catch-up DONE changed answer (200 / 422 / 409) as the current publication moved | An existing DONE is compared with the source pinned on that event (revision level and date and source block) before any current resolution; only a NEW catch-up resolves the current publication | Same body with fresh keys on a closed session: 200, original event id and ingestion, zero mutation with revision 1, after a draft (2) and after an accepted replacement (3). Another source block, another valid date or no catch-up: 409 `activity_slot_conflict`. A new catch-up is 422 while unavailable and binds revision 3 once current; the old event keeps revision 1 |
| C2-INVALID-LESSON-DATE: `GET /lessons/PS/2026-02-30` was 500 (SQL date cast) | `isCalendarDay` before any SQL | 02-30, 02-29 (2026), 04-31, 13-01, 10-00, level MS, weekend, unpublished day: 404 `lesson_not_available`; published fixture 200 |

## Checks actually run in fix-04 (C tools container, PostgreSQL 17)

| Check | Result |
|---|---|
| `learning-corrections.test.ts` | run 1: 7 / 8 (genuine test-side error: expected `completed` for a one-DONE session, correctly `ended_partial`); run 2: 8 / 8 |
| `npm run typecheck`, `npm run lint` | pass |
| `npm run test:unit` | 15 files, 342 / 342 |
| `npm run test:integration` (full) | 29 files, 481 / 481; 3 931 registered values, 0 artifact hits |
| Integration privacy gate, outer default then outer `GITHUB_ACTIONS=true` (sequential) | both ok: `default` 22 / 22, `github` 23 / 23, 8 failure locations, 0 / 8 annotations |
| Canonical C `teka_dev`, migrate service (non-root migrator) | 2 new migrations, 13 in total; curriculum import `unchanged` (manifest `6137ecf47a6c`, projection `c610003504de`); 0 packages, revisions, lessons, decisions, owner acceptances, publications, sessions; no test clock; not disposable |
| Canonical app `localhost:3002` | built and healthy; actual HTTP 24 / 24 (401 unauthenticated, `teka3c` cookie, impossible dates 404, today `content_not_available` on the real date, calendar not authored, start 409 `lesson_not_available`, missing key 400, cross-origin 403) |
| Fixture app `127.0.0.1:3003` (rebuilt, same hardening, Root's database untouched) | actual HTTP 13 / 13 (reads only: impossible dates 404, six current fictional lessons 200 with provenance). a read-only digest of the review database's sessions, events, bindings, children, enrollments, grants and publications is unchanged; only `audit_event` +3 from the new adult's own auth events |
| C PostgreSQL log since the task start | 0 statement / DETAIL / CONTEXT / parameter lines; no `22008` |

Earlier C2 runs (resume-03): unit 342 / 342; full PG 473 / 473 after the genuine first 472 / 473 (TRUNCATE now meets a new FK, so the assertion was corrected). Root's independent results (HTTP core 80 / 80, concurrency, archive orderings, raw SQL 20 / 20, definer inventory, log scan) are Root's, not these.

## Privacy preflight (task `phase3c-batch2-privacy-fix-02`, condensed)

C2-PRIVATE-UNICODE-TRUNCATION was corrected. Private values (ids, names, notes) now have their own registry kind, with abbreviated-prefix protection for any characters, one piece per line, and loupe/JSON/GitHub forms. `privateJsonValues` lists the private response fields. Two deliberate Unicode failures were added to the integration sentinel (8 failed / 2 passed). **Known bounds:** a private prefix shorter than 6 characters stays visible, and values shorter than 6 characters are not registered. Fictional test names are 6 characters or more and registered before assertions. Over-redaction of text that starts like a private value is possible (privacy-safe).

## Remaining (all owner-authorised; no owner question needed)

- Root's independent review of this corrected source, then the reviewed normal C2 commit.
- **C3:** observations and corrections.
- **C4:** statistics and the parent UI. `listSessions` must get real complete-history navigation (cursor pagination, with any cursor DTO registered private) or an explicitly bounded recent view with month access. A 50-row answer must not be presented as complete history. Before live browser fixtures, a deliberate private-Unicode Playwright failure gate is required.
- **C5:** full browser QA, the 20-section report, push, and actual successful exact-head CI.
