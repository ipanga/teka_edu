# Phase 09-A : guide du propriétaire

Rien n'est en production. La V1 fonctionne comme avant et la V2 reste désactivée. Aucun agent n'a écouté de son, et
aucune validation humaine (écoute, éducatrice, droits, appareils, autorisations) n'a été donnée à votre place.

## 1. Votre écoute du 10 décembre au soir

Vos exports de 22 h 07 et 22 h 16 (UTC) contiennent 1 883 « accepter ». **Seuls 22 ont été écoutés** : les 1 861
autres n'ont aucune lecture enregistrée et se suivent à environ 0,2 seconde d'intervalle. La cause est un défaut de
l'ancienne page : une touche maintenue enfoncée acceptait fichier après fichier.

Ces 1 861 décisions sont **gardées et attribuées**, mais elles **ne comptent pas** comme écoute. Elles apparaissent
dans la nouvelle page sous « décision enregistrée sans écoute — à écouter ». La nouvelle page rend ce défaut
impossible : une décision exige d'avoir entendu le fichier en entier, son audible, pendant que sa fiche est en cours.

## 2. Le pilote en chiffres (1er au 11 septembre 2026, PS / MS / GS)

| | Nombre |
|---|---:|
| Leçons | 27 (9 par section) |
| Fichiers audio distincts (tous des voix, aucun bruitage) | 373 |
| Déjà acceptés avec écoute | 22 |
| Bloqués | 0 |
| **À écouter** | **351** (dont 256 « sans écoute » du 10 décembre et 95 jamais présentés) |
| Temps estimé | **≈ 5 h** à votre rythme mesuré (51 s par décision) ; ≈ 2 h 50 au rythme rapide (29 s) |

Si vous choisissez les éditions corrigées des 8 leçons au défaut de contenu (point 3 ci-dessous), ajoutez 11 courts
fichiers (≈ 10 min).

## 3. Ce que vous avez à faire (liste minimale)

1. **Écouter le pilote** : http://127.0.0.1:4399/pilote.html (Espace = écouter, A / R / G / I = décider, L = lecture
   continue). Exporter vos décisions régulièrement et me signaler le fichier (le Bureau convient).
2. **Comparaisons** : http://127.0.0.1:4399/comparaison.html
   - COMPARE-1-INTRO : vous avez accepté à la fois @2 et @3. Choisissez une seule version (@1, @2 ou @3).
   - COMPARE-3-INTRO@2 et COMPARE-3-POS@2 (leçon GS du 3 septembre, édition 3) : à écouter.
   - Les 12 paires « plus » [plyː] : déjà entendues et acceptées, pour information seulement.
3. **Les 8 leçons du pilote avec un défaut de contenu connu** (07-D.1 : 3 sept. PS et MS, 7 sept. MS, 8 sept. PS et GS,
   9 sept. MS, 10 sept. MS et GS) : garder l'édition actuelle ou prendre l'édition corrigée (avec l'éducatrice).
4. **Références** : http://127.0.0.1:4399/references.html. Malia se prononce-t-il [maljˈa] ou [maliˈa] ?
5. **MS-0921-1-POS** (hors pilote) : version @4 ou @5 (deux enregistrements différents que vous aviez acceptés tous les deux, réenregistrés à l'identique sous de nouveaux numéros).
6. **Éducatrice et droits** : validation pédagogique des 27 leçons du pilote, et accord sur les droits.
7. **Appareils réels** : remplir `CHECKLIST-APPAREILS.md` sur iPhone, iPad et Android, avec un foyer fictif.
8. **Le pilote** : approuver le « programme pilote » (le jour 1 = 1er septembre, puis un jour par jour d'école), choisir
   la date de début, les foyers (5 au maximum, PS, MS et GS représentées) et leur fuseau (Kinshasa ou Lubumbashi).
9. **Les autorisations de production**, une par une, dans l'ordre de `FIRST-RELEASE-PROCEDURE.md` (section 4 ci-dessous).

## 4. Première mise en production : les étapes, chacune avec votre autorisation

Préalables : écoute du pilote terminée, éducatrice, droits, appareils, R50 (pas avant le **12 décembre 2026 à 15 h 40
UTC**), essai de restauration réel.

| # | Étape | Autorisation |
|---|---|---|
| 0b | Créer le rôle de contrôle en lecture seule | AUTH-ROLE |
| 1 | Session de vérification en lecture seule | AUTH-RO-1 |
| 2–3 | Amendement P1, installation de l'outil de publication signé (R45) | AUTH-P1, AUTH-TOOL |
| 4–5 | Version candidate, puis approbation signée sur votre Mac (la clé ne quitte jamais le Mac) | AUTH-GH, AUTH-SIGN |
| 5b–6 | Sauvegarde toutes les 15 min installée, puis instantané avant changement | AUTH-BACKUP-SNAP, AUTH-SNAP |
| 7 | Chargement de la version sur le serveur | AUTH-LOAD |
| 8 | Contrôle avant/après et migration de la base (9 migrations, V1 continue de servir) | AUTH-RO-2, AUTH-MIGRATE |
| 9 / 9a | Couverture des sauvegardes ; droit de lecture d'une table | AUTH-RO-3, AUTH-GRANT |
| 10 | Déploiement de l'application avec V2 éteinte | AUTH-DEPLOY |
| 11 / 11b | Vérifications en lecture seule, puis essai V1 avec votre compte | AUTH-RO-4, AUTH-SMOKE |
| 12 | Sauvegardes restantes, copie hors site | AUTH-BACKUP-x |
| 13 | Publication du calendrier et des leçons approuvées du pilote (une enveloppe signée par action) | AUTH-PUBLISH, AUTH-RO-5 |
| 13b | Enregistrer le programme pilote (1er au 11 septembre, votre date de début) | AUTH-PROGRAMME |
| 14 | **Arrêt : porte d'autorisation** | — |

## 5. Déploiement progressif

| Étape | Foyers | Durée | Conditions pour passer à la suite |
|---|---|---|---|
| 1 | votre foyer | 1 semaine d'école | aucun seuil d'arrêt déclenché, séances supervisées sans défaut bloquant, progression cohérente, sauvegardes chaque jour, votre bilan écrit |
| 2 | 3 au total | 1 à 2 semaines | pareil, sur les 3 foyers |
| 3 | 5 au maximum (la base refuse un 6e) | 2 à 3 semaines | bilan final ; toute extension = nouvelle phase |

Chaque invitation et chaque interrupteur est une autorisation séparée. **Arrêt d'urgence** (sans signature, toujours
possible) : retirer un foyer (0,6 s mesuré en local) ou tout éteindre (0,5 s). Aucune donnée d'enfant n'est effacée.
Une base restaurée redémarre toujours avec la V2 éteinte.

## 6. Recommandation

**NO-GO pour activer la production aujourd'hui. GO CONDITIONNEL** : commencez l'écoute du pilote maintenant ; la
procédure de première mise en production peut démarrer dès que les préalables de la section 4 sont remplis.
