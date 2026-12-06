# Teka Edu V2 — Guide de relecture humaine (G5)

Pour la propriétaire et les relectrices et relecteurs qualifiés. Mis à jour le 6 décembre 2026 par Claude Code.
Aucune de ces étapes ne peut être faite par un agent : l’application et les outils préparent, des personnes décident.

## Où relire

- **Page de relecture (hors ligne, sur l’ordinateur de travail)** :
  `http://127.0.0.1:4391/phase05c/consolidated-review.html` (septembre et médias 05-B).
- **Page de décembre** (même serveur) : `http://127.0.0.1:4391/december/index.html` — onglets Leçons PS/MS/GS (la bonne
  réponse est encadrée en vert), Nouvelles images (81), Écoute PS/MS/GS (900 enregistrements distincts). Décisions
  gardées dans le navigateur par empreinte, puis bouton « Exporter ». Reconstruction :
  `docs/v2-december/tools/build-december-review.py`.
- Les décisions sont enregistrées **par empreinte SHA-256** du fichier exact. Une décision déjà prise sur un fichier
  inchangé est reprise automatiquement : **ne relisez pas** un média déjà accepté dont l’empreinte n’a pas changé.
  Un fichier régénéré a une nouvelle empreinte et doit être relu.
- Exportez vos décisions (bouton « Exporter ») après chaque séance et envoyez le fichier JSON à la propriétaire.

## Ordre de priorité

| # | Quoi | Qui | Combien | Pourquoi d’abord |
| --- | --- | --- | --- | --- |
| 1 | **Leçons de septembre corrigées** (22 éditions version 2) | Enseignant·e de maternelle (cycle 1) | 22 leçons | Elles conditionnent le pilote ; la grille est à la fin de ce guide |
| 2 | **Médias de production communs** (Oka, tutoriel souris, sons de l’interface) | Propriétaire + écoute | quelques dizaines | Vus par chaque enfant, chaque jour |
| 3 | **Écoute du français** des 46 nouveaux enregistrements 05-B, puis des enregistrements de décembre | Personne francophone qualifiée, casque **et** haut-parleurs d’ordinateur | voir la page | Prononciation, liaisons, élisions, accords, débit adapté à l’âge |
| 4 | **Illustrations** (6 de 05-B, puis le lot de décembre `DEC-ILLUS-01`) | Propriétaire + enseignant·e | 6 + lot de décembre | Ressemblance avec le style du jardin d’Oka, lisibilité, aucun indice de réponse |
| 5 | **Tests enfant supervisés** PS, MS, GS | Un adulte responsable par enfant, consentement des parents | au moins 1 enfant par niveau, idéalement 3 | Compréhension réelle des consignes, durée, plaisir |
| 6 | **Tests sur appareils réels** | Propriétaire ou testeur | ordinateur portable + une tablette | `docs/v2-phase05/browser-device-checklist.md` |
| 7 | **Contenu de décembre** (66 leçons) | Enseignant·e, puis écoute | par semaine (5 lots) | Après septembre ; commencer par les leçons signalées « à relire en premier » |

## Écoute du français : quoi vérifier

Pour chaque enregistrement : la phrase entendue est **exactement** la phrase affichée ; prononciation standard ;
liaisons obligatoires présentes, liaisons interdites absentes (ex. pas de [z] dans « tu sais | utiliser ») ;
élisions (« l’arrosoir ») ; accords et genres ; nombres bien lus ; débit assez lent en PS ; pauses naturelles ;
pas de coupure au début ni à la fin. Décision : **Accepter**, **À refaire** (avec une note précise : le mot, ce qui
ne va pas), ou **Refuser**. Les voix sont synthétiques (Piper) : les imitations de bruits (« miaou ») sont dites par
la voix, ce ne sont pas de vrais sons.

## Relecture éducative : la grille

1. Aucune image ni aucun mot de la démonstration n’est la réponse d’une question de la même leçon.
2. Chaque indice de la consigne est nécessaire (si on en retire un, au moins deux images restent possibles).
3. La bonne réponse change de place et ne suit pas l’ordre où les choses sont nommées.
4. Le français est naturel, correct, adapté à l’âge ; la consigne tient en une idée.
5. Les images correspondent à leur description, sans élément qui distrait ou qui donne la réponse.
6. L’objectif annoncé est vraiment travaillé ; ce qui se fait avec l’adulte (pratique guidée) n’est pas « noté ».

Décision par leçon : **garder**, **réviser** (dire quoi), **rejeter**. Nom, rôle et date obligatoires.

## Test enfant supervisé (par niveau)

Un adulte s’assoit à côté de l’enfant, **n’aide pas** sauf si l’enfant le demande, et note : l’enfant comprend-il
la consigne sans aide ? combien de temps dure la leçon ? l’enfant veut-il continuer ? où hésite-t-il ? Aucune
donnée personnelle, pas de photo du visage. Utilisez des comptes fictifs de test. Arrêtez si l’enfant est fatigué.

## Ce qui n’est jamais fait ici

Aucune publication, aucune activation en production. Les droits (voix, images, Oka) sont traités à part
(`docs/v2-december/RIGHTS-ASSESSMENT.md`) par la propriétaire.

## Nouvelle page unifiée (2026-12-06)

Page recommandée : <http://127.0.0.1:4391/relecture/index.html> — septembre et décembre ensemble, chaque fichier une
seule fois, files par priorité, mois, niveau, catégorie et statut, progression, import/export. Les décisions déjà prises
dans cette page de décembre et dans la page consolidée sont reprises. Mode d’emploi : `docs/v2-phase06/REVIEW-HUB.md`.
