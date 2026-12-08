# Phase 07-C — vos décisions (guide court)

Tout ce qui suit est **local** : rien n'est déployé, publié, migré en production ni poussé. V2 reste désactivée.
Les portes humaines G4 (droits), G5a–g, G6 (pas avant le 12 décembre 2026, 15 h 40 UTC), G9, G10 et G11 restent ouvertes.

## Où tester
- Aperçu famille et Superadmin : http://localhost:4500 (panneau de test : http://localhost:4500/__test). Le jour simulé
  est celui que vous avez choisi dans le panneau (actuellement le 3 septembre 2026) ; vos données sont conservées.
  - Parent fictif : `parent.exemple@exemple.test` (Amani PS, Bisi MS, Kito GS) — mot de passe `JardinOka-2027-test`.
  - Superadmin fictif : `admin.demo@exemple.test` (même mot de passe + code TOTP du panneau de test) → menu « Superadministration ».
  - Éditeur fictif : `editeur.demo@exemple.test` (n'a pas accès à la Superadministration : c'est voulu).
- Écoute : http://127.0.0.1:4397/ (décisions, test aveugle) et http://127.0.0.1:4397/activites.html (activités
  complètes PS, MS, GS, dans l'ordre où l'enfant les entend). L'export / import fonctionne comme avant.

## A. Audio (page d'écoute)
1. **Introduction PS (I-PS-INTRO)** : votre export du 8 décembre accepte **B** et refuse **A**. Confirmez que B est retenue.
2. **« plus de » [plys]** : écoutez le nouveau candidat **I-PS-POS-OQLF-07c**, ou dites que I-PS-POS-07b (déjà jugé
   correct, même phrase) suffit.
3. **Sons d'animaux réels** : 16 candidats sous licence libre (chat, poule, poussin, oiseau, coq, chien, chèvre).
   Choisissez-en un par animal. Pas de serpent, de chèvre seule ni de chien CC0 trouvés librement : si vous les voulez,
   la liste de téléchargement manuel (Freesound / Pixabay) et le script d'import sont prêts
   (`teka_edu-evidence/phase07c/audio/real-sounds/manual-download-list.json`).
4. **Format de diffusion** : votre premier test aveugle (un écouteur, haut-parleurs d'ordinateur) ne tranche pas.
   Faites le 2ᵉ tour aveugle sur la page et, si possible, une écoute sur téléphone avant toute décision.
5. **Narration corrigée 07-C** des activités complètes : à écouter (aucun agent n'écoute).
6. **Voix enregistrées (facultatif)** : liste et modèle de consentement prêts
   (`docs/v2-phase07c/audio/LISTE-ENREGISTREMENTS-ET-CONSENTEMENT.md`). Personne n'a consenti à ce jour.

## B. Contenu
7. **Leçons du 3 septembre 2026, édition 2** : la source d'origine n'a jamais été dans Git. Les fichiers ont été
   **reconstruits** (même transformation) et sont identiques octet pour octet à la base. Adopter ces fichiers comme
   sources officielles : oui / non.
8. **ps1202-3** : nouvelle introduction qui relie les tortues aux bananes. Relecture éducateur + écoute du clip
   nécessaires ; dites si elle doit être publiée dans l'aperçu (elle ne l'est pas).
9. **46 corrections de formulation de la Phase 05-B** (septembre) jamais adoptées : septembre garde l'ancienne
   formulation signalée par l'éducateur. Les adopter (nouvelles éditions, avec revue) ou les rejeter.
10. **Nouvelle classe** (votre décision 6, appliquée) : calendrier, bibliothèque et progression montrent seulement un
    repère neutre « fait dans une classe précédente » ; la vue du jour propose simplement la partie à neuf, sans ce
    repère. Confirmez que c'est ce que vous voulez.

## C. Sécurité et Superadministration
11. **Publication** : chaque publication ou retrait demande désormais son propre code TOTP (30 s minimum entre deux).
    Publier un mois entier devient long. Garder ainsi, ou demander une preuve « par lot » (plus faible).
12. **Journal d'audit** : lecture réservée au Superadmin avec MFA, chaque lecture est journalisée, 120 lectures
    / 10 min maximum, pas de nouveau code par lecture. D'accord ?
13. **Révocation** : un seul Superadmin avec un code peut révoquer tous les autres (sauf le dernier) ; pas de règle à
    deux personnes. Une preuve de code sert à une seule action sensible, quelle qu'elle soit, pendant 10 min (comme V1).
14. **Console Superadmin (migration 0030)** : l'adopter comme composant local ; faut-il un détail par foyer avec les
    prénoms des enfants (aujourd'hui : nombres seulement) ; les revues médias se font-elles dans la console ou dans
    l'espace pédagogie ; faut-il journaliser aussi les tentatives refusées ?

## D. Exploitation (rien n'a été fait en production)
15. **Étapes de production** (migrations 0024 à 0030, publication signée, activation) : chacune demande votre
    autorisation explicite.
16. **Sauvegarde hors site (OVH)** : coût de stockage faible mais non nul ; utilisateur S3 dédié sans droit de
    suppression ; aws CLI sur le serveur WEB (ou tirage par le serveur DB) ; rétention COMPLIANCE (irréversible
    400 jours) ou GOVERNANCE ; destinataire de chiffrement et copie hors ligne de la clé ; deux heartbeats Better
    Stack. Ensuite seulement : installation des unités et premier exercice de restauration.
17. **Partition par année scolaire** des manifestes : à décider avant la deuxième année.
