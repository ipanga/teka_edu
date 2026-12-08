# Guide de test — Teka Edu V2 (version locale, données fictives)

Pour : le propriétaire. Durée conseillée : 30 à 45 minutes. Tout se passe **sur ce Mac**, rien n'est en ligne.
Toutes les adresses e-mail et tous les enfants sont **fictifs**. Rien de ce que vous faites ici ne touche la production.

## 1. Ouvrir

| Quoi | Adresse |
|---|---|
| Application (dans Brave) | http://localhost:4500 |
| Panneau de test (date, comptes, codes) | http://localhost:4500/__test |
| Boîte mail de test (liens d'inscription) | http://127.0.0.1:8029 |
| Comparaison des voix (à l'aveugle) | http://127.0.0.1:4396/ |

Mot de passe de **tous** les comptes : `JardinOka-2027-test`

| Compte | Pour tester |
|---|---|
| `parent.exemple@exemple.test` | Famille Exemple : Amani (Petite section), Bisi (Moyenne section), Kito (Grande section), avec des journées déjà jouées. La leçon de Bisi du 20 janvier est **en cours** (pour tester la reprise). |
| `parent.nouveau@exemple.test` | Parent sans enfant : première utilisation. |
| `editeur.demo@exemple.test` | Équipe pédagogique. Après le mot de passe, saisir le code à 6 chiffres affiché dans le panneau de test. |
| `admin.demo@exemple.test` | Administration. Même chose (code à 6 chiffres). |

Vous pouvez aussi créer votre propre compte fictif sur « Créer un compte » : le lien de confirmation arrive dans la
boîte mail de test.

## 2. La date de test

L'application croit être le **mercredi 20 janvier 2027**. Pour changer de jour, ouvrez le panneau de test et cliquez
sur une date (3 sept., 14 oct., 18 nov., 10 déc., 20 janv., jours de vacances…). L'application redémarre
(environ 10 secondes), puis rechargez la page. Le bandeau « MODE TEST » en haut rappelle la date choisie.

Si vous voyez « Trop de tentatives » à la connexion : panneau de test → « Remettre les tentatives à zéro ».

## 3. Parcours à essayer

**A. Nouvelle famille** (compte `parent.nouveau` ou votre propre compte)
1. Se connecter → créer le foyer → « Ajouter un enfant » (prénom, niveau).
2. Aller dans le jardin d'Oka (lien « Pilote V2 ») → « Qui joue aujourd'hui ? » → choisir l'enfant.
3. L'écran « Classe de l'enfant » s'ouvre : choisir Petite, Moyenne ou Grande section → « Confirmer la classe ».
4. Revenir à l'écran de jeu → « Jouer ».

**B. Famille avec progrès** (compte `parent.exemple`)
1. Changer d'enfant (Amani, Bisi, Kito) : chacun a ses propres jeux et sa propre progression.
2. Bisi : la leçon du jour est « En cours » → « Jouer » reprend où elle s'était arrêtée.
3. Jouer une leçon : écouter, se tromper exprès, réessayer, mettre en pause, recharger la page, terminer.
4. Bibliothèque : revoir des leçons passées. Changer la date pour un jour de vacances : activités facultatives.
5. « Pour les parents » et « Progression » : ce que vous comprenez (ou pas) des informations données.

**C. Équipe** (éditeur, admin) : regarder seulement ; l'administration est encore vide (c'est connu).

**D. Voix** : http://127.0.0.1:4396/ — 25 phrases, 3 voix (A, B, C) dans un ordre caché. Écoutez, rejouez, cochez « Je préfère » ou « Pas clair », puis
« Exporter (JSON) ». Envoyez-moi le fichier exporté. Aucune voix ne sera changée sans votre choix.

**Essayez si possible** sur ordinateur, tablette et téléphone (même Wi-Fi : demandez-moi d'ouvrir l'accès réseau
local si vous voulez tester sur un autre appareil ; par défaut, seul ce Mac y a accès).

## 4. Ce qui est déjà connu (inutile de le signaler)

Deux espaces parents différents (Espace famille / jardin d'Oka) ; la page « Progression » ne montre pas encore les
leçons du jardin ; « Ajouter un enfant » ne propose que Petite et Grande section ; la bibliothèque est très longue sur
téléphone ; l'administration est vide ; le formulaire de l'éditeur est technique. Voir `UX-AUDIT.md`.

## 5. Noter vos retours

Remplissez `REGISTRE-RETOURS.csv` (une ligne par remarque) ou écrivez-les simplement dans un message.
Catégories : bloquant, utilisation, visuel, pédagogique, audio, performance, suggestion.
Gravité : bloquant, important, mineur, idée.

Ces essais sont **les vôtres** : aucun test avec un enfant, un enseignant ou une écoute qualifiée n'a eu lieu, et je
ne marquerai aucune validation humaine à votre place.

## 6. Arrêter / redémarrer

Dans le Terminal :

```
bash /Users/Apple/Documents/AppDev/Flutter/teka_edu-owner-preview/stop.sh
bash /Users/Apple/Documents/AppDev/Flutter/teka_edu-owner-preview/start.sh
bash /Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/voice-comparison-07a/start-voice.sh
```

`start.sh` démarre aussi la boîte mail de test (Docker Desktop doit être ouvert). Après un redémarrage du Mac :
ouvrir Docker Desktop, attendre qu'il soit prêt, puis lancer les deux commandes `start`. La base de données locale
(PostgreSQL, port 45530, hors Docker) doit tourner ; si l'application affiche une erreur, dites-le-moi.
