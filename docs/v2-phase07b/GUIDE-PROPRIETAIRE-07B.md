# Guide de test — Teka Edu V2, Phase 07-B (version locale, données fictives)

Pour : le propriétaire. Durée conseillée : 45 minutes pour l’application, 30 minutes pour l’écoute.
Tout se passe **sur ce Mac**, rien n’est en ligne, rien ne touche la production. Les enfants et les adresses sont fictifs.

## 1. Les adresses

| Quoi | Adresse |
|---|---|
| **Application (une seule adresse, dans Brave)** | **http://localhost:4500** |
| Panneau de test : date simulée, comptes, codes à 6 chiffres | http://localhost:4500/__test |
| Boîte mail de test (liens de confirmation d’inscription) | http://127.0.0.1:8029 |
| Écoute des voix corrigées (Phase 07-B) | http://127.0.0.1:4397/ |

Si une adresse ne répond pas : dans le Terminal,
`/Users/Apple/Documents/AppDev/Flutter/teka_edu-owner-preview/start.sh` (application) et
`/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase07b-audio/start-listening.sh` (écoute).

Mot de passe de **tous** les comptes : `JardinOka-2027-test`

| Compte | Pour tester |
|---|---|
| `parent.exemple@exemple.test` | Famille Exemple : **Amani (Petite section), Bisi (Moyenne section), Kito (Grande section)**. Chacun a 22 journées terminées (septembre à janvier). Le 20 janvier, la partie de Bisi est **commencée et interrompue**. |
| `parent.nouveau@exemple.test` | Parent sans enfant : première utilisation. |
| `aidant.exemple@exemple.test` | **Aidant** (invité par la famille Exemple) : voit et fait jouer **Amani et Bisi** seulement (Kito non confié) ; ne peut ni ajouter, ni modifier, ni changer de classe, ni inviter. Ajouté en 07-B.1. |
| `editeur.demo@exemple.test` | Équipe pédagogique (code à 6 chiffres du panneau de test après le mot de passe). |
| `admin.demo@exemple.test` | Administration (même chose). |

Vous pouvez aussi créer votre propre compte avec « Créer un compte » : le lien arrive dans la boîte mail de test.

## 2. Une seule date pour tout

L’application croit être le **mercredi 14 octobre 2026** (le bandeau « MODE TEST » en bas de l’écran le rappelle).
Le jardin d’Oka, le calendrier, la progression et la bibliothèque utilisent **tous** cette même date.
Pour la changer : panneau de test → choisir un jour (par exemple le 20 janvier 2027 pour voir la partie interrompue
de Bisi). L’application redémarre en 10 secondes environ, puis rechargez la page.
Ce sélecteur n’existe que dans cette version de test : la production n’a ni panneau ni date simulée.

En cas de « Trop de tentatives » à la connexion : panneau de test → « Remettre les tentatives à zéro ».

## 3. Ce qui a changé depuis 07-A (vos problèmes P0)

| Vous aviez vu | Maintenant |
|---|---|
| Aucune leçon dans l’espace parent normal | Après la connexion : « **Qui joue aujourd’hui ?** » avec Amani, Bisi et Kito et le bouton **Jouer** |
| Renvoi vers l’ancien tableau de bord | Les anciennes pages (Aujourd’hui, Calendrier, Mes enfants…) mènent aux nouvelles pour une famille V2. Les familles sans V2 gardent exactement l’ancienne version |
| Bisi affichée en Petite section | Bisi en **Moyenne section** partout (cartes, profil, calendrier, progression) |
| Dates incohérentes | Une seule date (la date simulée) partout |
| Leçons « non publiées », bouton désactivé | 318 leçons visibles : 106 jours d’école par classe, du 1er septembre 2026 au 29 janvier 2027 |

## 4. Parcours à essayer

**A. Famille Exemple (parent)**
1. Se connecter → « Qui joue aujourd’hui ? » → **Jouer** sous Amani.
2. Dans le jardin : le gros bouton vert (Jouer / Reprendre / Rejouer), la **Bibliothèque** (un mois à la fois),
   **Pour les parents** (Calendrier, Progression, Bibliothèque, Modifier le profil).
3. Menu (à gauche sur ordinateur, en bas sur téléphone) : **Qui joue ?**, **Calendrier**, **Progression**,
   **Mes enfants**, **Mon compte**. Dans Calendrier et Progression, les pastilles en haut changent d’enfant.
4. **Calendrier** : un mois à la fois. ✓ terminé, ◐ en cours, ● à faire aujourd’hui, ○ pas joué (rien à rattraper),
   · à venir ; les jours de vacances sont facultatifs.
5. **Progression** : jeux terminés, commencés, activités, jeux rejoués, par domaine et par mois. Un encadré dit
   clairement ce que ces chiffres **ne mesurent pas** (terminer un jeu n’est pas une maîtrise).
6. **Mes enfants → Modifier le profil** : la classe V2 et « Changer de classe ».
7. Recharger la page, changer d’enfant, revenir d’une activité, se déconnecter (sur téléphone, le bouton
   « Se déconnecter » est en haut de « Mon compte »).

**B. Nouvelle famille** (`parent.nouveau` ou votre propre compte)
1. Créer un compte → confirmer par le lien de la boîte mail de test → créer le foyer.
2. « **Ajouter mon premier enfant** » → prénom → **Petite, Moyenne ou Grande section** → « Jouer avec … ».
3. Le jardin s’ouvre directement sur les jeux du jour, sans étape technique.

**C. Partie interrompue et leçon corrigée** (date du 20 janvier 2027)
- Bisi : « Reprendre » est proposé. Ce jeu (« Le rang et la bande ») a été **corrigé** depuis (Q-6). À la
  première réponse, l’enfant voit : « Oka a préparé une nouvelle version de ce jeu. Reviens au jardin pour la
  commencer. » → « Retour au jardin » → **Jouer** démarre la version corrigée. (Limite connue : « Reprendre » est
  encore proposé une fois avant ce message ; voir la dette TD-3.) Ce test termine l’exemple interrompu.

**D. Équipe pédagogique** (`editeur.demo`) → `/pedagogie/pilote` → « **Tableau de bord du programme** » : leçons par
mois et par classe face au calendrier, médias, validations humaines encore ouvertes. Lecture seule. Un parent qui
ouvre cette adresse est refusé.

**E. Tailles d’écran** : ordinateur, tablette, téléphone (fenêtre Brave étroite, ou vrai téléphone si vous voulez).

## 5. Écoute (http://127.0.0.1:4397/)

60 enregistrements et 8 cartes « enregistrement nécessaire ». Pour chaque échantillon, votre décision et votre
commentaire, puis « Exporter » (un fichier JSON). La voix B n’est qu’une **référence provisoire** : rien n’est approuvé.
Deux questions pour vous :
1. Pour « ch » : faut-il dire le **son** [ʃ] (« chhh ») ou le **nom des lettres** (« cé-ache ») ? (échantillon G-LETTERS)
2. « plus de » sans négation : [plys] (« pluss ») ou [ply] (« plu ») ? (I-PS-POS et I-PS-POS-OQLF)

Le son tenu du serpent (sss), « ch » tenu, « mmm », les paires de mots notées et les cris d’animaux **ne peuvent pas**
être produits par cette voix de synthèse : il faut de vrais enregistrements (adulte, accord écrit). Aucun fichier
des 4 499 existants n’a été régénéré.

## 6. Ce que je ne peux pas valider à votre place

Votre acceptation de l’application et de l’audio, l’écoute française qualifiée, la revue d’une enseignante,
les droits (images, voix, sons), les essais encadrés avec des enfants, les vrais appareils. Février 2027 n’est pas
commencé et rien ne sera activé en production sans votre autorisation explicite.

Retours : `/Users/Apple/.codex/worktrees/teka-v2-phase06/teka_edu/docs/v2-phase07a/REGISTRE-RETOURS.csv` (ou par message).
