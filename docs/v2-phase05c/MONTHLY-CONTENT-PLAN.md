# Phase 05-C — December 2026 calendar and monthly content plan

Written 2026-12-06 (Work Order C). **Planning only.** No October, November or December content was produced, no bulk
production is started, and nothing here is authorized for release. Scope stays PS, MS and GS and the French Cycle 1
mapping. The calendar stays based on eligible DRC working days from September through the configured school-year end.

## 1. Where things stand

- Published content: **September 2026 only**: 22 editions × PS/MS/GS (66 lessons), corrected in 05-B (version 2 of 22
  lessons). No October, November or December edition exists in `content/v2`.
- Today is 2026-12-06. The September pilot library is **a library of September lessons, not a schedule for the current
  date.** A child opening V2 today has no lesson for "today" until December content is published.
- Per the application notes (`docs/v2-phase05b/application.md`): with no published edition for the current day the
  child sees no plan and a French line pointing to the library; writes need today to be an eligible published day.
- Open calendar decisions from Phase 05 (`promotion-plan.md` C1, C5, E2): live timezone, whether vacation days are
  eligible, backlog rule. The owner must confirm the DRC civil calendar and closures (including any December break)
  before December dates are fixed. This plan counts no December working days for that reason.

## 2. Rules for children

| Situation | Rule |
| --- | --- |
| **Current day** | The child is offered the published edition of today's eligible day for their grade. Nothing earlier is required. |
| **Late enrollment** | Nothing is assigned or recorded for earlier dates. Start at the current period. A `startDate` does not narrow the library in canonical mode. |
| **Optional catch-up** | Opt-in only, from the library: every published eligible day is offered as revision. Library replay records nothing, so it never creates fake attempts or progress. |
| **Revision of published lessons** | Library replay of any published edition, any time. Corrected editions (version 2) replace version 1 for new runs; earlier attempts stay readable on the edition they used. |
| **Grade change** | History is kept: completed editions stay listed, any attempted edition stays readable. New days follow the new grade; no attempts are re-dated or converted. |
| **Backlog** | No child must finish September–November before current-period learning. |

Gaps still open and not decided here: no V2 screen sends `startDate` (E1), V1 sign-up offers PS and GS only (E4), and V1
history is not converted (T2). These stay owner and engineering items.

## 3. Progressive monthly publication

One package = one month, 22 or so published days × 3 grades, released only after the same gates as September
(automated checks, educator, listening, supervised child test, rights, owner approval). A month is published as a
whole, never day by day, so the library and calendar stay consistent.

Each month's package is: authoring → media (art, audio) → educator review → listening review → supervised child test →
rights record → signed publication → owner go-ahead. Review capacity is the real constraint, not generation.

## 4. Proposed ordering of work orders

| Order | Package | Why |
| --- | --- | --- |
| 1 | **December 2026** | The only package that gives the current day something to do. Without it V2 shows only the library. |
| 2 | **November 2026** | Closes the nearest gap and gives a coherent recent library. |
| 3 | **October 2026** | Pure revision value (opt-in); lowest urgency because backlog is not required. |

The owner may prefer chronological order (October, November, December) for pedagogical progression. Trade-off: that
delays any current-day lesson by two review cycles. This is an owner decision; December first is the recommendation.

For each order, produce the paperwork only:

1. Scope: grade, dates (after the calendar decision), Cycle 1 domains and progression from September.
2. Content request lists (activities, illustrations, recordings) with transcripts and alt text for review **before** generation.
3. Reuse list: existing approved media and Oka assets to reuse, so nothing approved is regenerated.
4. Review plan: educator, listener, child-test volunteers, per `MEDIA-AND-EDUCATOR-REVIEW.md`.
5. Rights plan per source (voice path and illustrations), pending the owner decision on recorded adult performers.
6. Acceptance checklist and stop conditions.

Bulk production needs a separate authorization.

## 5. Five-household gate

Before any household receives V2, all of these hold. They are gates, not recommendations:

1. Production readiness items from `READINESS.md` for Phase 05-C closed or accepted by the owner.
2. At most five invited households; each invited explicitly. No public sign-up.
3. The pilot's media (the September 22 editions and shared Oka/tutorial assets, plus any December package used) has all
   human gates **and** the rights gate recorded for those exact hashes.
4. A December package for the current period is published, or the owner accepts a library-only pilot in writing.
5. Calendar decisions in section 1 are made and written down.
6. Named watcher and stop authority; V2 can be switched off with V1 unchanged.
7. Capacity thresholds from `CAPACITY-DECISION.md` and the stop table in `rights-and-capacity.md` §5 apply. FootRDC keeps priority.
8. Widening beyond five households needs a new decision with observed data.

## 6. Existing status documents

Project status and handoff documents (`docs/PHASE_STATUS.md`, `docs/v2-phase05/READINESS.md`) were **not** edited here;
they are left for the closing task.

## Addendum 2026-12-06: ownership and illustration route

From the owner's 2026-12-06 directive, Claude Code plans and produces the monthly packages once the owner authorizes
each content phase (none is authorized under Phase 05-C). Missing illustrations are batched in
`docs/media/illustration-batches.json` following `TEKA_EDU_V2_MEDIA_ASSET_STRATEGY.md` § Illustration production;
Codex/ChatGPT only generates images. As of this date **no illustration batch is pending**: the only batch
(`P05B-ILLUS-01`, 6 assets) is delivered and awaits human review only. Late-joining children reach current-period
activities without completing the backlog; September's 66 assignments and their corrected editions stay preserved.
