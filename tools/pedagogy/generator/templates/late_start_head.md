# Late Start and Catch-Up Policy

> **Status: Codex-reviewed Phase 1 blueprint; owner acceptance pending (not approved by the owner).** Policy and data rules for Phase 2-4 design; no application code is implied.

## 1. Facts and the worked example

- Academic year: 2026-09-01 to 2027-07-02; 213 eligible dates per level (`calendar_2026_2027.csv`).
- This blueprint is dated **2026-10-25 (a Sunday)**.
- **Each child's actual Teka entry date is UNKNOWN until the owner/parent chooses it.** It is not assumed to be the next day, and the two children may start on different dates. Nothing in this policy depends on a particular entry date.
- **Worked example only:** this document illustrates the arithmetic with an entry on Monday **2026-10-26**. All counts for that example (elapsed eligible dates, targets first scheduled before the entry, readiness checks) are generated from the final coverage matrix and listed in §8; they are not a schedule commitment. For a different entry date the same rules are applied to that date.
- No lesson content exists yet. Lessons will be authored month by month starting with September (`MONTHLY_APPROVAL_PROTOCOL.md`). A date may therefore be on or after the entry date and still have no available lesson until its package is accepted.

## 2. Binding rules

1. **Dated identity is preserved.** Every lesson keeps its scheduled `(level, date)`. Dates are never shifted forward, renumbered or compressed to "start over".
2. **Completion is recorded separately** from the scheduled date: actual completion date(s), parts done, duration, and any revisits are separate records linked to the scheduled lesson.
3. **Elapsed dates are not failures or homework debt.** Nothing is shown as "overdue"; there is no counter of missed lessons and no backlog to clear.
4. **Never stack sessions.** On any day the child does at most one session inside the nominal 45-minute budget. That session is one of:
   - (a) today's dated lesson, if it is available; **or**
   - (b) **one** earlier, already accepted and available lesson **instead of** today's lesson (today's lesson is not done and is not a failure); **or**
   - (c) today's lesson with **one part replaced** by a short catch-up block (PS 3-5 minutes, GS 5-10 minutes) taken from an earlier available lesson or competency, within the same budget.
   Never two sessions, never an obligation on weekends or holidays.
5. **Current dated lessons are not required.** If today's lesson is not available (its monthly package is not yet accepted), the parent may use option (b) or simply play in French; nothing is recorded as missed.
6. **Publication gates still apply to backdated lessons.** Earlier-dated lessons are shown only after their monthly package is accepted by the owner; "backdated" does not mean "pre-approved", and catch-up never bypasses the monthly gate.

## 3. Status facets (independent badges, never merged)

A date's status is a set of **independent facets**, so that no fact is lost (for example a date can be both *before the child's entry* and *unpublished*).

| Facet | Values | Depends on |
|---|---|---|
| Calendar eligibility | `eligible` / `excluded_weekend` / `excluded_legal_holiday` | Calendar rule only |
| Child entry timing | `before_entry` (elapsed before this child's entry) / `on_or_after_entry` / `entry_not_set` | The child's `teka_start_date` (nullable) |
| Content availability | `not_authored` / `in_review` / `accepted_not_visible` (owner narrowed visibility) / `available` / `superseded` | Monthly package state |
| Participation / completion | `not_started` / `done_on_date` / `done_later` (date recorded) / `partially_done` (skipped parts listed) / `skipped_by_choice` / `missed` (informational only: available, on or after entry, date passed, not done) | Completion records |
| Revisit | number of later revisit records (lesson or competency) | Revisit records |

Examples: 2026-09-15 for a child entering 2026-10-26, before any September package is accepted = `eligible` + `before_entry` + `not_authored` + `not_started`. A Saturday = `excluded_weekend` (no lesson exists; other facets empty). None of these combinations counts as a failure, and `missed` never triggers reminder pressure. Excluded, unavailable/unpublished, before-entry and missed must never be merged in the data model or the UI.

## 4. Entry observation after a late start (embedded, not a test)

During roughly the first two weeks after the child's actual entry, whichever session the parent uses (§2 rule 4), its warm-up includes **at most two** short entry checks (about 2-3 minutes each), drawn from the priority lists in §8. They use each record's observable indicators and the three-dimension record (`SR-OBS`), and also note the child's French comprehension and production, which establishes the actual French baseline (`LANGUAGE_TRANSITION.md` §2 and §4). The result guides which earlier items are chosen for catch-up; it never blocks the session.

**The GS readiness-bridge list is a priority bank, not a two-week requirement.** With at most two checks per day, about ten entry days allow at most about twenty checks, far fewer than the bridges listed in §8. The parent therefore picks at most two relevant checks per day, starting with bridges whose dependent GS targets have the earliest upcoming touchpoints, and defers the rest until they are needed (just before the dependent target's next scheduled touchpoint). A bridge already shown in ordinary play does not need a separate check.

## 5. Prioritisation for catch-up

Order of priority for earlier-dated content (computed per child by the app later):

1. **Prerequisites of targets introduced soon** (dependents scheduled within the next three weeks).
2. **French access:** daily routines, corpus words, rhymes and story vocabulary, because every domain depends on understanding French instructions.
3. **Mathematics foundations** (counting rhyme, small quantities, comparison).
4. Other domains in the order of their next scheduled touchpoint.

Constraints: at most one catch-up item per day (option b or c of §2 rule 4); an item already due as a revisit in the current lesson is not duplicated; EVAR catch-up only through integrated, album-based moments; physical activities only if the child has energy left; catch-up content only from accepted, available packages.

Many early targets are revisited anyway after the entry because the spiral plan revisits every target several times (the last column of the tables shows the next scheduled touchpoint after the worked-example entry). Catch-up therefore mainly brings forward a short introduction before that touchpoint.

## 6. Language support after a late start

The English-support step is chosen from what the parent observes in the first sessions, not from the calendar period (`LANGUAGE_TRANSITION.md` §4). Staying longer on a supported step after a late start is normal and is not recorded as regression.

## 7. Data requirements for later phases (design notes, not implementation)

- `lesson_day(academic_year, level, local_date)` unique; facets are derived, never overwritten by completion.
- `lesson_completion(child_profile, lesson_day, completed_on, parts, minutes, used_instead_of_date, note)` - many per lesson allowed; `used_instead_of_date` records option (b) of §2 rule 4.
- `child_observation` immutable, linked to competency id, optional lesson day and `evidence_scope` (`authentic` / `home-preparatory`), dated with the actual observation date. Spontaneous observations can be recorded on any date, including the same or the next day as another touchpoint; the 7-day spacing applies only to planned formal matrix checkpoints and must never block a real observation or a completion record.
- Per-child `teka_start_date` is **nullable and owner-chosen**; there is no default date. While it is null, the "child entry timing" facet is `entry_not_set` and no date is marked `before_entry`.
- Catch-up queue is computed from the coverage matrix, prerequisites, observations and package availability; it is a suggestion list, not a task list.

## 8. Generated priority lists (worked example: entry on 2026-10-26)

