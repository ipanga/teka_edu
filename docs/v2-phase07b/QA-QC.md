# Phase 07-B: QA/QC report (2026-12-08)

Branch `claude/v2-phase07b-unified-experience` (worktree `/Users/Apple/.codex/worktrees/teka-v2-phase06/teka_edu`).
Preview build 8 = commit `4ecce1f` (final application tree).
Evidence root: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/` (abbreviated `EV/` below).
Everything is local, fictional data. Nothing deployed, pushed, migrated, published to production or activated.

**Technical verdict (Claude Code, owner directive 2026-12-06): PASS WITH BLOCKERS.** The P0 problems are fixed and
verified by automated checks and scripted walkthroughs. Blockers to any production use: the human gates G4, G5a–G5g,
G6, G9, G10, G11 (all open), the production steps of B1/B2 (install, first backup, restore drill: owner
authorization), and debt TD-4/TD-5/TD-14. The owner's acceptance of the application and the audio is the next gate.

## 1. Results by kind (kept separate)

### 1.1 Automated (deterministic, re-runnable)

| Check | Result | Evidence |
|---|---|---|
| Typecheck, lint | clean | run at c8e6eb8 and at f7a11a5 (`EV/phase07b-ops/checks-b39f7a5/exit`) |
| Unit suite | 1664/1664 (73 files) at b39f7a5; 1663/1663 at 5d2c91c | `EV/phase07b-ops/checks-b39f7a5/exit` |
| Integration suite (disposable `teka_ci*` DBs) | see § 1.1.1 | `EV/phase07b-qa/final/integration-final/` |
| e2e pilot + Phase 04 specs, Chromium and WebKit, builds 7 and 8 | 4 runs each, all exit 0 (16 tests), axe 0 violations | `EV/phase07b-qa/final/e2e-build8/*.exit` |
| Native Firefox 161 (BiDi probe), 2027-01-21, PS/MS/GS | passed, exit 0 (builds 7 and 8) | `EV/phase07b-qa/final/firefox-build8/` |
| V2 switched OFF (as production today), builds 7 and 8 | no Oka theme, V1 copy and navigation, `/app/pilote*` 404, staff tableau 403, no page error | `EV/phase07b-qa/final/v2-off-build8/` |
| Cross-household isolation (parent A asks for family Z's child/household, pages and API) | 404 or own children; Zola never shown | probe output in this report § 3 |
| Content: 318 visible editions, 106 dates per grade 2026-09-01 → 2027-01-29 | verified by query and staff dashboard | `EV/phase07b-ux/after-final/staff-tableau.png` |
| Corrections Q-6/Q-7 published as v2 (closed policy) | MS 2027-01-07, 2027-01-20 v2 visible, v1 superseded | `EV/phase07b-content/`, `EV/phase07b-qa/final/correction-resume/` |
| Corrected-run resume (2027-01-20, Bisi) | friendly message → Retour au jardin → Jouer starts v2 | `EV/phase07b-qa/final/correction-resume/*.png` |
| B1/B2 tools | Python 43 OK, builder 17/17, rehearsal 84/84 steps exit 0 | `EV/phase07b-ops/rehearsal-20261208T112044Z/` |
| Audio pipeline | 48/48 tests; listening site checksums | `EV/phase07b-audio/checks`, `SITE-SHA256SUMS` |

#### 1.1.1 Integration suite
- Run 1 (started at d115fb4, tree changed during the run): 919 passed, 28 skipped, 1 failed: `mail-outbox` "real
  local Mailpit inbox", because `MAILPIT_API` was not set (configuration, not a defect). Rerun of that file with the
  local Mailpit API: 37/37, exit 0. Database list unchanged before/after. (`EV/phase07b-qa/final/integration/`)
- Run 2 at 32380f9: 920 passed, 28 skipped, exit 0. Run 3 on the final tree 4ecce1f: **920 passed, 28 skipped, exit 0**; database list unchanged (`EV/phase07b-qa/final/integration-final2/`).

### 1.2 Scripted walkthroughs (automated browser, Brave; not a human judgement)
Ordinary sign-in, desktop 1280, tablet 820, phone 390; 15 steps each (public page, « Qui joue ? », each child's
garden and library, calendar and progress with sibling switching, Mes enfants, profile, sign-out). No horizontal
overflow, no page error, all steps reached. New family: sign-up → mail → household → « Ajouter mon premier enfant »
→ Moyenne section → plays. `EV/phase07b-ux/after-final/` (`*-log.json` per size).

### 1.3 AI reviews (fresh-context agents; not human approval)
- Application: `REVIEW-07B-APP.md` (no blocker; 1 MAJOR, 4 MINOR fixed).
- B1/B2: `REVIEW-07B-OPS.md` (4 MAJOR + minors fixed with regression tests).
- Second fresh-context review of the fixes: 1 MAJOR + 1 MINOR (app) and 1 MAJOR + 3 MINOR (backup) found and fixed (sections « Second … review » of both files). The backup round-2 fixes still need a third review before any production install.

### 1.4 Owner, educator, device, listening: **not done** (not claimable by an agent)
G10 owner tests, G5a educator review, G5b qualified French listening, G5e supervised child sessions, G5f real devices
(Safari on iPhone/iPad, screen readers) are open. WebKit in Playwright is not Apple Safari.

## 2. Before / after (owner P0 problems)

| Problem (07-A) | Before | After |
|---|---|---|
| No lessons in the normal parent area; V1 dashboard | `EV/phase07b-ux/before/02-apres-connexion.png`, `03-…aujourdhui…png` | `EV/phase07b-ux/after-final/desktop-02-qui-joue.png`, `desktop-03-enfant-Amani.png` |
| Bisi shown as PS | `before/05-…foyer…png` | `after-final/desktop-05-enfant-Bisi.png`, `desktop-14-modifier-Bisi.png` |
| Inconsistent dates | `before/04-…calendrier…png` (real date) | `after-final/desktop-09-calendrier.png` (simulated 14 Oct 2026 everywhere) |
| Unpublished lessons, disabled start | `before/03-…aujourdhui…png` | `after-final/desktop-04-bibliotheque-Amani.png`, `staff-tableau.png` |
| Phone/tablet | — | `after-final/phone-*.png`, `tablet-*.png` |

## 3. Isolation probe (build 7, preview, parent.exemple asking for the other family's child « Zola »)
`/app/pilote/calendrier?enfant=Z` and `/progression?enfant=Z`: 200 showing own children only; with `&foyer=` of
family Z: 404; `/app/pilote/Z`, `/bibliotheque`, `/app/enfants/Z/modifier`, `/app/pilote?foyer=Z`: 404;
API `/api/v2/pilot/children/Z`: 404. Zola's name appears on none of them.

## 4. Changes visible to V1 households (owner to accept explicitly; review MINOR-2)
Onboarding next step « Ajouter mon premier enfant »; a sign-out button on « Mon compte » on narrow screens; the
registration legal links wrapper (hydration fix). No data, permission or route change for V1.

## 5. Defects found and fixed in 07-B QA
Library card accessible-name mismatch (pre-existing, axe); no visible sign-out on phone/tablet; onboarding without
next step; RegisterForm hydration error #418 (pre-existing); adult error text shown to a child on a corrected run;
review MAJOR-1 theme scope, MINOR-3..5, `?mois`; second review MAJOR-B (calendar status after class change), MINOR-C. Open items: debt register in `ARCHITECTURE-AND-DEBT.md`.

Final visual pass in Brave (phone viewport 390×844, `EV/phase07b-ux/after-final/viewport/`): the tab bar is fixed at
the bottom (full-page captures draw it mid-page, a capture artefact). The preview gateway's « MODE TEST » banner
covered the tab bar labels on phones; the gateway (outside the application, preview only) now lifts it above the tab
bar under 900 px (backup of the previous gateway: `teka_edu-owner-preview/logs/gateway.mjs.bak-07b`).

## 6. Not verified
Apple Safari and real devices; screen readers; audio playback by ear (no automated check replaces listening);
caregiver (non-owner adult) walkthrough (no fixture account); production paths of B1/B2; load on production
(forbidden); the e2e suite does not cover the new calendar/progress pages (TD-15).
