# Phase 07-B: architecture report and technical debt register (2026-12-08)

Scope (order §9): resolve B1 and B2, review Q-5…Q-7 and fix confirmed defects with new editions, no major rewrite.
Everything is local. Nothing was deployed, pushed, migrated, published to production or activated.
Reviews: fresh-context AI reviews of the application changes and of the B1/B2 tools (`REVIEW-07B-APP.md`,
`REVIEW-07B-OPS.md`). An AI review is not human approval.

## 1. What changed in the architecture

### 1.1 One family experience, decided on the server per request

- `src/server/pages/family-mode.ts`: `decideFamilyMode(tx, householdId)` returns `v2` only when `canUseV2()` and
  the household passes the V2 entry gates (admitted + read gate). It is request-scoped (React `cache`); the V2
  module is imported dynamically only when V2 is usable, so a V1-only server never loads it.
- `loadFamilyContext` / `loadAccountShell` set the mode. `AppShell` reads it: V2 families get the V2 navigation
  (Qui joue ? · Calendrier · Progression · Mes enfants · Mon foyer · Mon compte); V1 families keep the V1 navigation.
- V1 family pages redirect V2 families to their V2 equivalents (`/app` → `/app/pilote`, `/app/aujourdhui`,
  `/app/calendrier`, `/app/enfants/[id]`, `/app/enfants/[id]/progression`). Non-V2 users see no change.
- New V2 pages: `/app/pilote/calendrier`, `/app/pilote/progression` (`src/server/pages/v2-family.ts` picks the
  child among the displayed household's readable active children; `?enfant=` cannot reach another household).
- One clock: every V2 page uses `pilotClock` (fixture day in the local test build, household civil day in a
  canonical release). The root cause of the owner's « dates incohérentes » was the V1 pages (real Kinshasa date,
  V1 publications) being the default entry.

### 1.2 Shared design system (Phase 01 identity)

- `src/app/styles/oka-tokens.css` is the single source of the Oka tokens; `phase01.css` now references them (same
  values). `src/app/styles/oka-theme.css` remaps the shared components (cards, buttons, sidebar, tab bar, forms)
  only on pages that render a V2 family shell (`.app[data-family="v2"]`, per household) or a V2 child screen, and on
  every page of the local fixture build (`html[data-theme="oka"]`, set only when `canUseV2Foundations()`). V1
  households, public visitors and staff of a release deployment keep the V1 look (review MAJOR-1; verified with a
  V2-off instance). No new palette.

### 1.3 Staff (§10)

- `/pedagogie/pilote/tableau` (read-only): lessons per month and class against the school calendar, the media
  inventory and its release eligibility, the open human gates. Same access as `/pedagogie/pilote`
  (`withEditorialPage` + `pilotPageState`); no new grant, no write, no child or household data. Verified: a parent
  gets 403. Households/children administration stays as it was (no new privileges were introduced).

### 1.4 B1: media and database backup (resolved locally)

`scripts/v2/media-backup/teka_media_backup.py` (+ `docs/v2-phase07b/ops/MEDIA-BACKUP.md`): encrypted (age),
content-addressed backup of **every** media root plus the database dump; `verify` (shallow/deep), `restore`,
`compare`. Rule MH-2: historical roots are append-only and all must be backed up (a deleted or changed old root is
refused, exit 3, nothing written). Local rehearsal (67 steps, exit 0): restore byte-identical (`diff -r`), row counts
identical, 321/321 editions resolve; damage detected; removing a historical root makes 63 editions unresolvable,
which shows why all roots are kept. Production installation, first production backup and restore drill: **not done**
(owner authorization; gate G in `docs/v2-phase05b/ops/apply-rollback.md`).

### 1.5 B2: reproducible production lesson-package builder (resolved locally)

`scripts/v2/package-builder/` (`build`, `verify`, `install`, `ledger`): October–January built twice from commit
`ed2f167` give byte-identical packages; the November correction chain (8 corrections, closed policy) is reproduced
exactly; loading through the real release path into a disposable database gives 260 editions, 8 superseded, and a
second publication changes nothing. September is not supported (separate validator, baseline pilot lessons).

### 1.6 Content corrections Q-5…Q-7 (new editions)

- Q-5: the real-sound specification for `ms0119-2` now matches the prompt (docs; no recording exists).
- Q-6: `ms0120-3` intro no longer points at a missing picture or primes the answer (example 6 → 5; choices 4/1/3).
- Q-7: `2027-01-07/MS` title « Vacances : les syllabes des mots » and intro « Certains noms… ».
- The two changed intro clips are new media versions (`@2`, O-3 respected), synthesized with the same pinned voice
  (not listened to). January `media-root-v2` (0 O-3 conflicts, carries v1) was installed append-only in the preview
  store; corrections published through the correction tool (`closed` policy): MS 2027-01-07 and 2027-01-20 are now
  version 2, version 1 superseded. 318 visible editions remain (106 dates per class).

### 1.7 Audio preparation pipeline (§7)

`tools/audio-prep/` separates canonical text, narration plan, context rules (« plus », numbers, liaisons, letter
names), phoneme overrides, normalization, pauses, real-sound slots, voice profiles and output with provenance
(append-only store, byte-reproducible renders). Piper capabilities verified by running them
(`docs/v2-phase07b/audio/PIPER-CAPABILITIES.md`); findings per owner comment in `FINDINGS.md`. No lesson audio was
regenerated.

## 2. Technical debt register

> Status updated in Phase 07-B.1: see [`../v2-phase07b1/DEBT-REGISTER.md`](../v2-phase07b1/DEBT-REGISTER.md).

| Id | Debt | Impact | Proposed resolution | Priority |
|---|---|---|---|---|
| TD-1 | V1 `child_enrollment.level` allows only PS/GS; a V2 MS child stores a V1 placeholder `PS` (never shown; V2 sidecar is authoritative) | Confusing for anyone reading V1 data; V1 screens would show PS if V2 were turned off for that family | Migration that adds MS to the V1 check, or retire the V1 level for V2 families; decide with the legacy migration plan | Medium |
| TD-2 | The editorial draft check validates media against the **first** listed fixture manifest only (`loadPilotMediaIndex` default `store[0]`) | A correction pinned to a newer root is refused until that root is listed first (worked around in 07-B by listing January v2 first) | Check against the edition's own approved manifest, or every served manifest; with a test | Medium |
| TD-3 | The family view cannot see a superseded edition's resume policy (`edition_event` is staff-only), so an in-progress run on a « closed » edition is still offered as « Reprendre » once | The child loses one answer and sees a (now child-friendly) message, then plays the corrected version | Expose a `resumable` flag through a reviewed, narrowly-scoped read (view or SECURITY DEFINER helper) in a migration, with RLS tests | Medium |
| TD-4 | Fixture/release media stores accept at most 16 manifests; one per month plus one per correction exceeds it within a school year | Publications (including corrections) refused fail-closed after the 16th | Owner decision before the 17th: raise the cap with a tested bound, or consolidate roots (MH-2 compliant) | High before production |
| TD-5 | Lesson audio is WAV | Bandwidth on parents' phones | Decide the delivery format (architecture item M2) before the first production publication | High before production |
| TD-6 | After a class change, `lesson_attempt` RLS hides the attempts of the closed enrollment; Progression shows the current class only | Parents may think history was lost | Say it on the page, or a read-only history of closed enrollments | Low |
| TD-7 | `/bienvenue` (before a household exists) still uses the V1 navigation | Brief inconsistency; every link redirects correctly | Neutral navigation when no household exists | Low |
| TD-8 | `docs/v2-phase06/sound-registry/*` still hold the old Q-5 spec and old `ms0107-2` intro | Registry out of date for 2 rows | Rerun the registry tool | Low |
| TD-9 | Playwright's bundled Firefox does not launch on this macOS; Firefox coverage is the stock-Firefox BiDi probe (no axe, screenshots, audio) | Thinner Firefox evidence | Run the full suite on a Linux runner or a newer bundled Firefox | Low |
| TD-10 | A database restored under another name reads its purpose seal as `closed` (fails safe) | Restore drills under another name need re-sealing | Document; exercise the production path (same name, seal-aware tool) in the drill | Low |
| TD-11 | The pilot e2e suites are pinned to the Phase 03 day 2026-09-03; the Phase 04 spec needs an expected-past file for later days | Narrow day coverage in e2e (other days are covered by the month probes) | Parameterize the day and derive expectations from published evidence | Low |
| TD-13 | Calendar/Progression pages do not catch a `pilotChildView` refusal (review NOTE-6) | A 500 page in an unlikely race (child archived mid-request) | Catch and show the « not available » state | Low |
| TD-14 | `decideFamilyMode` runs the pilot clock and gate queries on every family page in a release deployment (NOTE-8) | Extra queries per page for every household | Measure in the capacity probe; cache per request already in place | Medium before production |
| TD-15 | e2e suite does not cover the new calendar/progression pages, V1→V2 redirects, `?enfant`/`?foyer` isolation, AddChild V2, corrected-run message (NOTE-10) | Covered only by the 07-B walkthrough and isolation scripts | Add specs to `tests/e2e-pilot` | Medium |
| TD-12 | Packages carry only media used by their lessons (January: 1,138 of 1,211) | Unused re-bound media never reach production (intended); inventories must not assume otherwise | Document in the release checklist | Note |

Not debt but recorded: the test-day selector and the « MODE TEST » banner live in the local preview gateway
(`teka_edu-owner-preview/gateway.mjs`), a separate process outside the application; the production build has
neither. The application only honours `TEKA_V2_PILOT_FIXTURE_DAY` in fixture mode (`TEKA_ENV` test/ci).
