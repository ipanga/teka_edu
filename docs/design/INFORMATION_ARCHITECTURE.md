# Information architecture

> Proposed, not owner-approved. Routes are those implemented in the Direction A prototype (`prototypes/phase2/a/`, hash routes). A production app would use the same paths without `#`.

## Navigation model

| Level | Desktop (≥ 900 px) | Mobile (< 900 px) |
|---|---|---|
| Primary (4) | Slim left sidebar: **Aujourd'hui · Calendrier · Progrès · Ressources** | Bottom tab bar with the same 4 tabs |
| Secondary | Sidebar group "Plus": **Programme annuel**, **Profils des enfants** | "⋯" menu (dialog): Programme annuel, Profils, Administration, Index du prototype |
| Child context | Segmented switcher in the top bar (Petite section / Grande section) | The same switcher, with short labels (PS / GS) |
| Administration | Separate entry at the foot of the sidebar; its own shell and header | In the "⋯" menu; never a fifth tab |
| Lesson mode | Primary navigation stays in the sidebar; the child switcher becomes a fixed level label (« Petite section ») | Tab bar hidden; label shortened to « PS »/« GS »; a sticky two-row action bar (previous/next, then skip/end) |

On mobile, the annual programme highlights the **Calendrier** tab, because that is where it is reached from. Administration is deliberately absent from the parent tab bar. Codex checked the "⋯" dialog by keyboard: focus stays in the dialog and Escape returns it to « Plus de pages ».

## Route hierarchy

```
/aujourdhui                              Tableau de bord (default)
/profils                                 Choix et réglages des profils enfants
/seance/:niveau/:date                    Présentation et préparation        (niveau = ps|gs, date ISO)
/seance/:niveau/:date/activite/:n        Séance guidée, activité n (1-4)
/seance/:niveau/:date/observation        Fin de séance et observations
/seance/:niveau/:date/bilan              Bilan enregistré
/calendrier/:yyyy-mm[?jour=date]         Calendrier mensuel + détail du jour sélectionné
/programme[?vue=mois|objectifs][&mois=][&domaine=][&type=t|b][&q=]
/progres[?domaine=]                      Progrès qualitatifs
/progres/observation[?objectif=id]       Observation spontanée
/ressources[?type=tout|seances|printable|illustration|guide|audio][&q=]
/ressources/fiche/:id                    Aperçu A4 imprimable
/admin                                   Paquets mensuels + journal
/admin/paquet/:yyyy-mm[?onglet=resume|seances|revisions|programme|medias|decision]
```

Rules:
- A lesson's identity is `(level, date)` in the URL. It never changes when the lesson is done later. Opening a lesson route, or a level's A4 sheet, switches the selected child to that level.
- The calendar keeps the selected day in `?jour=`, so "Retour au calendrier" restores the scheduled date after a catch-up session.
- Filter and search changes update the URL with `replaceState` and keep keyboard focus. Page changes move focus to the page `h1`.
- QA-only variants (`?qa=long|chargement|erreur|vide`) are linked only from the prototype hub, never from parent flows.

## Page relationships

```
Aujourd'hui ──► Séance (préparation) ──► Activité 1..4 ──► Observation ──► Bilan
     │               ▲                       │ pause / poser l'écran / passer / terminer
     │               │                       ▼
     ├──► À reprendre (earlier lesson in pause) ─┘
     ├──► Calendrier (week strip) ──► Jour ──► Séance antérieure « à la place » ──► … ──► Retour au calendrier (?jour=)
     ├──► Progrès ──► Observation spontanée
     └──► Programme annuel ◄── Calendrier (« Voir ce mois dans le programme »)
Ressources ──► Fiche A4 ──► Séance
Administration ──► Paquet ──► Résumé · Créneaux prévus (44) · Révisions · Programme · Images · Décision
```

## Labels (French, plain, no technical terms)

| Concept | Label used | Avoided |
|---|---|---|
| Today's dated lesson | Séance du jour | leçon n°, slot |
| Earlier lesson done today | Faire cette séance aujourd'hui, à la place | rattrapage obligatoire, retard |
| Paused lesson | À reprendre, si vous le souhaitez | incomplet, en échec |
| Observation scale | Non observé · Pas encore vu · En cours · Démontré | note, score, % |
| Context-limited objective | Préparation à la maison seulement | validé, acquis |
| Not-yet-authored content | Pas encore rédigée : le contenu de ce mois n'est pas validé | indisponible (unexplained) |
| Internal ids | Hidden behind "Source officielle" or "Détails pour les curieux" | shown by default |
