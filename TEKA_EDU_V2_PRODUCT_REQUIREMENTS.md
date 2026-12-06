# Teka Edu V2 product requirements

Phase 00 · 2026-12-02. **Owner requirements** describe the approved product direction. **Proposals** are design choices to validate. **Open questions** identify decisions and when they are needed. Repository evidence and risks are indexed in the [audit](TEKA_EDU_V2_PHASE_00_AUDIT.md).

## Owner requirements

| ID | Requirement and observable outcome |
| --- | --- |
| P1 | A signed-in parent selects a child and can immediately start an illustrated, audible activity, or open the library. The child can complete the core loop independently of preparation, printing, downloads, materials, outside websites, video, or reading a teaching guide. |
| P2 | Launch the integrated product for PS, MS and GS with distinct progressions, language load, difficulty and interaction design. Use data-driven grade activation and allow future primary and secondary releases. The standalone Phase 01 prototype covers PS and GS. All child content is in French with oral scaffolding for children transitioning into French. |
| P3 | Desktop/laptop first, with usable touch layouts. Original illustrations and mascot, large controls, replayable French instructions, supportive immediate feedback, optional short mouse tutorial, pause, resume and exit. No ads, rankings, punitive streaks, forced time, or distracting engagement loops. |
| P4 | Adult accounts support multiple children. Grade, permissions, preferences, attempts and recommendations are child-specific. Parents can adjust or disable the daily plan and see what was observed and what could be revisited. Free exploration remains available. |
| P5 | The curriculum is versioned and traceable. Digital evidence may support revision recommendations. School assessment, clinical assessment, real handwriting, movement, sensory and social experience remain outside what the platform can certify. |
| P6 | Lessons compose illustrated introductions, narration, interactive practice, feedback and reinforcement. Editors can publish new content on existing templates without changing source or deploying a new image. Staff access and approval are auditable, and historical results retain the version actually played. |
| P7 | Web/PWA delivery, appropriate French audio review, low shared VPS costs, and product-owner approval for any external spend or production cutover. Suspend further legacy daily guide authoring. |

## Proposed journeys and UX checks

- Parent signs in → picks one of their authorized children → sees one prominent play action and « Explorer ». Aim for two intentional actions after sign-in for a parent with multiple children. Show an honest unavailable or empty state with a library route if a recommendation is missing. An archived child cannot start play.
- Child taps « Jouer » to establish a gesture for playback, hears one action at a time and can replay it from a persistent labeled control. Show the action with a visual example. PS uses two or three large options, one action and short narration. MS introduces short ordered actions and independently reviewed quantity, language and rule changes. GS can add more steps and purposeful distractors. Start design at 3–5 minutes per activity and validate with children.
- Correct feedback acknowledges the action. An error offers a neutral retry and then a worked example or alternate item. Free play and closing a session have no downside. Pause stops audio. On return, resume at a defined step with replay. Finishing can reveal one brief original illustration and offers « Terminer » immediately.
- Parent dashboard uses phrases like « Réussi plusieurs fois dans le jeu » and « À revoir ensemble ». Show the scope of observations, practice count and assistance when known. Separate old parent observations from game evidence. A click or timing signal alone cannot indicate oral production, effort or adult help.
- Parent-facing labels accompany all icons where needed. In child mode, protect account, household and editorial actions with the existing adult authorization model. Test keyboard and non-drag alternatives, audio-denied states, low connectivity, zoom, reduced motion and interrupted play.

## Open product decisions

| Decision | Needed by | Proposal or assumption |
| --- | --- | --- |
| Pilot art and mascot direction, target devices and mouse familiarity | Phase 01 review | Direction A and Oka are approved. Validate the selected direction and interaction on physical hardware with each applicable grade. |
| Child preferences and household local day | Phase 02 | Start with audio toggle, optional tutorial and daily plan toggles. Preserve explicit household timezone semantics after comparing with production. |
| Pilot pronunciation reviewer and social-content reviewer | Before Phase 04 sign-off | Owner designates French-fluent educational reviewers. No sensitive asset publishes while review is pending. |
| Parent summary vocabulary and recommendation cadence | Phase 05 | Show practice signals with plain explanations. Start with one optional recommendation and make its rationale visible to the parent. |
| Historic data retention and access | Before Phase 08 | Preserve history and prevent old guide metrics from affecting V2 inference. Owner confirms retention and access policy before any disposal. |

See [curriculum and limits](TEKA_EDU_V2_CURRICULUM_MAPPING.md), [architecture](TEKA_EDU_V2_TARGET_ARCHITECTURE.md) and [phase acceptance](TEKA_EDU_V2_QAQC_ACCEPTANCE_CRITERIA.md).

## Cycle 1 release and daily plans

The initial integrated release covers all three preschool grades. Assign one optional plan per eligible household-local date and grade, using the French learning progression and the DRC home-support calendar. Plans may mix oral French, vocabulary, phonology, maths, logic, discovery, art, music and revision. Age-based activity counts and ranges are configurable and require a physical trial for each grade. Include pause, stop, resume, free exploration and prerequisite-based revision. Dates can change independently of published content. [Annual plan](TEKA_EDU_V2_CYCLE1_ANNUAL_CURRICULUM_PLAN.md) · [Calendar specification](TEKA_EDU_V2_DRC_LEARNING_CALENDAR_SPEC.md)
