# Phase 07-A: visual and usability audit (owner preview)

Date: 2026-12-08. Auditor: Claude Code (AI). **This is an automated, AI-led audit of real screens. It is not human
acceptance, not a supervised child test, and not educator review.** Audio was played by the browser but not listened to.

- App: the owner preview, `http://localhost:4500` (real Next.js standalone build, real backend, isolated database
  `teka_test_p07a_owner`, 318 lessons Sep–Jan, fictional accounts). Build of `claude/v2-phase07a-owner-testing`.
- Engine: Brave Browser (Chromium) via Playwright, headless. Sizes: desktop 1440×900 (and 1366×768 for fit checks),
  tablet 820×1180 (touch), phone 390×844 (touch, mobile).
- Screenshots (all paths absolute):
  `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07a-ux-audit/`
  - `shots-public/`: landing, sign-in and sign-up pages (3 sizes)
  - `shots-1/`: family, staff and editorial pages, desktop and tablet (the phone set in it hit the sign-in rate limit; use `shots-4`)
  - `shots-2/`: brand-new parent through the UI (A1–A9) and the child player states for Bisi (B1–B9), **before** the fixes
  - `shots-3-after/`: the same brand-new parent journey **after** fix UX-B1
  - `shots-4/`: family pages at all 3 sizes (after the gateway stopped showing the dev-only strip)
  - `play-progress/`: 170 screenshots of the automated player (wrong answer, then right) over 6 school days × 3 grades
- Scripts: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-owner-preview/audit/` (`capture.cjs`, `flow2.cjs`, `flow3.cjs`, `measure.cjs`).

Severity: **BLOCKER** (a parent or child cannot complete the main journey), **MAJOR** (completes it with confusion,
wrong information or a likely abandonment), **MINOR** (friction or polish), **NOTE** (observation or opportunity).

## Fixed in this phase (before/after)

| ID | Sev. | Screen | Finding | Fix | Evidence |
|---|---|---|---|---|---|
| UX-B1 | BLOCKER | Jardin: child home of a **new** child | A child created through « Ajouter un enfant » (V1 level only, no V2 enrollment) landed on « Bonjour Zola ! Il n'y a pas de jeu aujourd'hui » on a school day. The lessons existed; the child simply had no V2 class yet, and no run could be stored without it (`family.ts` `placementOf`). The way out (« Pour les parents » → « Niveau pilote » → « Enregistrer le niveau pilote ») was hidden and worded in jargon. | Such a child now opens the parent screen directly on « Classe de l'enfant »: one choice (Petite / Moyenne / Grande section), one button « Confirmer la classe », then the games appear. Plain wording, no « pilote ». V2-enrolled children are unchanged. Commits 5af5a0b, 2ab9e9b. | before `shots-2/desktop-08-A8-accueil-enfant.png`, `shots-2/desktop-09-A9-pour-les-parents.png`; after `shots-3-after/desktop-08-A8-accueil-enfant.png`; confirmation works `shots-2/desktop-C2-ecran-de-jeu-apres.png` |
| V-1 | MAJOR (preview only) | Child player, all sizes | Oka's bubble and « Réessayer » ran 33 px below the fold at 1440×900, 1366×768 and 390×844. | Cause: the dev-only strip « Version locale de test… » (`LocalStrip`, never rendered in production). The preview gateway now hides it and its own banner carries the notice. Re-measured: page height = viewport at all 3 sizes. No app change. | before `shots-2/desktop-14-B5-mauvaise-reponse.png`; measure output in this doc § Method |
| V-3 | MINOR | « Ajouter un enfant » (V1 form) | The level marker inside each choice was drawn as a second box with a second radio circle, overlapping the label. | `globals.css`: `.choice span` → `.choice > span` (commit a7eec67). | before `shots-4/phone-24-ajouter-enfant.png`; after `shots-5-after/phone-24-ajouter-enfant.png` |

## Open findings (proposed, need owner decision or later work)

| ID | Sev. | Screen | Finding | Recommended fix | Screenshot |
|---|---|---|---|---|---|
| UX-1 | MAJOR | After sign-in (`/app`, `/app/aujourdhui`) | **Two parent worlds.** The parent lands in the V1 « Espace famille » (dark-green style, real date 8 Dec 2026, « Leçon en préparation », disabled « Commencer la séance »). The jardin d'Oka with all the V2 lessons is reached only through a small « Pilote V2 (démonstration) » link. | One entry: after sign-in, « Qui joue aujourd'hui ? » (jardin) as the home; V1 pages kept only for account, household and children. Needs an owner decision (it touches the V1 shell). | `shots-1/desktop-10-apres-connexion.png`, `shots-1/desktop-12-aujourdhui.png` |
| UX-2 | MAJOR | « Progression » (V1) | Shows 0 sessions although the children played 6 V2 days. The parent report does not read V2 progress. | Show V2 lesson completions (per child, per month, per domain, no score, matching the existing « no comparison » rules). Medium effort, needs a design decision. | `shots-1/desktop-22-progression-MS.png`, `shots-4/phone-22-progression-PS.png` |
| UX-3 | MAJOR | « Ajouter un enfant », child cards | V1 only knows PS and GS. MS children show as « Petite Section » in V1 cards (Bisi). | Short term (done): the class is confirmed in the jardin (UX-B1). Proper fix: add MS to the V1 level contract or retire the V1 level in favour of the V2 enrollment. Needs owner decision (contract + migration). | `shots-1/desktop-13-enfants.png`, `shots-4/phone-24-ajouter-enfant.png` |
| UX-4 | MAJOR | Library (jardin), phone | One very long page grouped by domain: 43,174 px on phone (PS), 11,717 px on desktop (MS). No month filter, no « this week » view. Same as architecture finding M3. | Default to the current month (or the last 2 weeks) with a month selector; keep the domain grouping inside. | `shots-4/phone-21-bibliotheque-PS.png`, `shots-1/desktop-21-bibliotheque-MS.png` |
| UX-5 | MINOR | Jardin parent screen | « Journée pilote fixe… Données de démonstration : rien de ce qui est fait ici ne modifie… » is accurate for the test but confusing for a parent. | Remove from the parent-facing release build; keep only in test mode. | `shots-3-after/desktop-08-A8-accueil-enfant.png` |
| UX-6 | MINOR | Child player, wrong answer | Feedback bubble « On essaie encore / Pas encore. Dans cette file, compte depuis le fanion… / Touche la file où… » is three sentences for a 4-year-old; the audio says it, but the bubble is long. | Keep the spoken hint; show only the first short line in the bubble for PS/MS. Pedagogical decision for the educator. | `shots-2/desktop-14-B5-mauvaise-reponse.png` |
| UX-7 | MINOR | Child player, phone | `order_sequence` cards are narrow: labels break word by word; on some days targets are under the fold. `sort_by_group` targets below the fold on phone. | Phone layout: 2 columns of cards, targets fixed under the cards; test with real touch. | `play-progress/` (phone) |
| UX-8 | MINOR | Child player, desktop `listen_and_choose` | Large empty band above the cards (cards vertically off-centre). | Centre the stage vertically. | `shots-2/desktop-13-*` |
| UX-9 | NOTE | Completion screen | Static Oka card; the parent note panel can be clipped. Opportunity for a gentle celebration: an Oka sticker collected per finished lesson (no score, no streak, no leaderboard), respecting reduced motion. | Proposal only; needs owner/educator approval and illustrations (WAITING_FOR_ILLUSTRATIONS if new art). | `play-progress/` (completion shots) |
| UX-10 | MINOR | Editorial (`/pedagogie/pilote`) | Raw JSON draft field; labels run together (« Clé de leçonVersion attendue1 »); dense list. Usable by a technical editor only. | Label spacing (CSS) now; a form editor later (not before monthly production resumes). | `shots-1/desktop-42-pedagogie-pilote.png` |
| UX-11 | MINOR | Admin (`/admin`) | « Espace en préparation »: no function. After MFA sign-in staff land on `/app/compte`. | Decide the admin scope (accounts, toggles, publication log) before production. | `shots-1/desktop-45-admin.png` |
| UX-12 | MINOR | Public pages | « Petite et Grande Section » (no MS), « Environ 45 minutes », V1 style. | Update the copy once the owner decides the offer (PS/MS/GS, session length). | `shots-public/` |
| UX-13 | NOTE | Child home | « Bonjour Bisi ! Je suis Oka. Touche le gros bouton vert… » is clear; one primary action; large targets; the « En cours : activité 1 sur 3 » badge correctly shows resume. Matches the approved Phase 01 identity. | none | `shots-2/desktop-18-B9-accueil-lecon-en-cours.png`, `shots-4/phone-20-enfant-PS.png` |
| UX-14 | NOTE | Pause, reload, resume | Pause overlay (Oka, « Reprendre » / « Quitter le jeu ») is clear; after a reload the lesson resumes at the same activity. | none | `shots-2/desktop-16-B7-pause.png`, `shots-2/desktop-17-B8-apres-rechargement.png` |
| UX-15 | NOTE | Child chooser | « Qui joue aujourd'hui ? » with large animal avatars works on tablet and phone; each child's progress stays separate (verified earlier by household-isolation tests and here by 3 children with different days). | none | `shots-4/tablet-16-pilote.png` |

## Not covered (honest limits)

- No human listened to audio; no supervised child or device session; no real touch device (touch was emulated).
- Not exercised in this pass: audio-failure recovery (« son » retry) on a real broken network, the full editorial
  publish workflow by hand, Safari/WebKit and Firefox (covered by earlier probes, not re-run on this build).
- Accessibility: names and focus were checked in earlier phases; no new WCAG audit was run here.

## Method

- `measure.cjs` after the gateway change: `1440x900 scrollH 900`, `1366x768 scrollH 768`, `390x844 scrollH 844`;
  lowest button « Réessayer » bottom 886 / 754 / 834 px (inside the viewport).
- The player flow (`flow2.cjs player`) leaves Bisi's 2027-01-20 lesson **in progress** on purpose (resume example).
