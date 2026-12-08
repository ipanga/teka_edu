# Phase 07-B.1 · Enrollment work stream (TD-1, TD-3, TD-6, TD-13)

Branch `claude/v2-p07b1-enrollment` (from `07dcf15`). Local only: nothing was deployed, pushed, published or activated.
**Migration 0028 is PREPARED ONLY**: rehearsed on disposable local clones; never applied to any production database.
Its application needs a separate, explicit owner authorization (`DEVELOPMENT_WORKFLOW.md` §0.5).
Evidence: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07b1/enrollment/`.

## 1. Analysis (what the code actually did at 07dcf15)

| Debt | Finding |
|---|---|
| TD-1 | V1 `child_enrollment.level` is `PS`/`GS` only (check of 0003, immutable by trigger). `AddChildForm` stores `PS` as a V1 placeholder for a V2 MS child. A V2 class change (`src/server/v2/application/enrollment.ts`) writes only the sidecar, so the V1 level also drifts for PS↔GS changes. V1 screens and the household screens read the V1 level: **confirmed defect** on the preview, `/app/foyer` « Inviter un adulte » and the members' grant list showed « Bisi · Petite Section » (`InviteForm`/`Members` `levelLabel` built from `LEVEL_LABEL[v1 level]`). With V2 switched off for the family (fallback / rollback), every V1 page (Mes enfants, profil, Aujourd'hui, Calendrier, Progression, Gérer) showed Bisi as PS **and V1 would have served PS lessons** to an MS child. |
| TD-3 | `plansFor` offered any in-progress run on a no-longer-visible edition as « Reprendre ». The resume policy lives in `edition_event` (staff-only RLS); nothing the family may read lets the app derive it (the successor edition is visible, but `closed` vs `resume_allowed` is only in the event row). On the preview DB, Bisi has exactly such a run: MS 2027-01-20 v1 (superseded, `closed`), cursor 0. |
| TD-6 | `lesson_attempt` RLS is **not** enrollment-filtered (`teka_rls_can_read_child`): attempts of a closed enrollment stay readable (as the 2nd 07-B review found). What is hidden on *fixture* databases is the **edition** of an earlier class: `lesson_edition_family_read` requires an OPEN enrollment on that route; canonical databases already keep it readable (0026 `lesson_edition_release_history`). The progress page counted the current enrollment only and had no history; the calendar/library show « terminé » for a lesson completed in an earlier enrollment while progress showed « pas encore commencé ». |
| TD-13 | `/app/pilote/calendrier` and `/app/pilote/progression` let a `pilotChildView` refusal escape (500). |

## 2. Options and decisions

### TD-1 (no migration)
Options: (a) migration allowing `MS` in the V1 check: touches V1 types, session FKs and V1 content lookups, needs data
repair of immutable rows, and V1 has no MS content anyway; (b) V1 screens read the V2 sidecar; (c) neutral state only.
**Decision: (b)+(c), no DB migration, V1 schema unchanged.** `src/server/services/child-class.ts` (not a V2 module;
ignores V2 flags/toggles; catalog-checked, so a DB without 0024 simply has no V2 class):
- the **open V2 class is the child's class** whenever it exists, on every screen, V2 on or off;
- the V1 level is shown only for children without an open V2 class (V1 households unchanged);
- an archived child of a household that uses V2 shows « Classe non affichée (profil archivé) » (its sidecar is hidden
  by the 0024 RLS, so its V1 level may be a placeholder);
- V1 previous-enrollment lines of such households read « Inscription de l'ancienne version · année » (no level);
- **V1 service guard**: `loadFacts` (services/learning.ts) treats a V1 enrollment whose level differs from the open V2
  class as absent: V1 never serves PS lessons to an MS child (today → `no_open_enrollment`, session start / observation →
  `enrollment_closed`, statistics without level); the V1 pages show « La classe de Bisi (Moyenne Section) est gérée par
  la nouvelle version de Teka… »; « Gérer le profil » shows the class without the V1 level change form.
Applied to: Mes enfants (V1 cards, same-level note), archives, foyer (InviteForm + Members), profil, Gérer, Aujourd'hui,
Calendrier, Progression V1, the child switch. Intentionally left: the lesson page (`/lecon/[level]/…`: the level of the
published V1 lesson itself), session pages/history (level recorded on a real V1 session), editorial screens (content
levels), and the V1 API `ChildSummary.activeEnrollment.level` (legacy wire field; UI no longer renders it as a class).

### TD-3 (migration 0028, prepared)
**Decision:** `teka_v2_pilot.edition_resumable(uuid) → boolean`, SECURITY DEFINER (owner `teka_migrator`), EXECUTE for
`teka_app` only, same rule as the 0025 attempt guard (visible, or terminal `withdrawn`/`superseded` with
`resume_allowed`), NULL while `family_open(false)` is closed, false for an unknown id. No family read of `edition_event`
is added (self-check in the migration asserts its policies are unchanged). `plansFor` asks the catalog first: without
0028 (or EXECUTE) it falls back to the 07-B behaviour. A closed run is no longer offered; the slot keeps the visible
(corrected) edition, whose start ends the old run as-is (`endOtherRuns`, existing code). A stale client is still handled by
the guard (`edition_closed`, ended as-is).
Residual exposure (for the fresh-context review): an adult who knows an edition UUID learns one boolean about it.
The function cannot check the caller's attempts (`lesson_attempt` is FORCE RLS without an owner policy, and
`teka_migrator` may not execute `teka_ctx_user()`); edition ids are random and only learnt for editions the family may read.

### TD-6 (0028 policy for fixture DBs + app)
- 0028 policy `lesson_edition_family_history`: the fixture twin of the canonical 0026 history policy (`family_open(false)` and
  NOT `teka_v2_release.canonical_db()`, i.e. a fictional_fixture DB with the family gate open; an attempt of a readable
  child exists). It deliberately never references `public.teka_database_purpose_class()` directly: the first full
  integration run showed such a dependency makes that helper undroppable and broke the purpose-closure test. Canonical/production behaviour is unchanged.
- `pilotEnrollmentHistory` + `pilotProgressView.history`: closed V2 enrollments (class, year, closing date) with their runs
  (title when the edition is readable and re-validates, else date only). Page: « Classes précédentes », read-only, apart
  from the current class. Current-class lessons completed in an earlier enrollment are marked « déjà terminé dans une
  classe précédente » (consistent with the calendar/library « terminé ») and not counted in the current figures.
- Nothing is deleted or rewritten by a class change (verified: Bisi 26 attempts before and after MS→GS).

### TD-13
`refusalAsNull` in `src/server/pages/v2-family.ts`: `LearningRefusal`/`PilotRefusal` (except 401) → the page's existing
not-available state. Tested with another household's child (null, no 500).

## 3. Migration 0028 status and rehearsal
Files: `src/server/db/migrations/0028_v2_resume_and_history.sql` (sha256 in `rollback-0028.sql`), journal entry
`when 1797200000000`, `meta/0028_snapshot.json` (0027 schema, new id, chained; policies/functions are not in snapshots),
pins updated in unit/integration tests. Down script: `docs/v2-phase07b1/enrollment/rollback-0028.sql` (forward-only
policy; for an explicitly authorized emergency only). The production runbooks still pin `0027` as final tag: a release
adopting 0028 must update them deliberately.

Rehearsal on `teka_test_p07b1_enrollment` (pg_dump of `teka_test_p07a_owner`, read-only dump):
1. New app code on the DB **without** 0028: Bisi day 2027-01-20 still offered « Reprendre » on v1 (fallback, screenshot `resume-pre0028-01`).
2. `migrate` as teka_migrator: 1 applied, 29 recorded (`rehearsal-0028/migrate-up.log`, `after-up.txt`).
3. App after 0028: v2 offered « Jouer/Commencer », run null; starting it → v1 attempt `ended` cursor 0, v2 `in_progress` (`resume-01/02`, `bisi-0120-attempts-after-start.txt`).
4. Rollback on a disposable second clone: superuser refused; teka_migrator rc 0; second run refused; data counts unchanged (670 attempts, 34 sidecar rows); **schema identical to pre-0028** (`diff` empty); re-apply forward OK; clone dropped (`rollback-rehearsal.log`).
5. After the policy correction (commit 2779c5c, new digest 3d778a76…): steps 2–4 repeated on a FRESH clone in
   `rehearsal-0028-final/` (migrate-up exit 0, journal hash matches, v2 offered with run null and no « Reprendre », start
   → v1 `ended`/v2 `in_progress`, rollback rehearsal exit 0, schema IDENTICAL, re-apply OK).

## 4. Tests (see the final report for exit codes)
- Unit: `tests/unit/v2-enrollment-class.test.ts` (class rule, down-script digest) + pin updates.
- Integration (`tests/integration/v2-pilot-family.test.ts`): closed supersession (fallback without EXECUTE, successor offered and started, old run ended as-is, stale client), MS child canonical class + V1 guard, class change history with titles, TD-13, `edition_resumable` grants/definer/values/NULL gate and `edition_event` still unreadable; storage ACL catalog; database migration count.
- Browser (Brave, own instance :4621, day 2027-01-20): `browser/resume*`, `after-*` (V2 on: Bisi MS on every page, foyer « Bisi · Moyenne Section »), `v1off-*` (V2 off: MS everywhere + neutral message, V2 pages 404), `classchange-*` (MS→GS: history « Classes précédentes · Moyenne Section … 22 jeux terminés », calendar/library on GS).

## 5. Not done / open
- No fresh-context reviewer session was run on 0028 or this diff by this stream (CLAUDE.md requires one for a migration):
  the coordinator should schedule it. Self-review only.
- A V2 class change made with V2 off is impossible (V1 form hidden for such children); a V1-only class change of a child
  WITHOUT a V2 class is unchanged.
- Closing dates in the history are real timestamps (in the fixture preview they can precede the fixture day).
- Per-request cost: `loadFacts` adds one catalog query + one sidecar query (relevant to TD-14 measurements).
