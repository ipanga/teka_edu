# Phase 08 : ce qui vous revient (guide court)

**Réponse actuelle : PAS ENCORE (NO-GO).**

La base technique est solide en local, mais plusieurs portes sont encore ouvertes :
- des décisions humaines ;
- le mode de publication ;
- les sauvegardes réelles ;
- la surveillance de 14 jours, disponible après le 12 décembre, 15 h 40 UTC.

Rien n'a été fait en production. Février n'est pas commencé.

## 1. Le contrôle audio automatique (http://127.0.0.1:4398/controle.html)

Ouvrez-le avec « Démarrer Teka (test) ».

Résultat honnête sur 4 726 fichiers :

| Statut | Fichiers |
|---|---|
| Passés automatiquement | 936 |
| Défauts sûrs | 48 |
| À écouter | 3 742 |

- L'outil ne réduit l'écoute que d'environ 20 %.
- Il repère bien les coupures, la saturation, les mots manquants ou répétés, les silences et les nombres faux.
- Il ne sait **pas** juger de façon fiable :
  - « plus » ;
  - les liaisons ;
  - le débit ;
  - la longueur des voyelles.

  Tout fichier qui en contient vous est donc envoyé.
- « Passé automatiquement » n'est jamais une validation humaine.

**À décider :** approuvez-vous la règle proposée ?

| Statut | Règle proposée |
|---|---|
| Défaut sûr | Corriger (nouvelle version) ou exclure la leçon |
| À écouter | Écoute humaine, activités sonores d'abord |
| Passé automatiquement | Accepté pour le pilote seulement si un échantillon de 326 fichiers (29 par groupe) ne montre aucun défaut |
| Sons d'animaux, phonèmes isolés | Toujours écoutés |

## 2. Décisions prioritaires (dans l'ordre)

1. **Mode de publication** (`readiness/RELEASE-MODE-PROPOSAL.md`).
   - Aujourd'hui, aucune nouvelle version de l'application ne peut être déployée après la première publication.
   - Une option signée est recommandée ; elle demande votre signature et des réglages que vous seul pouvez faire.
2. **Les 318 leçons** (`/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase08/readiness/lessons-318-SUMMARY.md`).
   - 291 à inclure, après les validations humaines.
   - 11 à remplacer par les corrections.
   - **16 à exclure**, faute de vrai son : phonèmes, paires de mots, instrument, animaux sans enregistrement réel.
     Acceptez-vous ces exclusions ?
3. **Droits (G4).** Le questionnaire est dans `docs/v2-phase06/QUESTIONNAIRE-DROITS.md`. Il faut aussi le texte de la page
   de crédits.
4. **Personnes à nommer :**
   - une éducatrice qualifiée ;
   - une personne francophone native pour l'écoute ;
   - une personne pour revérifier le calendrier scolaire.
5. **Pilote.**
   - Jusqu'à 5 foyers : lesquels, quelle date de début.
   - Faut-il ouvrir les leçons passées de septembre à décembre ?
   - Tests supervisés avec des enfants ; test sur un vrai téléphone et sur Safari.
6. **Sauvegardes.** Décisions OVH pour la copie hors site, puis un essai réel de restauration.
7. **Temps de démarrage (R44).**
   - La première activité s'affiche en 0,4 s.
   - Les réponses d'écoute s'ouvrent après la consigne (environ 4,7 s), par conception.
   - Acceptez-vous de compter ainsi ?

## 3. Ensuite, en production (seulement avec votre autorisation, étape par étape)

Le détail est dans `readiness/ROLLOUT-PLAN.md`.

1. Sauvegarde de la base.
2. Migration 0024→0031.
3. Déploiement avec V2 désactivée.
4. Publication signée du calendrier et des leçons acceptées.
5. Invitation d'au plus 5 foyers, puis activation.
6. Surveillance.
7. Votre revue avant tout élargissement.

Le retour arrière vers V1 est prouvé en local.
