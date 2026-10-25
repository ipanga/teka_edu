# Page specifications (Direction A, 11 required screens)

> Proposed, not owner-approved. Each spec lists its purpose, content, primary action, states and evidence. Screens: `evidence/self/screens/<id>_<width>x<height>.png` (fixed-viewport captures); full-page companions at 390×844 in `evidence/self/screens-full/`. Codex's independent captures of the final layouts: `evidence/codex/final/` ([index](evidence/codex/README.md)).

| # | Screen | Route | Primary action |
|---|---|---|---|
| A01 | Tableau de bord | `/aujourdhui` | Préparer la séance / Reprendre |
| A02 | Profils des enfants | `/profils` | Suivre ce profil |
| A03 | Présentation et préparation | `/seance/:n/:date` | Commencer la séance |
| A04 | Séance guidée | `…/activite/:n` | Activité suivante |
| A05 | Fin de séance et observations | `…/observation` | Enregistrer |
| A06 | Calendrier mensuel | `/calendrier/:mois` | Préparer / faire à la place (only when content exists) |
| A07 | Programme annuel | `/programme` | – (browse) |
| A08 | Progrès | `/progres` | Noter une observation spontanée |
| A09 | Ressources | `/ressources` | Aperçu A4 (per item) |
| A10 | Administration et validation mensuelle | `/admin/paquet/2026-09` | Enregistrer l'acceptation (simulation) |
| A11 | Fiche A4 | `/ressources/fiche/:id` | Imprimer |

## A01 Tableau de bord
**Shows (task first):** the selected child (switcher) and a plain « Aujourd'hui » heading (the demonstration date appears once, in the prototype strip). The hero card is: level + « séance du jour », the title, **one concise goal sentence**, the duration (**PS: ~45 min souples · 13 min guidées, 10–15 au plus**; GS: ~45 min · 3–4 activités), « **N éléments à préparer** · prep minutes » with the **named materials as chips** (PS: 3 grands cubes · Un livre ou un doudou · Un espace dégagé · Un verre d'eau), **one primary button** (Préparer la séance / Reprendre la séance), and the « Extrait illustratif » label. The family illustration comes **after** the task on phones (whole 3:2, never cropped) and sits beside it from 640 px. Below: "À reprendre" (paused earlier lesson, explicitly optional), the week strip linking to the calendar, the full materials card with notes, recent qualitative observations and the programme card. The detailed budget bar lives on the preparation page.
**Measured guard:** the primary button and the last material chip are inside the first viewport, above the tab bar, for PS and GS at 360×800, 390×844, 768×1024 and 1440×900 (`qa-results.json › dashboard_fold`). Codex measured the same independently (PS action bottoms 687.34 / 626.78 / 592.89 / 650.39 px; GS 723.34 / 639.53 / 641.64 / 699.14 px). The long-French stress title (~130 characters) is the exception: it wraps without horizontal overflow at 320–390 CSS px, but the action then needs vertical scrolling. This is recorded, not asserted, and typography is not shrunk or truncated to hide it.
**States:** normal · resumed (paused today) · done today · other lesson used today (no second session) · loading · error · long French title · GS empty observations.

## A02 Profils
Two cards: id (DEMO-PS/GS), level and approximate age, an optional entry date (validated to the school year; can be cleared; "Non définie — rien n'est compté avant"), English-support step (chosen after observation), and an isolated history count. A privacy notice: no full name, photo or birthdate.

## A03 Présentation et préparation
A back link (Aujourd'hui or Calendrier, depending on `?depuis`), a **catch-up banner** for earlier dates, the level tag + scheduled date, the "Extrait illustratif" label, title, child sentence, meta row, and the primary button. Main column: goals (+ collapsed English help, `lang=en`), flexible plan (bar + list with kind pills, "Aucun minuteur"), links to the programme (role + French objective; ids in a disclosure). Side column: GS readiness check (when present), the materials checklist (persisted, polite count), preparation steps, safety notice, "posez l'écran" card with the printer-free alternative and the optional A4 link.
**States:** not started · in progress ("Reprendre à l'activité n") · done ("Refaire en revisite") · no content for the date (explanation, no start) · long title.

## A04 Séance guidée
Top: back to preparation (pausing), a 4-step stepper, **Pause**, **Poser l'écran**. Body: "Activité n sur 4 · avec vous/jeu libre · environ N min" (no countdown), title, aim, an optional ritual note, numbered steps, "À dire en français" dialogue cards, a tip, "Ensuite" (free play, movement or rest that follows). Side: illustration (only when it serves the activity), an observation cue if this activity carries a priority, simpler/harder variants, English help. A sticky action bar, in DOM order = visual order: row 1 Précédent · **Activité suivante** / Terminer et noter; row 2 Passer cette activité · Terminer maintenant (confirm dialog). On phones the two rows measure **107 px** at 360×800 and 390×844 (all targets 44 px; at 320 px a third row makes 151 px, without overflow); on wide screens they share one line. The lesson header shows the level (« Petite section », « PS » on phones), not the technical DEMO-PS code; every header control stays inside the viewport at 320/360/390.
**States:** active · paused (also after reload) · screen-away (full-screen modal) · already recorded (link to the bilan or a revisit).

## A05 Fin de séance et observations
Short by design: an error summary (when present) → completion (3 choices, required: terminée / une partie / à terminer un autre jour) → activities done (checkboxes, pre-filled) → one « Ce que vous avez vu (facultatif) » card. The first observation is open and compact: role, objective, what to watch, and **three labelled selects** (La notion · Compréhension du français · Expression en français), each defaulting to **Non observé**. « Aide reçue et note » is a disclosure. Any further observation is collapsed by default (opened automatically if it holds an error or a draft). **Enregistrer** (44 px) / Plus tard sit in a compact sticky bar (61 px on phones) that is reachable without scrolling and does not hide focused fields. Saving with no observation is the normal path; completion never creates an observation.
**Measured:** 1 851 px document height at 390×844 (was 3 956 px).
**Validation:** completion missing; "partial" with no activity; "Démontré" on a language objective without a French answer. The spontaneous-observation form (A08) uses the same dimension component.

## A06 Calendrier mensuel
A toolbar (previous/next, month select, "Aujourd'hui"), month facts (eligible count, "séances validées : aucune pour l'instant", number of demo examples), a 7-column grid (narrower weekends), a legend, and a selected-day panel with facets, an optional plan disclosure (theme, consolidation, planned objectives: "pas une séance rédigée") and actions. **Start actions appear only for eligible dates with available content.** Excluded dates show reasons and no action. All 11 months (2026-09 → 2027-07), all 305 dates.

## A07 Programme annuel
Sub-nav "Mois par mois / Domaines et objectifs". Five Teka windows (P4/P5 labelled consolidation/review, "not official terms"). Month accordion: eligible dates, introductions, themes, consolidation days, introductions grouped by the six domains + EVAR, and a link to the calendar. The objectives view has domain chips, search, a GS type select (objectives vs inherited preparations), 30 items per page + "Afficher plus", flags (context-limited, collective dimension), planning line, and source disclosure. Every item's title is the approved `objective_fr`; EVAR notions also show their broader « Objectif EVAR » as a context line (so PS shows 7 and GS 9 distinct EVAR notions, not repeated headings).
**States:** loading (lazy data) · error · empty search.

## A08 Progrès
Header + "Noter une observation spontanée". Three principle cards (fait ≠ acquis; notion et français séparés; « Démontré » s'observe: only dated observations show it). Domain filter, then cards per objective with the latest observation and immutable history. "À observer prochainement" (plan cues, not obligations). "Ce que la maison prépare seulement" (context-limited + count of collective objectives).
**States:** PS with history · GS empty · loading.

## A09 Ressources
Type chips + search. Cards: thumbnail (illustration, object, or icon), type tag, title, text, action. Illustration cards carry a parent-meaningful note (« Scène illustrée · personnages fictifs »); creator, prompts and hashes are in the admin Images tab, the prototype hub and `assets/manifest.json`. "Séances validées" is empty by design, with an explanation. Audio: a future resource + an optional browser-voice try-out labelled experimental/non vérifiée.

## A10 Administration et validation mensuelle (simulation)
A dark header bar with "Simulation — aucune action réelle" and a return to the parent space. The package page shows its state flow (draft → in review → changes requested → ready → accepted → visible locally; production = separate authorisation) and tabs: Résumé (scope 44 slots, revision, simulated system fingerprint, 4 QA gates, recommendation ≠ acceptance), **Créneaux prévus (44)** (44 planned slots from the approved plan, all "Non rédigée": planned, not 44 written lessons; level filter), Révisions (history + before/after diff), Programme (alignment checks), Images (alt, origin, quantity check), Décision (correction form: where, type and a non-blank text, so « Accent manquant » is valid; acceptance form with the owner's own words (3+ characters, « Oui » works) + visibility scope; acceptance record bound to the presented revision; a new revision invalidates it). Each form has its own error summary (`err-sum-corr`, `err-sum-acc`). After a successful action, focus goes to its outcome (acceptance record heading, « Demandes envoyées », or the new-revision notice); an earlier, unrelated error summary is cleared, never re-focused. The package list shows October/November blocked; there is no generation button.

## A11 Fiche A4
A back link, title, intro, **Imprimer** + "Voir la séance", the printer-free alternative, and a paper preview (a real 210 mm layout scaled to fit). Opening a level's sheet selects that child, as lesson routes do. See the A4 spec in `DESIGN_SYSTEM.md`. The sheet has three observation rows (notion, compréhension du français, expression en français) and one timing line that adds up to 45 min. Evidence: `evidence/self/print/*.pdf` (1 page each) and their Poppler rasters; Codex's independent rasters in `evidence/codex/final/final-print-{ps,gs}.png`.
