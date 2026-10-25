# Product vision (Phase 2 design)

> **Status: proposed design, not owner-approved** (Phase 2 package complete, owner review pending). Written by Claude Code under Codex supervision for owner review. Educational rules come from the accepted Phase 1 baseline (`docs/pedagogy/`); this document only says how the product should feel and behave.

## Promise

Teka Edu helps a parent guide one evening of French learning at home, for a PS child (about 3) and a GS child (about 5) who are moving from English-speaking schooling to French-medium preschool in the DRC. The parent opens the app, sees **one calm thing to do tonight**, prepares it in a few minutes, then **puts the phone down and plays**.

## Principles (ranked)

1. **The child learns off-screen.** The screen is the parent's guide. Every lesson screen says so, and the "Poser l'écran" mode makes it concrete. The app has no countdown, no screen-time loop and no 45-minute screen experience.
2. **One clear action.** Each parent screen has one primary action. The dashboard's action is "Préparer la séance" (or "Reprendre").
3. **No debt, no pressure.** Past dates are never "overdue". Catch-up is optional and replaces the day's lesson (never stacked). A skipped part is not a failure (`LATE_START_CATCH_UP.md`).
4. **Observation, not grades.** Progress is qualitative and dated: concept, French comprehension and French production are recorded separately. There are no percentages, rankings, stars or sibling comparisons, and completing a lesson never means mastery.
5. **French first, with gentle English help.** All parent UI and child content are in French. Optional English parent notes sit in collapsed, `lang="en"` blocks.
6. **Calm premium quality.** The tone is editorial, warm and adult, not childish. Real illustration is used sparingly, there is generous whitespace, and colour carries meaning, not decoration.
7. **Honest about status.** Prototype content is labelled as illustrative. A date shows its eligibility, content availability, the child's entry timing and participation as separate facts.

## Users

| User | Needs | Where in the product |
|---|---|---|
| Parent (main user) | Know tonight's activity, its materials and how long it takes; guide it with French phrases; note what was observed; see the year at a glance | Aujourd'hui, Séance, Calendrier, Progrès, Ressources |
| Owner / pedagogical reviewer | Review a month of PS+GS content, compare revisions, request corrections, accept a revision with a visibility scope | Administration pédagogique (a separate space) |
| Child | Plays with real objects, movement, voice and stories; never operates the app | Indirect (printed sheet optional) |

## What success looks like (design-level, not learning outcomes)

- A parent can start tonight's lesson in **two taps** from the dashboard: Préparer → Commencer. The first tap is visible without scrolling on phones, tablets and desktop (measured at 360×800, 390×844, 768×1024 and 1440×900), together with the named materials.
- Preparation takes under 10 minutes and uses household materials.
- The parent can pause, resume (even after reloading), skip, stop early or defer without losing anything.
- An observation takes under a minute. The defaults are "Non observé".
- The calendar answers "can we do something today, and what happened before?" without implying lateness.

## Out of scope for this design phase

The production application, authentication, database, deployment and actual monthly lessons. The prototype's lesson excerpts are illustrative UI samples, not an accepted package. See [`DESIGN_TO_IMPLEMENTATION_HANDOFF.md`](DESIGN_TO_IMPLEMENTATION_HANDOFF.md) for the Phase 3 boundary.
