# User journeys

> Proposed, not owner-approved. Every journey below is clickable in the Direction A prototype. Demonstration "today" = Monday 2026-10-26 (fictional). The real date 2026-10-25 is a Sunday, which is excluded.

Seed data (fictional, cloned into the session state on first load or reset): **DEMO-PS** has an entry date of 2026-10-19, 2 progress records (a lesson done on 2026-10-21, a lesson paused on 2026-10-22 after 2 of 4 activities) and 3 observations (2 from lessons, 1 spontaneous). **DEMO-GS** has no entry date and no history. Separately, there are **5 illustrative excerpt templates** on **5 dates**: PS 21, 22 and 26 October; GS 22 and 26 October. Only the two 26 October templates are fully detailed (A4 sheet, illustrations). Every other date shows "Pas encore rédigée".

## J1 · Tonight's lesson (main path)

1. `Aujourd'hui`: the hero shows the title, one goal sentence, a flexible ~45 min (PS: 13 guided min, max 15), « 4 éléments à préparer » with their names (3 grands cubes, un livre ou un doudou, un espace dégagé, un verre d'eau) and the primary action **Préparer la séance**, all inside the first viewport at 360×800 to 1440×900. The "Extrait illustratif" label sits under the button; the illustration follows.
2. `Séance`: goals in French (English in a collapsed `lang=en` block), a flexible plan with no timer, a materials checklist, preparation (5 min), safety and "posez l'écran". Primary action: **Commencer la séance**.
3. `Activité 1…4`: steps, "À dire en français" (Vous dites / L'enfant / Vous reprenez), illustration when useful, simpler/harder variants, and an observation cue when relevant. Sticky actions in two rows: Précédent · **Activité suivante**, then Passer cette activité · Terminer maintenant. Also Pause and Poser l'écran.
4. `Observation`: completion choice (terminée / une partie / à terminer un autre jour), activities done, then one compact observation: three selects (notion, compréhension du français, expression en français), all **Non observé** by default; help and note in a disclosure; a second possible observation collapsed. **Enregistrer** is always reachable; saving with nothing observed is fine.
5. `Bilan`: scheduled date, actual date, parts done and observations, plus "une séance terminée ne prouve pas une compétence acquise". The dashboard then shows "Séance faite aujourd'hui… Une séance par jour suffit".

## J2 · Pause, leave, resume

From any activity: **Pause** → the paused panel ("Rien n'est perdu"). Reloading the page restores it, because the state is in one namespaced `sessionStorage` key. **Reprendre** returns to the same activity. Choosing "À terminer un autre jour" at the end keeps the lesson paused. The dashboard then offers it under "À reprendre, si vous le souhaitez", replacing (never adding to) that day's lesson.

## J3 · Earlier lesson instead of today's (catch-up, no debt)

1. Switch to **Grande section** → `Calendrier` → select **jeudi 22 octobre**.
2. The day panel lists separate facets: Date (eligible) · Contenu (exemple disponible) · Entrée de l'enfant (non définie) · Participation (pas commencée) · Revisites.
3. **Faire cette séance aujourd'hui, à la place** → the overview shows a banner: the scheduled date stays the 22nd and the actual date is recorded separately, with **Retour au calendrier** available.
4. After completion, the bilan shows "Date prévue: jeudi 22 octobre · Date réelle: lundi 26 octobre · À la place de: la séance du lundi 26 octobre (qui reste disponible)".
5. Starting today's lesson afterwards opens the one-session-per-day dialog ("Garder pour un autre jour"). No stacking, no backlog count.

Codex repeated this journey after the completion-form redesign, with a partial save: the record keeps planned 22 Oct, actual 26 Oct (demo), instead of 26 Oct, 1 activity and 0 observations (`evidence/codex/final/final-gs-catchup-record-390.jpg`).

## J4 · Excluded and special dates

| Date | What the parent sees | Start action |
|---|---|---|
| Saturday 2026-10-24 | "Week-end : pas de séance prévue" | none |
| Friday 2026-12-25 | "Jour férié légal en RDC" + rule (ordonnance n° 23-042) | none |
| Saturday 2027-01-16 | "Week-end et jour férié légal en RDC" + Sunday 17th observed on Saturday | none |
| Wednesday 2026-12-23 | Eligible, "pendant les vacances scolaires, Teka continue" | only if content were available |
| Monday 2027-01-18 | Eligible (no automatic Monday shift) | only if content were available |

Reasons are shown in the selected-day panel (and in each day button's accessible name), not in hover-only tooltips.

## J5 · Child profiles

`Profils` (or the top switcher): two cards, each with its own entry date (optional; a fictional date can be set or cleared, and dates outside the school year are rejected with an inline error), English-support step, and isolated history. Switching child keeps the current page and announces the change. GS shows empty states everywhere history would appear.

## J6 · Programme and progress

- `Programme annuel`: 5 Teka windows (P4/P5 marked as consolidation and review) and 11 months. Each month shows its eligible dates, themes, introductions grouped by domain, and consolidation days. The "Domaines et objectifs" view has domain chips, search and (GS) objectives vs. inherited preparations. The official source and Teka id stay in a collapsed "Source officielle".
- `Progrès`: per-objective cards with the latest observation (concept track + text; French comprehension; French production; help; where), an immutable history, "À observer prochainement" (plan cues, optional) and "Ce que la maison prépare seulement" (context-limited objectives).
- **Observation spontanée** at any date: the objective selector lists every target by its own approved label (EVAR notions grouped under their EVAR objective: PS 7, GS 9 distinct). The form validates the objective and date, requires at least one observed dimension, and blocks "Démontré" for a language objective answered only in English/mixed or non-verbally. The "Démontré" option is disabled for context-limited objectives (e.g. aquatic). It uses the same compact dimension selects as the end of a lesson.

## J7 · Resources and printing

`Ressources` filters: Tout, Séances validées (an empty state explains that no month is validated yet), Fiches A4, Illustrations, Conseils aux parents, Audio (future resource; an optional browser-voice try-out labelled "non vérifiée"). `Fiche A4` is a paper preview scaled to the screen. **Imprimer** produces one black-and-white A4 page with no navigation. The sheet repeats the printer-free alternative, shows the timing on paper (PS: 4 activités 22 min + ouverture 2 + jeu libre 10 + mouvement 5 + repos 5 + fin 1 = 45 min, dont 13 guidées; GS: 4 activités 34 min + ouverture 3 + mouvement 4 + transitions 4 = 45 min), and has an optional observation box with three separate rows: notion, compréhension du français, expression en français.

## J8 · Monthly review (administration simulation)

`Administration` → September 2026 (PS+GS, tab « Créneaux prévus (44) »: 44 planned slots from the approved calendar, **none authored**; two illustrative excerpts used for the review UI).
1. Résumé: scope, revision, a system-computed (simulated) fingerprint, the four QA gates, and a reviewer recommendation that is never treated as acceptance.
2. Révisions: r1 → r2 comparison (guided time 16 → 13 min, question wording, cube size).
3. Programme: alignment checks per excerpt (links = annual-plan row, 3–4 activities, 45 min, PS guided ≤ 15, printer-free variant).
4. Images: alt text, origin and quantity checks.
5. Décision: **request a correction** (where, type and a short non-blank text such as « Accent manquant »; creates a new revision in review) or **record the owner's acceptance** in their own words (« Oui » is enough), with the visibility scope. The owner never types a hash, and production stays "NON autorisée". **Simulating a new revision invalidates the acceptance** and returns the package to "En relecture". Each form has its own error summary. After each successful action, focus moves to that action's result, never to an older error from the other form (tested sequence: empty correction → valid acceptance → new revision → short correction). October stays "Pas commencé" until September is accepted, and even then it is written only on explicit instruction (no automatic generation).
