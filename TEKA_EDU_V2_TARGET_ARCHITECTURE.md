# Teka Edu V2 target architecture

Phase 00 proposal · 2026-12-02. Verify the integration commit and security invariants before backend work. See the [audit](TEKA_EDU_V2_PHASE_00_AUDIT.md) for source evidence.

## Decisions and implementation boundaries

| Proposed decision | Evidence and owner constraint | Cost or tradeoff |
| --- | --- | --- |
| Keep Next App Router, React, TypeScript, Zod, Drizzle and PostgreSQL in a modular monolith. | Existing route handlers, runtime image, shared contracts, RLS and tests. About 50 initial users and FootRDC takes priority. | Avoids a second runtime and preserves authorization. Keep feature modules isolated so legacy guide code can retire independently. |
| Keep the adult identity, child, grant and enrollment model. Expose a child-scoped player with authorized reads and writes. | Actor/session rechecks, adult locking and audit services already exist. Current enrolment constrains levels to PS/GS. | Grade reference table and activation by curriculum release require an additive compatibility migration. Avoid client-only child-mode access control. |
| Introduce explicit V2 catalog, player and attempts alongside V1. | Current publishing is month/date/package/revision oriented, with checklist-shaped events and parent observations. | Temporary dual paths make rollback possible. Reuse authorization, audit, mutation/idempotency and stable versioning patterns after contract tests. |
| Keep staff MFA, disposition audit and preview concepts. Build a V2 CMS. | Checked-out superadmin is gated and editorial is purpose-gated with package rules. | Reuse checked policy primitives. Draft editor permissions, review and publish are server-side and separately scoped. |
| Add PWA manifest and icons first. Add a service worker only for an approved public static asset allowlist. | Checked-out tree has a responsive site and standalone image with no implemented service worker or web manifest found. | Initial sessions require connectivity. Cache content-hashed public art/audio only when approved, exclude authenticated routes, GET APIs, drafts, tokens and child state. Test update, sign-out, shared device and cache retirement behavior. |

## Module interfaces

| Module | Owns | Invariants |
| --- | --- | --- |
| Identity and family | Existing adult sessions, household membership/grants, child and enrollment, preferences | Recheck actor and child scope transactionally on writes. Exclude IDs, answers and profile fields from telemetry and private responses from shared caches. |
| Curriculum and catalog | Versioned sources, objectives, grade catalog, skills, prerequisite edges, thematic tags and published library | Separate grade activation from age bands. Stable codes and immutable evidence links. Validate DAG cycles and explicit equivalence when mapping revisions. |
| Editorial and media | Stable IDs for lessons, question banks, templates and assets, immutable versions, approvals, references, manifests | Validate schema, grade, references, accessibility and rights on import and at approval. Pin referenced versions and check required assets before transactionally switching the publication pointer. Retire from new starts while retaining authorized historical reads. |
| Player and assessment events | Step composition, state machine, resume snapshots, attempts and derived summaries | Pin lesson and template versions and item order/seed on start. Start, replay, answer, pause, resume, close and completion have explicit transitions. Replay and stopping are neutral. |
| Recommendations and dashboard | Optional daily suggestions, policy version, practice evidence and lightweight projections | Honor grants, grade, curriculum compatibility, preferences and published availability. Preserve reason codes and policy provenance. Read historical evidence from V1 separately. |

Model V2 records as `lesson → lesson_version → step`, `item_bank_version → item`, `template_key + schema_version`, `asset → asset_version + variants`, and `curriculum_release → skill_version + prerequisite`. A published pointer binds a release cohort to one immutable lesson version. Store explicit publication, retirement and rollback events. Pin each V2 session to child, lesson version and ordered item snapshot or deterministic seed. Store attempt ID, step/item version, ordinary response metadata, result computed server-side, app-provided assistance and server timestamp. Avoid speculative inference of adult assistance and minimize persisted pointer data.

Use Zod discriminated schemas for content, action payloads and result types. Registry entries define rendering, accessible alternative, validation, feedback and deterministic result logic. Reject unknown or mismatched versions, oversized configs, unsafe markup and external URLs. Server is authoritative for effective sequence, scoring and persistence. Client sends bounded actions, never final scores. A transaction locks the session or uses version checks, enforces idempotency keys scoped to session/action and returns a conflict/resync state for competing tabs. Retried completions cannot increment summaries twice. Existing CSS/React components may be adapted for focus and forms. Use keyboard-usable DOM by default. An alternate control that changes the assessed construct must record practice only.

## Editorial roles and transitions

An editor creates a draft for a grade and curriculum version, attaches a question-bank revision and previews PS/MS/GS rendering against fixture children. A reviewer records language, pedagogy and media decisions on the exact revision. An authorized publisher approves the eligible release and atomically updates the live pointer. A superadmin manages staff scope and grade/curriculum activation subject to MFA and existing staff-session rules. If one person holds multiple roles at this scale, record each explicit disposition and its authorization separately. Phase 06 review determines whether sensitive topic publication must require a distinct reviewer.

Apply validation through draft → review → approved → published → retired. Changes requested return to authoring. Editing a published lesson starts a new draft revision. Rollback is an audited pointer change to a compatible, approved version. Store actor, timestamp, revision, old and new publication pointers, decision and reason. Draft preview reads only that scoped revision and cannot leave child attempts behind. Public catalog reads resolve only currently published records, while authorized history reads resolve the versions originally played.

## Template sequence

| Delivery | Reusable mechanics |
| --- | --- |
| Pilot | Image selection (odd-one-out, letter ID variants), audio recognition (phonological and syllable variants), matching (select/place, optional drag), counting (one-to-one), quantity comparison (including illustrated problem variant), ordered sequence (picture sequencing and logical patterns). |
| Expansion | Sorting, memory, puzzles, graphical tracing, interactive story, maze, digital colouring. If an illustrated problem outgrows item variants, add a typed problem template. Each release retains support for versions pinned by active sessions. |

Lesson composition supports short intro, still frame/illustrated explanation, narration, one or more template steps, feedback and reinforcement. Contract tests publish two lessons using the same template through import/CMS and play both without a code or image deployment. New template runtime versions can arrive in normal reviewed releases.

## Deterministic progression proposal

For each child and household-local date, derive candidates from grade, current curriculum, opt-ins, active publications and compatible evidence. Rank in stable order by unfinished eligible suggestion (if enabled), overdue revision, next prerequisite-ready introduction, then exploration fallback. Tie-break by editorial priority and stable ID. Free exploration bypasses prerequisites within grade and access rules. Persist selected version, policy version and reason with a stable child/date key. A retired or withdrawn version refreshes candidates while preserving historical data. Compute on demand and memoize per child/date/policy rather than running a scheduler.

Suggested rule for Phase 05 calibration: evidence of repeated independent success requires three successful unmodeled attempts on distinct items across two or more dates. Modeled responses can support practice without advancing that signal. Replay and assistive input alone do not count as modeled help. Failed items can suggest a different item or easier example. Empty history selects an entry activity. Missing access, data, or stable fallback yields a clear empty state. Tests cover repeats, replay, help, empty catalogs, timezone boundaries, concurrent opens, versions, per-child isolation and deterministic ordering.

## Runtime and proof

One bounded web container and existing PostgreSQL. Store versioned media on an approved durable Teka-only volume initially, with DB metadata and verified consistent backups. Precompute derivatives and serve same-origin with HTTP range support for audio. Maintain small DB pools and indexed catalog/session paths. Benchmark the web container with a proposed ceiling of 512 MiB and 0.75 CPU drawn from the branch configuration, subject to confirmed live budget and FootRDC baseline. Build and transform assets off the VPS. Require staging baselines for resident memory, CPU, DB connections, disk, and public latency before assigning production limits. No new service class is needed for the pilot.

## Calendar and curriculum contracts

| Entity | Versioned references and lifecycle |
| --- | --- |
| Curriculum standards | Source digest, effective period, objective anchor, age band and evidence scope. |
| Annual scope and sequence | One sequence per grade and standards version, with prerequisite edges and ordered milestones. |
| Monthly distribution | Sequence and relative month, objective stages, independent-practice inventory and coverage gaps. |
| Lesson, template, bank and media | Independent immutable versions reusable across academic years, with validated reference and review manifests. |
| Daily plan definition | Ordered activity alternatives, immutable lesson versions, estimated duration, grade applicability and coverage roles. |
| Calendar and date assignment | Versioned holiday and vacation profile, household-local date, grade and plan revision. Each eligible grade/date has one recommendation baseline. |
| Child recommendation | Authorized child, local date, compatible assignment, policy, optional revision variant and rationale. |
| Historical evidence | Actual item, lesson, curriculum and template versions, assistance and scope. Keep the assignment/recommendation revision when applicable. |

Register grade records and capabilities as data. Activation, age-band applicability and lesson selection resolve through the catalogue. Guard external legacy PS/GS contracts at the compatibility boundary. Calendar changes switch a versioned assignment set transactionally and preserve started sessions, historical views and existing lesson bytes. [Calendar specification](TEKA_EDU_V2_DRC_LEARNING_CALENDAR_SPEC.md)
