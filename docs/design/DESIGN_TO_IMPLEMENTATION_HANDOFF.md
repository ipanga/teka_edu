# Design-to-implementation handoff (for a future, separately authorised Phase 3)

> Phase 3 is **not authorised**. This document only prepares it. The prototype is throwaway static HTML/CSS/JS: reuse its **decisions, tokens and contracts, not its code**.

## What to carry over

| Item | Source | Notes |
|---|---|---|
| Tokens | `prototypes/phase2/a/tokens.css` | Map 1:1 to CSS variables / Tailwind theme; keep the contrast check in CI |
| Components and states | `DESIGN_SYSTEM.md` | Button, nav, child switcher, hero card, plan list, stepper, dialogue card, facet list, calendar day, choice chips, error summary, dialog, empty/loading/error |
| Routes | `INFORMATION_ARCHITECTURE.md` | Same paths without `#`; lesson identity in the path |
| Copy | `prototypes/phase2/a/app.js`, `shared/data/demo.js` | Parent-facing French wording reviewed for tone; it still needs the linguistic gate of the monthly protocol for real lessons |
| QA harness ideas | `tools/design/qa.mjs`, `lib/audit.mjs` | Port the flow assertions to Playwright tests (fixed viewports, viewport-only screenshots); add axe-core |
| Review findings | `evidence/codex/README.md` | Codex's 20 review categories and limitations: the regression list for Phase 3 |

## Data contracts implied by the UI (design notes, not a schema)

- **Calendar day facets** are derived and never merged: `eligibility` (eligible / weekend / legal_holiday, + break label), `content_availability` (not_authored / in_review / accepted_not_visible / available / superseded), `entry_timing` (entry_not_set / before_entry / on_or_after_entry), `participation` (not_started / in_progress / paused / partially_done / done_on_date / done_later / missed-informational), `revisits` (count). Source: `LATE_START_CATCH_UP.md` §3.
- **Completion** records are separate from the scheduled lesson: `completed_on`, parts done/skipped, `used_instead_of_date`, revisit flag. Today's lesson stays untouched when an earlier one is used instead.
- **One session per child per day**: the server must refuse a second session start on the same local date (the UI shows the dialog).
- **Observations** are immutable and dated with the actual date. Dimensions: concept (not_yet_seen / developing / demonstrated), French comprehension, French production, help, evidence scope (home / home-preparatory / authentic). Defaults are "not observed". Rules: a language objective cannot be "demonstrated" without a French answer; context-limited objectives cannot be "demonstrated" from home evidence.
- **Child profile**: level, nullable `teka_start_date`, English-support step; no name, photo or birthdate.
- **Monthly package**: state machine `draft → in_review → changes_requested → ready_for_owner → owner_accepted(+visibility) → published_local`, with production as a separate authorisation; any new revision invalidates the acceptance; the next month is never generated automatically (`MONTHLY_APPROVAL_PROTOCOL.md`).
- **Programme data**: `tools/design/build_prototype_data.py` shows the read-only projection needed by the UI (dates, plan rows, French objective labels, flags). Every record's label is its approved `objective_fr`; `evar_objective_fr` is kept only as a separate grouping field (`grp`), never as the label (asserted: 29 EVAR records; PS 7, GS 9 targets and 13 GS bridges each distinct). The production app should read the accepted data, not this projection.
- **Admin forms**: each form owns its validation state and error summary; successful actions focus their outcome. Correction text: non-blank only. Owner acceptance: the owner's own words (no phrase or hash demanded).

## Safe mock data

DEMO-PS / DEMO-GS only; demonstration date 2026-10-26; 5 illustrative excerpt templates (PS 21/22/26 Oct, GS 22/26 Oct) that are **not** lessons; a cloned fictional seed history (PS: 2 progress records, 3 observations; GS: none). Never seed production with this data.

## Phase 3 boundary (if the owner authorises it)

In: local MVP foundation per `PROJECT_CONTEXT.md` §7 (recommendation, not approved): app shell, routes, components from these tokens, private parent access, local database with the data contracts above, tests (unit, Playwright, axe).
Out until separately approved: real monthly lessons (Phase 4 gate), production deployment, any VPS/DNS change, legacy data import.

## Owner review

The owner reviews the Phase 2 package as **one decision**. Direction A is Codex's proposed recommendation, not owner-approved. The owner may also express optional preferences in the same review; none of these is a separate approval gate or a blocker:
- Direction A, B or a blend (e.g. B's journey strip on the overview).
- The four mobile tabs, with Programme annuel under Calendrier.
- The 44 px target preference and the serif headings.
- Whether a browser-voice try-out should exist before verified audio.
