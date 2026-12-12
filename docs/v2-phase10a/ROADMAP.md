# Teka Edu V2: roadmap after the first private production activation (prepared 2026-12-12, Phase 10-A)

Nothing in this file is authorized by being written. Each production step needs the owner's specific authorization.
Each content phase needs the owner's authorization of that phase (`TEKA_EDU_V2_MONTHLY_CONTENT_PRODUCTION_WORKFLOW.md`).

## Now: Phase 10-A (stabilization; authorized 2026-12-12)

| # | Workstream | Output | Production step (needs the owner) |
|---|---|---|---|
| 1 | Family-use corrections | `ISSUE-REGISTER.md` | per correction |
| 2 | R50 / R51 | capture record (owner Grafana exports, not before 2026-12-12T15:40Z) + R51 proposal | none (decision only) |
| 3 | Backups | `BACKUP-ARCHITECTURE.md`, `BACKUP-INSTALL.md` | timer + off-site + nightly install |
| 4 | TD-85 | `TD-85.md` | install of the corrected recovery tool where used |
| 5 | Sept–Jan content | `CONTENT-ELIGIBILITY.md`, `NEXT-PACKAGE.md` | signed publication per package |
| 6 | Learning schedule | `PROGRAMME-EXTENSION.md` | per that document |

## Before any second household (wider activation, stage 2)
R50 captured and reviewed + R51 decided; media backup automated with an off-site copy; Teka in nightly coverage; TD-85
installed; human gates for the published content (educator validation, media-rights declaration) and the supervised
child test recorded by the people concerned; `STAGED-ROLLOUT.md` stage 2 criteria.

## Content calendar 2026–2027 (Cycle 1, PS / MS / GS; Kinshasa default policy)

Eligible dates per grade (`TEKA_EDU_V2_DRC_LEARNING_CALENDAR_SPEC.md`): Sep 22, Oct 22, Nov 21, Dec 22, Jan 19
(Sept–Jan = 106 × 3 = **318 lessons, developed**); Feb 20, Mar 23, Apr 21, May 20, Jun 21, Jul 1–2 2
(Feb–Jul = 107 × 3 = **321 lessons, not started**).

| Order | Package | State | Gate |
|---|---|---|---|
| 1 | Sept 1–11 pilot (24) | **published 2026-12-12** | human gates open |
| 2 | Rest of September | prepared in 10-A (`NEXT-PACKAGE.md`) | signed publication |
| 3–6 | October, November, December, January | developed; audio corrections + package per month | signed publication per month |
| 7 | February (60) | **not started**: bulk authoring needs the owner's separate authorization | content-phase authorization |
| 8–12 | March, April, May, June, July 1–2 (261) | not started | one authorization per month |

### February–June themes (from `TEKA_EDU_V2_CYCLE1_ANNUAL_CURRICULUM_PLAN.md`, unchanged)
- **PS:** Feb symbols/letters of the name, gestures, direct length · Mar two-event chronology, materials/tools, a shared rule · Apr plants, senses/hygiene, scene/audience · May first/last vocabulary, syllable rhythm, boundaries/help · Jun quantity transfer, familiar route, image composition.
- **MS:** Feb letters, capital/print, dictation, life stages · Mar syllable operations, retelling, equal sharing · Apr week/duration, routes, construction · May invariant unit, balance, hygiene, consent · Jun story causes, communication.
- **GS:** Feb sound–letter relations, cursive copying, encoding · Mar grouped collections, balances, viewpoints/plans · Apr material properties, calendar/duration, performance · May growing motifs, phoneme manipulation, consent · Jun categories/environment, explanation, revision.

### Production method per month (unchanged, reusable)
- Reusable activity templates: the 4 additive kinds plus the existing ones.
- Le jardin d'Oka art direction: reuse first. Missing art goes to batch briefs for Codex/ChatGPT and the month is `WAITING_FOR_ILLUSTRATIONS`; never placeholders in a release.
- Local free French TTS with automated QA, policy 2.5; no listening queues.
- Minimal parent preparation.
- Desktop-first, with mobile and tablet checks in WebKit and Chromium.
- Signed package, then publication.

Primary or secondary content is out of scope.

## Engineering backlog (non-blocking, ordered)
1. Programme extension (10-A, `PROGRAMME-EXTENSION.md`). It must ship before the pilot window is exhausted.
2. Production smoke check of pause / resume / replay, from the owner's use.
3. Monitoring: Teka-specific HTTP latency/error series (LogQL/histogram never observed, TD-60).
4. Remaining entries of `docs/v2-phase09a/DEBT-REGISTER.md`.
