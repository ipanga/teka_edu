# Guide du propriétaire — Phase 07-B.1 (8 décembre 2026)

Tout est local, avec des données fictives. Rien n'est publié, déployé ni activé. Aucune acceptation humaine n'a
été enregistrée en votre nom.

## Démarrer (même après un redémarrage du Mac)

Double-cliquez sur **« Démarrer Teka (test).command »** sur le Bureau
(`/Users/Apple/Desktop/Démarrer Teka (test).command`). Il démarre, dans l'ordre : la base locale (dossier durable
`/Users/Apple/Documents/AppDev/Flutter/teka_edu-local-pg/pgdata`), le serveur de courriels de test, l'application
et la page d'écoute, puis ouvre le navigateur. Vos comptes, progrès et retours sont conservés.

| Adresse | Contenu |
|---|---|
| http://localhost:4500 | l'application (identité Oka sur tout le site) |
| http://localhost:4500/__test | le panneau de date de test (actuellement mercredi 14 octobre 2026) |
| http://127.0.0.1:4397/ | la page d'écoute 07-B.1 (vos décisions du 8 décembre déjà chargées) |

## Comptes fictifs (mot de passe `JardinOka-2027-test`)

- `parent.exemple@exemple.test` — Amani (PS), Bisi (MS), Kito (GS).
- `aidant.exemple@exemple.test` — aidant : voit seulement Amani et Bisi (« lecture et saisie »), pas Kito ;
  les actions réservées au propriétaire lui sont refusées.
- `parent.nouveau@exemple.test`, `editeur.demo@exemple.test`, `admin.demo@exemple.test` (code TOTP local).

## Ce qui a changé pour vous

- La classe affichée est partout la classe V2 (Bisi = Moyenne Section, y compris dans « Inviter un adulte »).
- « Reprendre » n'est plus proposé pour une version de jeu fermée ; le jeu corrigé est proposé directement.
- Progression : section « Classes précédentes » après un changement de classe ; les barres par domaine sont
  maintenant proportionnelles (elles étaient toujours pleines).
- Page d'écoute : original et version corrigée côte à côte, transcription, problème signalé, Accepter / Refuser /
  À regénérer, commentaires, filtres, export et import. Exportez vos décisions avec le bouton « Exporter ».

## Ce qui attend votre décision

Voir `docs/v2-phase07b1/README.md` § « Décisions du propriétaire ».
