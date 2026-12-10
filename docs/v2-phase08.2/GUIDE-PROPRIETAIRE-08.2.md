# Phase 08.2 : ce qui vous revient (guide court)

**En une phrase.**
- Ce qui progresse : les erreurs de « plus » sont désormais évitées dès la fabrication de la voix, et les fichiers touchés sont régénérés et vérifiés automatiquement.
- Ce qui reste : votre temps d'écoute ne baisse vraiment que si vous approuvez un plan d'écoute par échantillons.

Rien n'a été déployé, publié ni activé. Février n'est pas commencé. Aucune validation humaine n'a été donnée à votre place.

## 1. Les pages à ouvrir

Toutes s'ouvrent avec « Démarrer Teka (test) ».

| Page | Adresse | Contenu |
|---|---|---|
| File d'écoute ciblée | http://127.0.0.1:4399/verification.html | Fichiers douteux, refusés, sensibles et échantillons |
| Comparaison avant / après | http://127.0.0.1:4399/comparaison.html | Paires avant / après |
| Application de test | http://127.0.0.1:4500 | L'application elle-même |

- Les fichiers que vous avez déjà jugés sont affichés sans vous être redemandés.
- Un même fichier, identique à l'octet près, n'apparaît qu'une fois.
- Vos décisions s'exportent comme avant.

## 2. « plus » : les chiffres

| | |
|---|---|
| Enregistrements contenant « plus » | 241 |
| Occurrences | 295 |
| Prononciation mal demandée à la voix | 128 occurrences, dans 113 enregistrements |
| Fichiers où l'on entend une erreur | 60 |
| Fichiers que vous avez refusés | 26 |
| Enregistrements régénérés (toutes causes, nouvelles versions) | 231 |
| … dont « plus » confirmé automatiquement | 94 |
| … dont « plus » encore incertain | 24 |
| Échecs après deux essais | 1, jamais intégré |

- **Règle « plus »** : relue indépendamment et conforme à l'OQLF et au TLFi (0 erreur sur 40 occurrences tirées au hasard).
  - Elle concorde avec vos 22 commentaires.
  - Choix éditorial TEKA (les deux prononciations sont admises) : [plys] pour « plus de », « plus que », « en plus » et « de plus ».
- **Vérificateur** :
  - Il repère 19 de vos 20 fichiers renvoyés pour « plus » (l'ancien contrôle : 3).
  - Il distingue [ply] de [plys], mais **pas [plyz]**. Les liaisons restent donc à écouter.
- **Le [s] parasite** : la voix ajoutait parfois un [s] après « plus » même quand on lui demandait [ply]. Il est supprimé en allongeant très légèrement le [y] (+12 ms). Écoutez quelques paires pour confirmer que c'est naturel.

## 3. Votre temps d'écoute (honnête)

| | Fichiers | Temps à votre rythme (51 s / décision) |
|---|---|---|
| Aujourd'hui | 3 839 | environ 54 h |
| Gain automatique réellement mesuré | –0,4 % | — |
| Avec le plan par échantillons, s'il est approuvé | 977 | environ 14 h |

**Pourquoi si peu de gain automatique ?**
- 3 606 de ces fichiers ne contiennent pas « plus ».
- Ce qu'il reste à écouter :
  - les nombres (897) ;
  - les liaisons (environ 1 180) ;
  - les prénoms et onomatopées (665).
- Pour ces catégories, aucune vérification automatique n'est encore assez fiable.

L'objectif de 90–95 % de validation technique **n'est pas atteint**. Je ne l'ai pas « fabriqué » en assouplissant les contrôles.

**Le plan proposé :**
- **Écouté en entier** : tout ce qui est douteux, refusé, régénéré ou sensible.
- **Écouté par groupes homogènes**, à raison de 59 fichiers par groupe : les nombres, les liaisons, les prénoms, la narration ordinaire…
- **Si l'échantillon d'un groupe n'a aucun défaut** : le groupe est accepté. Cela donne une certitude à 95 % qu'il contient moins de 5 % de défauts.
- **Si un défaut est trouvé** : tout le groupe est écouté, la règle est corrigée et les fichiers sont régénérés.
- **Si les défauts sont nombreux** : on revient vers les 54 h.

Le détail est dans `MANUAL-REVIEW-REDUCTION.md`.

## 4. Vos décisions, dans l'ordre

1. **Plan d'écoute par échantillons.**
   - L'approuvez-vous ?
   - Qui est la personne francophone qualifiée qui écoutera les échantillons avec vous ?
2. **Prénoms récurrents** (Oka, Sara, Nino, Malia…). Approuvez une prononciation de référence pour chacun : 433 fichiers passeraient alors de l'écoute complète à l'échantillon.
3. **Vos 5 fichiers COMPARE acceptés** (« prennent plus de place », « c'est plus que deux »…).
   - Ils sont prononcés [ply], alors que vous avez demandé [plys] ailleurs pour la même tournure.
   - Je ne les modifie pas : confirmez-vous votre acceptation, ou faut-il les régénérer ?
4. **Choix [plys]** pour « plus de / plus que / en plus / de plus » : le confirmez-vous ?
5. **Écoute de quelques paires** sur la page de comparaison : le [y] allongé est-il naturel ?
6. **Rythme par niveau** (PS / MS / GS) : 12 échantillons. Aucun n'est appliqué tant que vous n'avez pas choisi.
7. **Leçons de septembre à janvier.**

   | Leçons | Nombre |
   |---|---|
   | Incluses (après les validations humaines) | 228 |
   | À remplacer par des enregistrements régénérés (après écoute) | 73 |
   | Exclues | 17 |

   Sur les 17 exclues :
   - 16 n'ont pas de vrai son (animaux, instrument, phonèmes isolés à enregistrer par une personne) ; acceptez-vous ces exclusions ?
   - 1 leçon, le 3 septembre GS, contient 4 fichiers COMPARE que vous avez demandé de régénérer. Leurs nouvelles versions existent, mais la leçon pilote est figée : faut-il autoriser une nouvelle édition de cette leçon ?
   - « mais ils ne sont » (3 novembre MS) : la voix avalait « ils ». J'ai appliqué la liaison « mais‿ils » à ce seul fichier.
8. **Mise en production** (rien ne se fait sans vous) :
   - le mode de publication signé qui permet les mises à jour, fait et testé en local, à installer avec votre autorisation ;
   - la copie hors site chez OVH, puis un vrai essai de restauration ;
   - la surveillance de 14 jours, pas avant le 12 décembre 15 h 40 UTC ;
   - les foyers pilotes (5 au maximum) ;
   - l'éducatrice et les droits.
9. **Restauration.** Une base restaurée redémarre avec la V2 désactivée, et vous la réactivez par la procédure signée. Ce choix vous convient-il ?
