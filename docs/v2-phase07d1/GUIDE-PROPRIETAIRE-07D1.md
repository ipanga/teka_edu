# Phase 07-D.1 : ce qu'il faut tester (guide court, par priorité)

Tout est local. Rien n'est déployé, V2 reste désactivée en production, février 2027 reste en pause.
Vos comptes, votre historique, vos décisions et la date simulée sont conservés (base sauvegardée avant la mise à jour).

**Pour démarrer :** double-cliquez sur « Démarrer Teka (test) » sur le Bureau.
Application : http://localhost:4500 · panneau de test : http://localhost:4500/__test ·
écoute : http://127.0.0.1:4397/ · activités : http://127.0.0.1:4397/activites.html ·
septembre : http://127.0.0.1:4397/septembre/

## Priorité 1 : le son et l'évaluation (10 minutes)

1. Lancez une leçon. Sur une activité **d'écoute** (« écoute le son… », « quel mot… »), coupez le son
   avant la consigne.
   - Attendu : les réponses restent fermées, l'adulte voit la consigne écrite, « Remettre le son »
     et « Passer sans évaluer ».
2. Cliquez « Remettre le son ».
   - Attendu : la consigne se joue, puis l'enfant peut répondre et la réponse est jugée.
3. Sur une activité **visuelle** (compter, trier des formes, comparer), coupez le son.
   - Attendu : l'enfant peut quand même répondre ; rien n'est « passé ».
4. Rechargez la page au milieu d'une activité d'écoute.
   - Attendu : « Écouter la consigne » apparaît avant de pouvoir répondre.
5. Terminez une leçon en passant une ou deux activités.
   - Attendu : l'écran de fin, le calendrier, la progression et l'historique montrent séparément
     « évaluées » et « non évaluées ».
   - Une leçon où tout a été passé reste « non terminée ».

## Priorité 2 : sur téléphone (ou fenêtre étroite) (10 minutes)

1. Calendrier : les jours sont assez grands pour le doigt (lundi à vendredi). Une phrase explique
   qu'il n'y a pas de jeu le week-end.
2. Superadmin : le menu se replie sous un bouton « Menu ».
   - Le journal d'audit s'affiche en cartes.
3. « Mon compte » : votre appareil d'abord ; les autres sont derrière « Voir les autres appareils ».
4. Les classes s'écrivent partout « Petite section / Moyenne section / Grande section ».

## Priorité 3 : un parent seul (5 minutes)

Créez un compte parent fictif, confirmez l'e-mail (boîte de test http://127.0.0.1:8029), créez le foyer,
ajoutez un enfant, choisissez la classe, lancez « Jouer ».
- Dites-nous si une étape vous a fait hésiter.

## Priorité 4 : écoute (page 4397)

- Les 70 écrans de 07-D sont **inchangés** (aucun réenregistrement) ; vos décisions y sont conservées.
- **7 nouveaux sons d'animaux à écouter :** chien-e1 à e5, chèvre-e1, serpent-e1.
  - Le serpent est un **crotale** (bruit de grelot), pas un sifflement : probablement à refuser.
  - La chèvre est un extrait de 3 s choisi automatiquement.
- Les sons /s/ /ʃ/ /m/ restent des **essais locaux synthétiques**, signalés comme tels.
- Deux fichiers « chèvre » (Red Library) n'ont pas été téléchargés : leur licence CC0 n'est affirmée par
  aucun titulaire identifié. C'est votre décision.

## Priorité 5 : septembre (page /septembre/)

- **16 corrections préparées** comme éditions candidates : aucune n'est publiée ni jouable.
  - 14 sont des éditions 2.
  - A1 et A2 deviennent des éditions 3 (déclarées explicitement).
  - Leurs nouveaux sons ont été générés mais **pas écoutés**.
- **30 autres propositions triées :**
  - 3 où l'adulte est vraiment utile ;
  - 11 où il ne l'est pas (à rendre autonomes à l'écran) ;
  - 16 neutres.
- Les sources de septembre édition 2 sont acceptées comme base technique (provenance et identité
  vérifiées).
- ps1202-3 est gardée pour comparaison : cohérente, notes pour l'éducatrice.

## Décisions qui vous reviennent

1. Accepter ou refuser les 16 corrections (après écoute de leurs nouveaux sons) et le tri des 30.
2. Les nouveaux sons d'animaux (droits G4 : attribution / partage à l'identique pour les CC BY-SA).
3. La règle de classement « écoute / visuel / guidé par l'adulte » (à faire relire par l'éducatrice).
4. Retour arrière vers 07-C : il est **refusé automatiquement** s'il rendrait des leçons illisibles.
   - Votre base de test est actuellement « sûre ».
5. Propositions d'interface non faites :
   - connexion automatique après la confirmation de l'e-mail (question de sécurité) ;
   - masquer le menu du bas sur « Bienvenue » ;
   - calendrier V1 sur téléphone ;
   - « Déconnecter les autres appareils » ;
   - format de date traduit.

## Ce qui n'a pas été vérifié

- Aucune écoute humaine.
- Pas de vrai téléphone, pas de lecteur d'écran réel.
- Pas de vrai stockage OVH S3.
- Pas de relecture par l'éducatrice.
- Les relectures « fraîches » sont faites par une IA, pas par une personne.
