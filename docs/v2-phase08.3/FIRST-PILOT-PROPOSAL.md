# Phase 08.3: first pilot proposal (release stream, task 8)

**PROPOSAL ONLY.** Nothing is activated, invited, published or deployed. V2 stays disabled. Every step below needs:
- the release gates (`docs/v2-phase08.3/RELEASE-READINESS.md`);
- the owner's explicit authorization for that step.

Human gates (educator G5a, French listening G5b, rights G4, supervised child and device tests, owner acceptance) are
closed only by people.

## 1. Scope

| Item | Proposal |
|---|---|
| Households | **at most 5**: the database refuses a sixth (0026 `pilot_household_guard`, advisory-locked; tested with 8 concurrent invitations, exactly 5 admitted) |
| Grades | PS, MS and GS all represented: at least one child per grade across the households, so every grade's lessons are observed |
| Families | known to the owner, consenting, reachable for feedback. Adults only operate the accounts. Children use the child mode on a supervised device |
| Time zone | Africa/Kinshasa or Africa/Lubumbashi (DB check constraint) |
| Content | only lessons that are in the candidate set **and** whose human gates are closed for them. Today that means none: every lesson still has the global G4/G5 gates open (LESSON-RECONCILIATION.md) |
| Duration | 2–3 school weeks per step, then the owner review of ROLLOUT-PLAN step 8 |

## 2. Gating mechanism (existing, tested)

| Gate | Mechanism | Test evidence (app code unchanged since `83cae6a`; reused, not rerun in 08.3) |
|---|---|---|
| Release switches | `teka_v2_release.runtime_toggle`, operator only. Order off → read-only → on; the same state again changes nothing | `tests/integration/v2-release.test.ts` « activateProduction … refuses off -> on; moves off -> read-only -> on » |
| Invitation | `teka_v2_release.pilot_household` + `household_admitted()`. An uninvited household sees nothing and cannot enroll | same file, « closed gates and invitation eligibility » |
| Cap of 5 | trigger `pilot_household_limit`; revoking frees one place; an invitation never changes household | same file, « five-household cap » |
| Revocation | `revoked_at` closes reads, enrollment and progress (RLS, RESTRICTIVE policies) | « … revocation closes all » |
| Exact content approval | `edition_approval` must match the content exactly; approvals are immutable; a new version needs its own | « publishes only with an approval of exactly this content » |
| Dates | today only for the daily plan, past days in the library, never a future day | « dates, private media, history and revocation » |

Runs of these tests:
- Phase 08.2 drift run at `4ecfd8e`: 964 passed / 28 skipped, exit 0, in `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase082/readiness/drift/integration-4ecfd8e/`.
- The 08.2 final chain at `83cae6a`.
- `git diff 83cae6a HEAD -- src tests/integration src/server/db/migrations package.json` is empty on this branch.

**Gap analysis:** no gap was found for the requested gating. Per-grade coverage (PS + MS + GS) is a **selection rule
for the owner**, not a system gate: the system admits households, not grades. No new test was added, because no gating
behaviour is missing.

## 3. Progressive deployment (each step = one owner authorization)

0. **Prerequisites.**
   - Release gates met.
   - R50 (14-day capture, not before 2026-12-12T15:40Z) and R51 evaluated.
   - Restore drill done.
   - Content: the lessons of the pilot window have their listening, educator and rights gates closed.
1. **Step A: owner household only.**
   - Switches off → read-only (canonical DB), then invite 1 household (the owner's), then on.
   - Observe for 1 week. Stop lines: ROLLOUT-PLAN step 6.
2. **Step B: +2 households** (3 in total; PS, MS and GS all represented).
3. **Step C: up to 5 households.** The database cap prevents more.
4. **After each step**, the owner reviews:
   - monitoring;
   - supervised observations;
   - family feedback;
   - progress integrity counts (read-only SQL, see `deploy/ovh/V2-RELEASE-GATES-PREPARED.md` §5).

**Stop or rollback at any step**, in this order:
1. revoke one household, or switch everything off;
2. `v2-disable`;
3. application rollback.

Learner rows are never deleted.

## 4. Content proposal for the pilot window

- **Candidate lessons:** the r5 candidate set has 230 lessons (223 include + 7 ready replacements). Of the open dates,
  the owner selects a window. Lessons outside the candidate set stay unpublished for the pilot, and the slot stays
  empty.
- **Missing assets:** the 16 `missing_asset` lessons stay excluded until their recordings or rewrites are decided
  (`docs/v2-phase08.3/MISSING-ASSETS.md`).
- **Media status:** every audio file in a pilot lesson must be owner-heard or owner-accepted under the listening
  policy. « Automated PASS » is not listening.

## 5. Owner decisions

1. Choose the households (up to 5) and confirm that PS, MS and GS are all covered.
2. Choose the pilot window (school weeks) and its lessons.
3. Authorize each of the steps A, B and C separately.
