# Teka Edu V2 Phase 00 audit and consolidated review

**2026-12-02 · PASS WITH BLOCKERS.** Phase 00 specifications and the Phase 01 Claude Code handoff are complete. The standalone fixture prototype can be authorized separately. The deployed source/schema baseline and an authoritative clean runtime test run are required before connected implementation. Restore and VPS capacity evidence remain release gates.

The product owner has superseded the guide-first direction and suspended new daily guide authoring. Teka Edu V2 is accepted only when a parent can select their child and immediately start original illustrated, French audio-guided play. This audit changed documentation only.

## Current repository and public baseline

| Verified evidence | Finding |
| --- | --- |
| `git status --porcelain=v1 --branch`, `git worktree list --porcelain`, `git log` | Checkout `codex/phase4-september-2026-content` at `f03bd9c6458e51291c7b0bbdf2332f9565fb166b`, print pagination after the September draft. Eight tracked legacy files were modified and seven untracked entries were present before this audit. Git listed 25 worktree records, 21 marked prunable. Treat the current tree as shared and use a clean isolated branch/worktree for Phase 01. |
| Cached refs, `git ls-tree`, `git show` | Cached default `origin/HEAD` at `67ca24e`, release `origin/release/ovh-production` at `17d3b78`, readiness `1991c13` and integrated launch candidate `46b9e7d`. Branch contents diverge. None of these identities proves the running image. |
| Public browser observation | Homepage loaded and presented PS/GS with parent-led, predominantly off-screen sessions, family privacy, independent child tracking and monthly lessons. Public scope verifies the product positioning. Authenticated feature behavior and live infrastructure require separate operator evidence. [Teka Edu](https://edu.tootiye.com/) |
| `package.json`, `next.config.ts`, `src/app`, `src/shared/contracts` | Next App Router/React/TypeScript, Zod contracts, Drizzle and PostgreSQL. Family pages and REST-style API v1 use shared services. Standalone Next runtime, prebuilt images and centralized headers. Current checkout pins Next 16.4.3 and Better Auth 1.7.13. Verify the chosen release lockfile and its dependency advisories in the authoritative environment. |
| `src/server/auth`, `src/server/mfa`, `src/server/actor`, `src/server/authz/policy.ts`, `src/proxy.ts`, `src/server/db/context.ts` | Better Auth, verified adult roles, staff MFA controls, adult/session transaction rechecks, cookie/CSP controls and DB request context already exist. Maintain least privilege and existing tests. Static inspection identifies capabilities. The QA gate proves runtime behavior. |
| `src/server/db/schema` and `src/server/db/migrations` | Checked-out migration series 0000–0022 includes auth grants, FORCE RLS, child/enrollment/grants, invitations, MFA, curriculum, learning events and observations, outbox and editorial. Release refs include 0023 production purpose. Child grades are hard-constrained to PS/GS. The adult/family model can be the foundation. Replace fixed grade constraints additively after lineage reconciliation. |
| `src/components/learning`, `src/server/services/learning.ts`, `src/shared/contracts/lesson.ts`, `src/server/db/schema/learning.ts`, `content/monthly/2026-09` | Guide and parent checklist are the normal V1 learning routes. September has 22 PS and 22 GS draft JSON guides. Session events and day binding track completion/skips and optional observations. Reuse authorization, idempotency and historical pinning patterns. Replace rendering, action contracts, date-bound catalog and child evidence semantics. |
| `src/app/admin/[[...path]]/page.tsx`, `src/server/authz/policy.ts`, `src/server/editorial`, `src/server/db/schema/editorial.ts` | Admin is a gated shell in inspected refs. Editorial has package review, roles, findings, owner attestations, versioning/actions and a restricted image workflow. Confirm actual role/provisioning in staging. Build V2 content entities, workflow and access for the new CMS. |
| `docs/architecture/API_FIRST_AND_PWA_STRATEGY.md`, `src/app`, `public` | PWA design exists in docs. Checked source has no web app manifest or service worker found. Existing icon is favicon/shell artwork. Add reviewed install and cache boundaries in V2. |
| `Dockerfile`, `compose.yaml`, `.github/workflows/quality.yml` | Current branch ships a standalone non-root container and a local stack with separate bootstrap/migrator and loopback-bound DB/Mailpit/app. CI uses pinned tools and ephemeral DB/mail services, concurrency cancellation and a 75-minute job ceiling. Current push filters are legacy patterns and PRs are included. Release ref also defines candidate and approval workflows. Preserve gates and take measured CI timing before reducing jobs. |
| `origin/release/ovh-production:deploy/ovh/` | Actual branch files include production Compose, separate migrator, runbook, release/rollback code, DB role/HBA provisioning and backup/restore and recovery scripts. The production Compose defines 512 MiB/0.75 CPU and non-root read-only runtime. These are definition values. Current capacity, actual backups, restore freshness and active recovery lane remain unverified. |
| `docs/architecture`, `docs/phase4`, `docs/DEVELOPMENT_WORKFLOW.md` | Existing conventions place phase audit reports at repository root and detailed evidence under docs subfolders. This delivery uses the nine requested root Markdown filenames. Remote refs and old reports are corroboration. Current checks are stated explicitly. |

## Public UX references

Reviewed all four catalogue or landing pages using public content and sample game descriptions. Used desktop browser render to inspect the PS catalogue and P’tits Génies landing visual hierarchy. Runtime game play, audibility and measurable child engagement were outside this reference evidence and are required on Teka’s own prototype.

| Reference evidence | Application to Teka Edu |
| --- | --- |
| LogicielEducatif PS groups illustrated games by level/domain and offers keyword search. The desktop page has prominent headings and a dense navigation/ad area. The colour-game description pairs sounds with words, supports heard prompts and reports mascot feedback. [PS catalogue](https://www.logicieleducatif.fr/niveau/ps) · [Colour game](https://www.logicieleducatif.fr/jeu/apprendre-les-couleurs) | Move grade filtering into the parent’s child profile. Put one play action and a small illustrated choice set first. Use audio labels, visible replay and neutral mascot feedback. |
| LogicielEducatif MS repeats the grade/domain navigation, with memory, grid placement, sequencing, puzzles, sorting and quantity comparison. [MS catalogue](https://www.logicieleducatif.fr/niveau/ms) | Keep grade activation independent of mechanics. A shared renderer can support intermediate configurations once MS is authorized. |
| LogicielEducatif GS includes letters and syllables. The syllable game description presents three illustrated words, replayable prompts, optional initial-syllable focus and adjustable length. [GS catalogue](https://www.logicieleducatif.fr/niveau/gs) · [Syllable game](https://www.logicieleducatif.fr/jeu/detecte-les-syllabes-dans-les-mots) | Use short configurable item banks, explicit word and target audio and distinct receptive tasks. Use original examples, illustrations and sounds. |
| P’tits Génies uses large illustrated character and brand elements, visible star/badge controls and themed collections. Its maths collection groups small topics into numbers, quantities, first calculations and games. It describes videos, stars and printable extensions. [Landing](https://ptits-genies.com/) · [Maths collection](https://ptits-genies.com/univers/maths) | Use thematic discovery, compact objectives and an original mascot. Deliver each objective through local narration and play with a simple completion state. Measure whether children identify the primary action and replay without adult explanation. |

## Verification and limitations

- Focused `npm run test:unit -- --reporter=dot` with seven named files (policy-and-http, curriculum, children, learning, lesson-rules, editorial and phase3e-canonical) passed **246/246**.
- Full `npm run test:unit` on installed dependencies returned **32/38 files passed**, **661 tests passed**, **7 failed**, **132 skipped**, and **10 unhandled errors**. Local Node v22.22.2/npm 10.9.7 differs from the declared Node ≥24.22.1 <25 and npm ≥11. The Resend dependency was absent in local `node_modules`. Loopback sockets returned `EPERM`. These results are insufficient to establish a failing application regression or a green baseline.
- Reviewed Vitest units, PostgreSQL integrations and Playwright family, editorial, rehearsal, axe and privacy suites. Docker daemon access was denied by sandbox. No Postgres integration, authenticated application E2E or restore rehearsal ran in Phase 00. No production secrets, account or host access was used.

## Recommendation, blockers and sequence

Retain the modular Next.js/PostgreSQL runtime, adult identity, household/child isolation, deploy and test foundations after reconciliation. Reuse curriculum provenance, authorization, auditable publishing, and versioning patterns. Build a V2 player, immutable content catalog and question banks, versioned recommendations, new parent summaries and a CMS. Prioritize PS and GS evidence anchored to the 2026–2027 consolidated Cycle 1 programme. Design the six pilot mechanics once and require real audio and illustrations before testing with the owner's children.

| ID | Risk/open item and ownership | Gate |
| --- | --- | --- |
| B1 | Local branches diverge. Owner/operator supplies active image/SHA, migration journal, config/capability summary and release lineage. Codex reconciles and records the integration base. | Before Phase 02 changes to auth, schemas or routes. Phase 01 stays local and isolated. |
| B2 | Environment baseline is partial. Claude Code runs a clean lockfile installation on the required Node/npm and records full unit/integration/E2E evidence using disposable infrastructure. Codex reviews independently. | Before accepting connected development baseline. |
| B3 | Candidate media voices, Teka design and item validity are unapproved. Claude Code supplies real clips and original art, and owner designates language/pedagogy reviewers. | Phase 01 design/playback and Phase 04 content sign-off. |
| B4 | Shared-host capacity, backup freshness and restore compatibility are unverified. Operator certifies limits, compares FootRDC baseline, rehearses rollback and measures RPO/RTO with a coherent media/DB backup. | Phase 08/09 release gate. |
| B5 | Actual child usability and a full approved skill/items coverage set are open. Owner coordinates physical pilot with their children. Codex reviews observed friction and fixes before scale. | Phase 04 gate, before large-scale content. |

Proceed by owner-authorized phases from prototype to audited foundations, six engines, playable pilot, progression, CMS, expansion, staging and explicitly approved release. Phase 00 permits documentation and planning. The owner remains the authority on later irreversible operations, spending and production.

## Specifications and handoff

1. [Product requirements](TEKA_EDU_V2_PRODUCT_REQUIREMENTS.md)
2. [Target architecture](TEKA_EDU_V2_TARGET_ARCHITECTURE.md)
3. [Curriculum mapping](TEKA_EDU_V2_CURRICULUM_MAPPING.md)
4. [Legacy migration plan](TEKA_EDU_V2_LEGACY_MIGRATION_PLAN.md)
5. [Media asset strategy](TEKA_EDU_V2_MEDIA_ASSET_STRATEGY.md)
6. [Implementation roadmap](TEKA_EDU_V2_IMPLEMENTATION_ROADMAP.md)
7. [QA/QC acceptance criteria](TEKA_EDU_V2_QAQC_ACCEPTANCE_CRITERIA.md)
8. [Ready-to-use Phase 01 Claude Code prompt](TEKA_EDU_V2_PHASE_01_CLAUDE_CODE_PROMPT.md)

## Subsequent scope decision

The 2026-12-03 completion brief expands the planned integrated release to PS, MS and GS. The audit observations above describe the Phase 00 checkout and the standalone Phase 01 prototype retains PS/GS. The [updated roadmap](TEKA_EDU_V2_IMPLEMENTATION_ROADMAP.md) and [annual curriculum distribution](TEKA_EDU_V2_CYCLE1_ANNUAL_CURRICULUM_PLAN.md) control future scope.
