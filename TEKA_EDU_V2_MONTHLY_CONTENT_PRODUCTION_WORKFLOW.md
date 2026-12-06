# Teka Edu V2 monthly content production workflow

Complete and review the annual competency distribution first. After the authorized PS/MS/GS pilot, produce September for all three grades as the first end-to-end package. Gate scaling on complete September review and publication rehearsal. Then proceed through October, November, December, January, February, March, April, May, June and the partial closing month. Each package requires authorization in the applicable content phase. The current phase produces the blueprint and workflow.

**Ownership and rules (owner directive 2026-12-06).** Claude Code plans and produces each monthly package (PS, MS
and GS) after the owner authorizes that content phase; bulk production is never started inside a technical phase.
Follow the Cycle 1 curriculum mapping and the versioned DRC calendar, month by month from 1 September to the
configured year end. Preserve September's 66 grade/date assignments and their corrected historical editions; reuse
established mechanics and the media registry for October onward. Lessons stay interactive, illustrated and French
audio-guided, startable with minimal adult preparation, with no routine printouts or special materials. Keep
physical or screen-unassessable competencies explicitly separate from digitally assessed ones. Late joiners reach
current-period activities without completing the earlier backlog; revision is offered, never forced. Illustrations
follow the brief-and-batch procedure in [`TEKA_EDU_V2_MEDIA_ASSET_STRATEGY.md`](TEKA_EDU_V2_MEDIA_ASSET_STRATEGY.md);
a package whose required art is missing is `WAITING_FOR_ILLUSTRATIONS`, not shipped with placeholders.

## Package contract

| Section | Required contents |
| --- | --- |
| Release descriptor | Package ID and immutable revision, prior compatible release, curriculum release, grade references, month and active calendar version, approvers, validation reports and signed publication intent. |
| Coverage matrix | For every applicable grade objective, source anchor, prerequisite, introduced/practiced/consolidated/revisited stage, qualified independent items available, open gap, evidence boundary and reviewer disposition. Keep lived objectives visible. |
| Reusable catalog | New or existing immutable lesson/step, item bank and template/schema versions, accessibility alternatives, item ordering, accommodations, intended evidence and test fixtures. |
| Daily plans | Exactly one logical plan per eligible grade/date using versioned plan definitions. Include grade applicability, learning purpose, pinned lesson versions or approved alternatives, activity count and a configurable duration range. Use configurable ceilings validated on each grade. Include neutral stop/resume and revision based on prerequisites. |
| Calendar assignments | Versioned list of ISO dates by grade with profile digest and exclusion reasons. Validate complete coverage, duplicates, orphan or wrong-grade plans, skipped holiday dates and migration to a newer calendar. |
| Media | IDs, variant and file digests, readable rights and attribution, language/script and pronunciation notes, dimensions/duration, alt text, answer disclosure, per-hash review and use manifest. |
| Evidence | Validator output, authorized approval events, independent QA commands and results, device/input matrix, release performance, publish and rollback rehearsal. Exclude raw child identifiers/voice recordings. |

## Production and acceptance

1. Import the reviewed competency distribution and verified calendar. Pick the smallest reusable set that supports new objectives plus different independent practice items and spaced revisits. Calculate cost from new lesson versions, unique items/clips/visuals, reuse and reviewer throughput. Compare initial estimates with pilot effort. A date assignment can reuse an approved plan or component. September's 66 grade/date assignments are a scheduling requirement.
2. Write instructions for a child who starts immediately. No mandatory prep, printouts or materials. Validate French, conceptual load, contextual familiarity, layout, no answer leakage, neutral feedback, replayability and the alternative route. Lived objectives may be explained or modeled, with separate explicit evidence boundaries.
3. Create question banks with distinct exemplars, controlled distractors and explanations. Use the approved grade-specific design. Preview unsupported accessibility states, keyboard and single-pointer alternatives, tested touch sizes, low connectivity, interrupted audio, exercise resume and non-punitive exit.
4. Review curriculum, phonology and audio, art and accessibility individually at the delivered version. Validate source coverage and approved assets, check playable dates for every grade, and test actual bytes/performance and language interactions on target devices. Record approvals per role and item risk. A changed hash returns the relevant asset to review. [QA criteria](TEKA_EDU_V2_QAQC_ACCEPTANCE_CRITERIA.md)
5. Stage the exact immutable package. Exercise publish, unauthorized access, retirement, stale client, convergent retry, progress continuity and rollback with isolated fixtures. An authorized publisher atomically switches the eligible grade/date release pointer set. Existing sessions keep their pinned content. Rollback moves pointers to a compatible approved release, or makes the affected suggestions unavailable when unsafe. Preserve authorized history and audit every action. Withdraw an unsafe asset from new starts immediately and scope existing-session intervention under the release incident procedure.
6. Record post-publication date and media checks, open issues by grade, coverage deltas, actual production/review time and effort to reuse next month. Amend future distributions through review and versioning. Keep revisions free of forced catch-up or compliance-based play rewards.
