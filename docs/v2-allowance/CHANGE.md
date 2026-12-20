# V2 allowance bound: later --allow-missing dates through a cited owner decision

Branch `claude/v2-allowance`, based on release 86b6f6a6 (`release/ovh-production`). Local commits only: nothing is pushed,
built or deployed. This review is a self-review. No fresh-context reviewer has read it yet, and CLAUDE.md requires one
for a release change.

## Why

Release 86b6f6a6 refuses any `pilot-programme --allow-missing` date after `ALLOWANCE_LAST = "2026-09-30"`
(`scripts/db/production/programme-lib.ts`, owner decision 2026-12-12). On 2026-12-20 the owner decided in chat:
"I approve preparing the programme extension beyond September 30 as eligible content becomes available … Use the
existing exact missing grade/date allowance mechanism. Provide the verified list of missing assignments before the
actual extension. Never expose unpublished or blocked lessons."

## Change (5 files, +164 / -15)

- `scripts/db/production/programme-lib.ts`
  - New `ALLOWANCE_DECISIONS`: a frozen, append-only table of owner decisions, each with its allowance bound.
    `2026-12-12 → 2026-09-30` and `2026-12-20 → 2027-07-02` (the calendar's last school day).
  - New `allowanceBound(reference)`:
    - A `--reference` that cites no decision gets the September bound. The default is unchanged.
    - A `--reference` that contains exactly one recorded `owner-decision:YYYY-MM-DD` gets that decision's bound.
    - These are refused before any connection: a citation of an unrecorded date, two different citations, and a bound
      past 2027-07-02 (a table invariant).
    - The reference text is never echoed.
  - `parseAllowances(values, bound)` checks each date against the bound.
  - `validateProgramme` / `validateExtension` derive the bound from the validated reference. The reference is written to
    the programme row and printed in the outcome, so the row and the production log both name the decision.
  - Unchanged:
    - `requireCoverage`: the list must EQUAL the database missing set, so unlisted and stale pairs both refuse.
    - The 2026-09-12 … 2027-07-02 range check.
    - `--last-lesson-date` ≤ 2027-07-02.
    - Role, lock and read-back checks, and every other rule.
  - A citation counts only as a whole token: `(?<![\w-])owner-decision:(\d{4}-\d{2}-\d{2})(?!\d)`. So
    `xowner-decision:…`, `not-owner-decision:…` and `owner-decision:2026-12-200` are not citations and get the default
    bound. This was added after the fresh-context review of 25747c76.
  - Behaviour change: a `--reference` that cites an UNRECORDED owner-decision date is refused for `record` and `extend`,
    even without `--allow-missing`. Before this change, such a reference was accepted as free text.
  - Authorization model:
    - The citation is text typed by the operator. The authorization itself is the reviewed table in code: a decision
      counts only once a reviewed commit records it there.
    - The 2026-12-20 bound makes the exact-list allowance usable for every later month of the school year, up to
      2027-07-02. It is not limited to October.
    - Each extension still needs the owner to type `--execute`, and needs the exact missing list. The dry run checks that
      list against the database and refuses unless it is equal.
- `scripts/db/production/allow-missing-from-package.ts`: new optional `--owner-decision YYYY-MM-DD`. It uses the same
  bound to derive the local list from a package.
- Tests:
  - `tests/unit/production-programme.test.ts`: 7 new cases.
  - `tests/integration/production-programme.test.ts`: one new October block.
  - `tests/integration/v2-pilot-programme.test.ts`: one new assertion.

Owner command (October, enrolled grade PS), after the October package is published:

```
teka-dbops.sh --root <ROOT> migrator <NEW SHA> --confirm=db-<12 hex> -- pilot-programme extend \
  --last-lesson-date 2026-10-30 --recorded-by <label> --reference "owner-decision:2026-12-20 <package ref>" \
  --allow-missing PS:2026-10-02,PS:2026-10-06,PS:2026-10-13,PS:2026-10-15,PS:2026-10-16,PS:2026-10-20,PS:2026-10-21,PS:2026-10-22,PS:2026-10-26,PS:2026-10-29
```

Run it as a dry run first. The dry run prints `coverage.missing`, which is the verified list of missing assignments the
owner asked for. It refuses unless that set equals the list.

- All 10 pairs are eligible dates of the DRC 2026-2027 calendar (October has 22 eligible dates).
- The equality check runs against the production database only at the dry run. It has not been run here.

## Unpublished or blocked lessons stay invisible (existing read path, unchanged)

- Publishing is the only way into `teka_v2_pilot.visible_edition`. The trigger `teka_v2_pilot.edition_event_after()`
  (`src/server/db/migrations/0025_v2_pilot.sql` ~l.440-465) inserts on `published` and deletes on `withdrawn`.
- Publishing an edition without a matching `teka_v2_release.edition_approval` (same content SHA) is refused
  (`0026_v2_release.sql` ~l.108). An unapproved or blocked lesson can therefore never be visible.
- RLS:
  - `visible_edition_family_read` (`0025` l.702) limits rows to the open enrollments of the context adult.
  - `visible_edition_release_household` (`0026` l.165, RESTRICTIVE) limits them to admitted households.
- The daily plan `plansFor` (`src/server/v2/pilot/family.ts` ~l.665) reads only `visible_edition` for the programme
  lesson date. That date comes from `programmeLessonDate` / `programmeWindowDates` (`src/server/v2/release/programme.ts`
  l.92-102), so it is inside [first, last_lesson_date], not after the real today, and not after the route's last
  published date (`routeProgramme`, l.109-117).
- The library (`src/server/v2/pilot/library.ts` ~l.108-135) uses the same window. It joins `visible_edition` to a
  `published` curriculum release.
- An allowed missing date gives an empty day (library open). It never gives an unpublished lesson.

## Tests run (local, 2026-12-20; logs kept in the local evidence store, v2-allowance)

| Check | Result |
|---|---|
| `vitest --project unit` (whole unit suite) | 97 files, 1909 tests passed (`unit.log`; after the review fix `unit-r2.log`) |
| `tsc --noEmit` | exit 0 (`tsc.log`) |
| `eslint --max-warnings=0` on the 5 changed files | exit 0 |
| integration `production-programme` + `v2-pilot-programme`, local PG17 cluster, disposable DBs | 28/28 passed (`integration-r2.*`; after the review fix `integration-r3.*`) |

The first integration attempt (`integration-r1-env-missing.*`) left out the test mail environment. Every household POST
answered 500 (23 failures in v2-pilot-programme), the same known failure as in 10-A r1. The rerun used
`TEKA_ENV=test SMTP_HOST=127.0.0.1 SMTP_PORT=1029 MAIL_PROVIDER=mailpit` and passed.

What the new tests cover:

- September is still accepted, with or without a citation.
- The October list is accepted only with `owner-decision:2026-12-20`.
- The October list is refused with no citation, with the 2026-12-12 citation, with an unrecorded citation (2026-12-21,
  2027-01-05) and with two different citations.
- `2027-07-05` is refused even with the decision, both in `--allow-missing` and in `--last-lesson-date`.
- On a real migrated DB with the real calendar: the exact list is accepted as a dry run and nothing is written. A
  wrong, short or stale list (`GS:2026-10-01` published, `GS:2026-11-02` out of range) is refused.

Not run: the operator rig, `rehearse-additive.sh`, e2e, and any build of images. Its October-refusal step
(`s4-allow-october`, no citation) should still refuse.

## Release path (each step needs the owner's explicit authorization)

The bound is compiled into the migrator image, and there is no runtime switch. Production therefore needs a new release
of this commit.

1. **Image scope.**
   - `programme-lib.ts` is copied only into the Dockerfile target `production-migrator` (`COPY scripts/db/production`).
   - The `runtime` (web) target copies only the Next standalone build. `src/` and the migrations are unchanged.
   - The web image is functionally identical, but it gets a new digest because of the revision label and build arg.
   - Deploying the web image is not needed for this change. The owner may keep the running web release.
   - No migration is added: `--expect-final-tag` stays at 0033.
2. **Pipeline.** This is the same pipeline that produced 86b6f6a6.
   - Push the commit to `release/ovh-production`. **Pushing requires the owner's explicit OK.**
   - Wait for the `quality` workflow to pass on that push.
   - Run `release-candidate.yml` by `workflow_dispatch` with the exact 40-hex sha. It builds both images (web +
     production-migrator) as an artifact with an SBOM and provenance. The artifact is short-lived.
   - Approve it: the owner signs it offline (`owner_offline_signed`, RUNBOOK §6b), as for 86b6f6a6, or uses
     `release-approval.yml`.
3. **Host.**
   - `teka-release.sh load` verifies the bundle and loads both images. It writes `releases/approved/<sha>.env`, which
     holds `MIGRATOR_IMAGE_ID`. `teka-dbops.sh` refuses any image that does not come from it.
   - Then run `teka-dbops.sh … migrator <new sha> --confirm=db-<12 hex> -- pilot-programme extend …`: first as a dry
     run, then with `--execute`. The owner types every `--execute`.
4. **Branch base.** The squashed `release/ovh-production` commit must carry this change. Cherry-pick it onto 86b6f6a6's
   tree, or include it in the next release commit, then re-run the privacy scan that the 10-A squash used.

## When the household needs it

`pilotDayNumber` (`src/server/v2/release/programme.ts` l.82-86) sets N to the number of weekdays (Mon-Fri, holidays
included) from max(starts_on, invitation date) through today. Production starts_on is 2026-12-12 (Saturday), so day 1 is
Monday 2026-12-14.

The lesson date is the N-th eligible calendar date in the window, clamped to the window end and to the route's last
published date. The DRC calendar has 22 eligible September dates. Computed with the repository code:

- Day 9 = 2026-12-24 (lesson 2026-09-11).
- Day 22 = **2027-01-12** (lesson 2026-09-30).
- Day 23 = **Wednesday 2027-01-13**: the first day that needs an October date (2026-10-01).

The estimate of 2027-01-13 is confirmed. Without the extension the child is not shown an empty day: the child stays on
2026-09-30 (clamp). With October extended to 2026-10-30 (22 dates), the window lasts through day 44. The first day
beyond October is **2027-02-12**.

PS:2026-10-01 is not in the allowance list, so it must be published before the extension.
