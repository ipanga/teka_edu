# Phase 07-D — guide de test et vos décisions

Tout est **local** : rien n'est déployé, publié, migré en production ni poussé. V2 reste désactivée en production.
Aucun agent n'a écouté les sons : les validations d'écoute, pédagogiques (éducateur), de droits (G4), sur appareils
réels et votre acceptation restent ouvertes. La fenêtre de surveillance G6 n'est pas disponible avant le
**12 décembre 2026, 15 h 40 UTC**.

## 1. Où tester
- **Application** : http://localhost:4500 — **panneau de test** : http://localhost:4500/__test (changer la date
  simulée : un clic, aucune manipulation technique ; tous les écrans suivent la même date).
  - Parent fictif : `parent.exemple@exemple.test` (Amani PS, Bisi MS, Kito GS), mot de passe `JardinOka-2027-test`.
  - Superadmin fictif : `admin.demo@exemple.test` (même mot de passe + code du panneau de test).
  - Éditeur fictif : `editeur.demo@exemple.test`.
- **Écoute (avant / après)** : http://127.0.0.1:4397/ — **activités complètes** : http://127.0.0.1:4397/activites.html
- **Corrections de septembre et ps1202-3** : http://127.0.0.1:4397/septembre/

Vos données, vos décisions d'écoute précédentes et le jour simulé que vous avez choisi sont conservés.

## 2. Redémarrer après un redémarrage du Mac
1. Double-cliquez sur
   `/Users/Apple/Documents/AppDev/Flutter/teka_edu-owner-preview/demarrer-teka.command`
   (dans le Finder : Documents › AppDev › Flutter › teka_edu-owner-preview).
2. Attendez « Tout est prêt » (une à deux minutes) : la base de données, la boîte e-mail de test (Docker Desktop est
   ouvert automatiquement), l'application et la page d'écoute sont relancées ; le navigateur s'ouvre sur l'application.

Si macOS refuse d'ouvrir le fichier : clic droit › Ouvrir. Le raccourci qui était sur le Bureau n'y est plus ; je peux le
remettre si vous le souhaitez.

## 3. Ce qui a changé et que vous pouvez essayer
- **Son interrompu** : si un son ne se charge pas, le lecteur réessaie seul (2 fois), puis affiche « Réessayer le son »,
  « Passer sans évaluer » et, **pour l'adulte**, la consigne écrite à lire à voix haute. Une réponse donnée sans
  avoir pu entendre la consigne n'est **jamais** comptée comme évaluée.
- **Inscription d'une nouvelle famille V2** : la page d'accueil après inscription montre désormais le menu V2.
- **Lisibilité et accessibilité** : boutons et liens d'au moins 44 px, tableaux Superadmin utilisables au clavier,
  libellés simplifiés (ex. « Année scolaire 2026-2027 (calendrier scolaire de la RDC) »).
- **Reprise d'une leçon corrigée ou fermée** : testée automatiquement dans le navigateur.

## 4. Vos décisions

### A. Audio (page d'écoute)
1. **14 activités complètes corrigées** (5 PS, 4 MS, 5 GS) : écoutez « Avant » / « Corrigé 07-D » et décidez par fichier,
   puis exportez. Vos décisions précédentes sont déjà affichées (« Déjà décidé ») et ne sont pas redemandées.
2. **« en plus » / « de plus »** : l'usage varie ; le projet a choisi [ply] (sans s). Confirmez ou demandez [plys].
   (« plus de » = [plys], que vous avez accepté, reste inchangé.)
3. **Sons de phonèmes /s/, /ʃ/, /m/** (GS 1203-3) : ce sont encore des sons **synthétiques de test**. Pour la version
   finale : enregistrement d'une personne (liste et modèle de consentement prêts, aucun consentement à ce jour), ou
   autre choix.
4. **Sons d'animaux** : vos choix sont enregistrés (chat c3, poule c1, poussin c1, coq c2). Nouveaux candidats chien
   (chien-d2, licence CC BY 2.5 ; chien-d3, CC BY-SA 4.0). Toujours **aucun son libre** de chèvre ni de serpent :
   une liste de téléchargement manuel (sites qui demandent une vérification « anti-robot ») et un script d'import sont
   prêts. Attention : coq c2 et chien-d3 imposent la mention de l'auteur et le partage à l'identique (décision de droits G4).
5. **Format de diffusion** : votre 2ᵉ test aveugle n'a entendu **aucune différence**. Prochaine étape proposée : une
   écoute sur téléphone réel avant de choisir. Aucun format n'est adopté.

### B. Lecteur (choix par défaut, modifiables)
6. Une leçon dont **toutes** les activités ont été passées faute de son **ne compte pas comme terminée** et reste proposée ;
   si au moins une activité a été évaluée, elle compte, avec la mention « dont N non évaluée(s) ». D'accord ?
7. Son **coupé volontairement** par l'adulte (bouton muet) : les réponses restent évaluées. D'accord ?

### C. Contenu (page « septembre »)
8. **46 corrections de formulation de septembre** (Phase 05-B) : 16 corrigent un défaut documenté (proposées à
   l'adoption) ; 30 demandent d'abord une décision de principe (consignes pour l'adulte, raison non documentée).
   Adopter = nouvelle édition + nouvelle écoute ; A1 et A2 touchent les leçons du 3 septembre (édition 3). Rapport :
   `docs/v2-phase07d/content/RAPPROCHEMENT-SEPTEMBRE.md`.
9. **ps1202-3** : comparez « édition précédente » et « édition corrigée (non approuvée) » ; relecture éducateur nécessaire.
10. **Leçons du 3 septembre, édition 2** : sources revérifiées (0 écart). *Décidé en 07-D.1 (2026-12-09) : acceptées par le
    propriétaire comme base technique seulement (ni pédagogie, ni médias, ni droits) ; voir `docs/v2-phase07d1/content/README.md`.*
11. **54 fichiers audio de septembre non utilisés** : conservés et classés (46 + 8), rien n'est supprimé. Aucune décision
    requise tant que vous ne voulez pas les retirer.

### D. Interface (propositions, non réalisées)
12. Contraste des puces sélectionnées dans **V1** (production actuelle) : corriger ou non.
13. Calendrier V2 sur téléphone (cases de 39 px), menu Superadmin repliable sur téléphone, « Petite section » vs
    « Petite Section », liste de sessions longue dans « Mon compte » : lesquelles voulez-vous ?

### E. Sécurité, exploitation (rien n'a été fait en production)
14. Les décisions 11 à 17 du guide 07-C restent ouvertes
    (`docs/v2-phase07c/GUIDE-PROPRIETAIRE-07C.md` : TOTP par publication, journal d'audit, révocation, console 0030,
    migrations de production, sauvegarde hors site OVH, partition par année scolaire).
15. **Capacité** : aucun changement recommandé ; SportRDC ne peut pas être réduit sur les preuves actuelles. À revoir
    avec la fenêtre G6 (`docs/v2-phase07d/CAPACITY-NOTE.md`). Toute modification du VPS demande votre autorisation.
