# Phase 10-A, lot 4 : publication du paquet suivant (kit du propriétaire, TD-93)

PRÉPARATION SEULEMENT. Rien ici n'a été exécuté en production et rien n'a été poussé. Chaque étape de production demande
votre autorisation explicite pour cette étape (CLAUDE.md, `DEVELOPMENT_WORKFLOW.md` §0.5).

Ce kit remplace `docs/v2-phase09b/batch3/owner-envelope.sh`, `owner-transfer.sh` et `web-install.sh` pour toute
publication après la première. Le lot 3 avait quatre défauts (TD-93) : l'outil tournait depuis l'arbre 91922b75, le paquet
pilote et le nom `pub-1` étaient figés, la liste des manifestes enregistrés ne pouvait pas être passée, et la vérification
de l'arbre visait 91922b75.

**Votre clé d'approbation reste la même** (`~/.config/teka-v2-approver`, empreinte
`5da1211d048d013397342d6182c1696c4aa9563e00b81d43374f7e39e5cdcb81`). Le kit n'en crée jamais une nouvelle et refuse toute
autre clé. Ne lancez pas `owner-approver-key.sh`.

## Fichiers

| Fichier | Où | Rôle |
|---|---|---|
| `release-record.conf` | MAC | Fiche de version : empreintes du paquet, du manifeste, de la porte audio et de l'état d'acceptation ; manifeste pilote déjà publié. Remplie et gelée (`STATUS=frozen`) au gel de la version ; le SHA de version la fige |
| `lib-b4.sh` | MAC | Vérifications communes (arbre, fiche, paquet, audio) |
| `owner-envelope-b4.sh` | MAC, vous | Écrit, signe et vérifie l'enveloppe `publish` |
| `owner-transfer-b4.sh` | MAC, vous | Copie les médias, puis l'enveloppe et le paquet, dans `/home/ubuntu/teka-incoming/batch4/` sur WEB, et vérifie la copie |
| `web-install-b4.sh` | WEB, root | Installe les médias et l'entrée d'opérateur, sans rien écraser |
| `tests/kit-check.sh` | MAC, local | Test de bout en bout avec une clé jetable (jamais la vôtre) |

## Valeurs à remplir au gel (les deux seules)

| Valeur | Où elle sert |
|---|---|
| `<SHA_VERSION_10A>` | le SHA complet (40 caractères) de la version finale 10-A relue, qui contient `release-record.conf` avec `STATUS=frozen` |
| `<DOSSIER_PAQUET>` | le dossier du paquet gelé (`package.json`, `manifest.json`, `release-manifest.json`, les médias). Paquet gelé (fiche du commit 04bce6f4) : `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase10a/content-r2/release/package-sept-rest-r5/release` |

Toutes les autres valeurs viennent de la fiche gelée ou de la production au moment de la signature. Valeurs de la fiche
gelée (paquet « reste de septembre » r5) : paquet `ca449e1f…`, nouveau manifeste `c9d61dd5…`, 497 médias, 25 éditions,
porte audio `ea8c049f…`, état `6aa919f4…`.

## 0. Préconditions (arrêt si l'une manque)

1. Les étapes 1 à 10 de `docs/v2-phase10a/PROGRAMME-EXTENSION.md` §6 sont faites pour `<SHA_VERSION_10A>` : signature et
   chargement de la version, migration 0033 (34 migrations), déploiement, `v2-enable`, contrôle AUTH-RO. Les
   interrupteurs restent ouverts.
2. **Le même SHA sert partout.** `<SHA_VERSION_10A>` est à la fois le dossier du kit sur le Mac (étape 1) et la version
   chargée sur WEB et donnée à `v2-operator` et `migrator` (étapes 5 et 7). La fiche gelée (`STATUS=frozen`) et le paquet
   doivent donc faire partie de la version chargée. Si la fiche ou le paquet change après le chargement, aucun SHA ne
   convient aux deux : il faut regeler et recharger une version.
3. Votre accès `teka_preflight` sur DB fonctionne (`.pgpass`, lecture seule), comme aux lots 2 et 3.
4. La sauvegarde des médias est installée selon `docs/v2-phase10a/BACKUP-INSTALL.md`, étape W2 comprise (l'étape 6 utilise
   § W10).

Ordre des étapes : 1 dossier → 2 médias → 3 sauvegarde de la base → 4 enveloppe → 5 entrée d'opérateur → 6 publication
→ 7 registre et sauvegarde des médias → 8 extension. Les étapes 3 à 6 se font le même jour, dans les 12 heures de
validité de l'enveloppe. Les étapes 2 à 8 doivent être terminées avant la fin du **24 décembre 2026** (heure de
Kinshasa) : à partir du 25 décembre, le foyer est au jour 10.

Session interactive sur WEB (étapes 2, 5, 6, 7, 8) :
```sh
ssh -t -F /dev/null -i ~/.ssh/ovh_wordpress -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile=~/.ssh/known_hosts -o ControlMaster=no -o ControlPath=none -o ServerAliveInterval=30 -o ServerAliveCountMax=3 ubuntu@51.222.220.78
```
puis `hostname` doit afficher `vps-fd370808`. Sur DB, la même commande avec `ubuntu@51.222.220.79` (`hostname` =
`vps-34a67c11`).

## 1. MAC : un dossier propre de la version

Dans Terminal (une seule fois) :
```sh
REL=<SHA_VERSION_10A>
PKG=<DOSSIER_PAQUET>
R=/Users/Apple/.codex/worktrees/teka-v2-p10a-release-b4/teka_edu
git -C /Users/Apple/Documents/AppDev/Flutter/teka_edu worktree add --detach "$R" "$REL"
ln -s /Users/Apple/.codex/worktrees/teka-v2-phase06/teka_edu/node_modules "$R/node_modules"
K=$R/docs/v2-phase10a/batch4
git -C "$R" rev-parse HEAD        # doit afficher exactement <SHA_VERSION_10A>
```
- Le commit doit déjà exister dans le dépôt local (aucun téléchargement n'est fait).
- Le lien `node_modules` est le seul fichier non suivi accepté. Toute autre modification du dossier fait refuser le kit.
- Les dépendances (tsx, zod, pg) viennent de ce lien, celui qu'ont utilisé la répétition TD-87 et le test du kit. Elles ne
  sont pas vérifiées contre le `package-lock.json` de la version.

### 1b. MAC : l'identifiant de votre compte, dans un fichier local (une seule fois)

L'enveloppe nomme votre compte administrateur (`actorUserId`, l'identifiant `auth_user.id` du lot 3, étape B3-4). Cet
identifiant n'est plus dans le dépôt public : le kit le lit dans un fichier qui ne quitte pas votre Mac,
`~/.config/teka-v2-approver/actor-user-id`. Le fichier doit vous appartenir, avoir le mode 600 et contenir une seule
ligne : l'uuid en minuscules. Sinon le kit refuse. Ne collez cet identifiant dans aucune conversation.

Créez-le **depuis votre enveloppe de publication du lot 3** (`pub-1`), sans l'afficher :
```sh
( umask 077; python3 -I -c 'import json,sys; print(json.load(open(sys.argv[1]))["actorUserId"])' \
    /Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09b-prod/batch3/input/pub-1/approval.json \
    > ~/.config/teka-v2-approver/actor-user-id )
chmod 600 ~/.config/teka-v2-approver/actor-user-id
ls -l ~/.config/teka-v2-approver/actor-user-id      # -rw-------, votre nom
```
Si cette enveloppe n'est plus sur le Mac, tapez l'identifiant noté de votre côté (lot 3, B3-4). La saisie est masquée :
```sh
( umask 077; read -rs A && printf '%s\n' "$A" > ~/.config/teka-v2-approver/actor-user-id ); chmod 600 ~/.config/teka-v2-approver/actor-user-id
```
Le kit n'affiche jamais la valeur. Si l'enveloppe `pub-1` est présente, il vérifie que l'identifiant est le même que
celui qu'elle a signé, et refuse sinon. Sans elle, il l'indique (« NON comparé »). Le kit ne vérifie pas ce compte en
production : la seule lecture de production autorisée est la liste des manifestes, et `teka_preflight` ne peut pas
lire les comptes.

## 2. Médias (AUTH-MEDIA-4)

MAC :
```sh
bash "$K/owner-transfer-b4.sh" media --release "$REL" --package "$PKG"
```
Il doit finir par `MEDIA-OK 498` (manifest.json + 497 médias pour le paquet r5). Il affiche ensuite les deux lignes
exactes à taper sur WEB : le contrôle `sha256sum` de `web-install-b4.sh` (valeur attendue affichée) et la commande
`sudo bash /home/ubuntu/teka-incoming/batch4/web-install-b4.sh media <empreinte>`. Tapez-les dans la session `ssh -t`.

`web-install-b4.sh` copie dans un dossier temporaire appartenant à root, puis vérifie cette copie : `manifest.json`, la
liste exacte des médias du manifeste, et l'empreinte de chaque fichier. Ensuite un seul renommage installe le dossier. Le
répertoire pilote `758206a9…` reste en place. Arrêt sur tout `REFUSED`.

Phrase d'autorisation : « J'autorise l'installation des médias du paquet <mois> (manifeste <NEW_MANIFEST_SHA256>) sur
WEB. »

## 3. Sauvegarde de la base, juste avant de signer (AUTH-SNAP-4)

L'enveloppe atteste un reçu de sauvegarde (`attestsBackupReceipt`). Prenez donc une sauvegarde fraîche juste avant
l'étape 4, comme BATCH-2 étape 4 : `systemctl start teka-db-snapshot.service` (hors 01:45–02:15 UTC), puis
`teka_backup_receipt.py validate` → `RECEIPT VALID`. Notez le sha256 du chiffré : il est demandé à l'étape 4 et enregistré
dans le reçu de l'enveloppe.

Phrase d'autorisation : « J'autorise la sauvegarde de la base avant la publication du lot 4 et la vérification de son
reçu. »

## 4. MAC : l'enveloppe de publication (AUTH-SIGN-4)

```sh
bash "$K/owner-envelope-b4.sh" --release "$REL" --package "$PKG" --name pub-2 --backup-sha256 <sha256 du chiffré de l'étape 3>
```
Le script s'arrête au premier refus, avant toute signature. Dans l'ordre, il :
1. vérifie que le dossier est exactement à `<SHA_VERSION_10A>` et propre, et que la fiche est gelée ;
2. vérifie votre clé : clé publique = `pin.txt` = `5da1211d…`, clé privée chiffrée ;
3. vérifie le paquet (empreintes de `package.json` et de `manifest.json`, chaque média, nombre d'éditions), la porte
   audio et l'état d'acceptation ;
4. vérifie que `pub-2` n'a jamais servi :
   - dans le registre local ;
   - dans les dossiers des lots 3 et 4 sur ce Mac ;
   - sur WEB, en lecture seule (`ls` de `operator-input/` et des dépôts `teka-incoming/*/input`) ;
5. lit sur DB, en lecture seule (`teka_preflight`), la liste des manifestes déjà enregistrés en production :
   `select distinct media_manifest_sha256 from teka_v2_release.edition_approval order by 1`. La liste doit contenir
   chaque manifeste de `PUBLISHED_MANIFESTS_REQUIRED` (aujourd'hui le pilote `758206a9…`) et ne doit pas contenir le
   nouveau ;
6. **vous montre cette liste.** Lisez-la, puis tapez les 8 premiers caractères de chaque empreinte, dans l'ordre,
   séparés par des virgules. La réponse n'est pas affichée ;
7. écrit `approval.json` avec l'outil de la version (`envelope-tool.ts`) : la liste lue + le nouveau manifeste ;
8. signe : `openssl` vous demande **votre phrase de passe** ;
9. vérifie l'enveloppe avec le vérificateur de production et affiche les trois sha256.

Résultat :
- les fichiers `approval.json`, `approval.sig`, `approver.pem` et `b4-receipt.json` dans
  `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase10a-prod/batch4/input/pub-2/` ;
- une ligne de plus dans le registre `…/phase10a-prod/batch4/approval-references.tsv`.

L'enveloppe est valable **12 heures**. Faites les étapes 5 et 6 dans ce délai. Sinon, refaites une enveloppe avec un
nouveau nom (`pub-3`).

L'enveloppe doit contenir :
- `manifestDigests` = `[758206a9…, <nouveau manifeste>]` ;
- `subjectSha256` = `PACKAGE_SHA256` de la fiche ;
- `audioGateSha256` = `AUDIO_GATE_SHA256` de la fiche ;
- `approvalReference` = `P10A-B4-pub-2-<date UTC>`.

Phrase d'autorisation : « J'approuve la publication du paquet <mois> (paquet <PACKAGE_SHA256>, médias
<NEW_MANIFEST_SHA256>, porte audio <AUDIO_GATE_SHA256>) sous la référence pub-2. »

En cas de refus : ne modifiez rien et rapportez le message. Un refus ne signe rien et n'écrit rien.

## 5. Entrée d'opérateur `pub-2`

MAC :
```sh
bash "$K/owner-transfer-b4.sh" input --release "$REL" --package "$PKG" --name pub-2
```
Avant toute copie, il vérifie à nouveau l'enveloppe avec le vérificateur de production (signature, clé, liste,
expiration) et son reçu. Après la copie, il compare automatiquement sur WEB les empreintes des sept fichiers clés et le
nombre de fichiers. Il doit finir par `INPUT-OK <n>`, puis afficher la ligne à taper sur WEB (session `ssh -t`) :
```sh
sudo bash /home/ubuntu/teka-incoming/batch4/web-install-b4.sh input pub-2
```

## 6. Publication (AUTH-PUBLISH-4), WEB, en dehors des heures de jeu du foyer

Dans la session `ssh -t` (la commande `--execute` vous demande de taper une phrase) :
```sh
ROOT=/srv/tootiye/production; D=$ROOT/kit-teka/teka-dbops.sh
SHA=<SHA_VERSION_10A>
MIG=$(sudo grep -E '^MIGRATOR_IMAGE_ID=' $ROOT/releases/approved/$SHA.env | cut -d= -f2-); echo "$MIG"
OP=--confirm=op-${MIG:7:12}; DBC=--confirm=db-${MIG:7:12}
P="publish --operator proprietaire-teka --package /v2in/package --audio-gate /v2in/audio-gate.json --audio-state /v2in/acceptance-state.json --media-store /srv/teka-v2-release-media"
sudo $D --root $ROOT v2-operator $SHA pub-2 $OP --dry-run -- $P
sudo $D --root $ROOT v2-operator $SHA pub-2 $OP -- $P
sudo $D --root $ROOT v2-operator $SHA pub-2 $OP -- $P --database teka_production --execute \
  --approval /v2in/approval.json --signature /v2in/approval.sig --approver-key /v2in/approver.pem     # tapez : publish teka_production
```
- Le deuxième appel (essai) doit afficher :
  - `subjectSha256` = `PACKAGE_SHA256` ;
  - `newManifestSha256` = `NEW_MANIFEST_SHA256` ;
  - `audioGateSha256` = `AUDIO_GATE_SHA256` ;
  - `editions` = `EDITIONS` de la fiche.
- Attendu à l'exécution : `published` = `EDITIONS` (25 pour le paquet r5). Les 24 éditions pilotes ne changent pas.
- Arrêt sur :
  - `approval_mismatch` (la liste a changé depuis la signature : refaites une enveloppe `pub-3`) ;
  - `manifest_*` ;
  - `audio_*` ;
  - `approver_key_unpinned` ;
  - `approval_expired` ;
  - `confirmation_mismatch`.

Phrase d'autorisation : « J'autorise la publication en production du paquet <mois> avec l'enveloppe pub-2. »

## 7. Registre et sauvegarde des médias

1. MAC, hors ligne :
   ```sh
   cd "$R" && node_modules/.bin/tsx scripts/v2/package-builder/cli.ts ledger --package "$PKG" \
     --ledger /Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase10a/content/release/ledger-after-pilot.json \
     --out /Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase10a-prod/batch4/pins-after-publish.json
   cmp /Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase10a-prod/batch4/pins-after-publish.json \
     /Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase10a/content-r2/release/ledger-after-sept-rest-r5.SIMULATED.json
   ```
   `cmp` ne doit rien afficher (paquet r5 ; `ledger-after-pilot.json` doit être le registre de production après
   le lot 3).
2. Couverture des médias :
   - DB : exactement comme `docs/v2-phase09b/BATCH-3.md` B3-9 étape 1 (liste requise lue en lecture seule). Elle doit
     maintenant contenir **deux** empreintes, `758206a9…` et le nouveau manifeste ;
   - WEB : `docs/v2-phase10a/BACKUP-INSTALL.md` § W10 ;
   - puis le contrôle `covered: true`.

Phrase d'autorisation : « J'autorise la sauvegarde des médias après la publication du lot 4 (W10). »

## 8. Extension du programme (AUTH-PROGRAMME-EXTEND), WEB, en dehors des heures de jeu du foyer

**`extend` ne demande aucune enveloppe signée.** C'est une commande du migrateur (`teka-dbops.sh migrator`, rôle
`teka_migrator`), avec la confirmation `db-` de l'image du migrateur, comme `pilot-programme record` au lot 3.
`scripts/db/production/run-lib.ts` n'accepte pour `extend` que `--last-lesson-date`, `--recorded-by`, `--reference`,
`--allow-missing` et `--execute` (`--allow-unpublished` est désormais refusé, TD-88). Votre autorisation est la phrase ci-dessous.

**Arrêt avant cette étape si l'un de ces points manque** (`extend` ne peut pas être défait : la fenêtre ne se raccourcit
pas, et `record` exige les interrupteurs fermés) :
- l'étape 6 a affiché `published` = `EDITIONS` ;
- l'étape 7 a donné `covered: true` ;
- l'essai avec `--allow-missing` ci-dessous affiche `previous` = 2026-09-01 / 2026-09-11 / 2026-12-12, `publishedThrough` =
  2026-09-23 (paquet r5, toutes classes inscrites : le plus petit des derniers jours publiés, celui de GS), et
  `coverage.missing` = exactement la liste `AM`.

1) Sur le Mac, avant la session (lecture seule, aucune base) : la liste candidate, dérivée du paquet gelé
(`PROGRAMME-EXTENSION.md` §10.3) :
```sh
cd "$R" && node_modules/.bin/tsx scripts/db/production/allow-missing-from-package.ts --package "$PKG/package.json" --to 2026-09-30
```
Pour le paquet r5 et les trois classes, elle affiche 14 paires et la dernière ligne
`--last-lesson-date 2026-09-30 --allow-missing PS:2026-09-14,PS:2026-09-15,GS:2026-09-15,MS:2026-09-18,GS:2026-09-18,PS:2026-09-22,GS:2026-09-24,GS:2026-09-25,MS:2026-09-28,GS:2026-09-28,MS:2026-09-29,GS:2026-09-29,PS:2026-09-30,GS:2026-09-30`.
Si le foyer n'a pas d'enfant dans une classe, la production refuse les paires de cette classe : relancez avec
`--grades <classes inscrites>`.

Puis, dans la session `ssh -t`, avec `ROOT`, `D`, `SHA` et `DBC` de l'étape 6 :
```sh
REF="Phase 10-A lot 4, extension au 2026-09-30, décision du $(date -u +%F)"
# 2) essai à blanc SANS --allow-missing : il refuse (programme_unpublished) et son message nomme les paires réellement
#    manquantes des classes inscrites. Elles doivent égaler la liste candidate de l'étape 1 (sinon : arrêt et rapport).
sudo $D --root $ROOT migrator $SHA $DBC -- pilot-programme extend --last-lesson-date 2026-09-30 --recorded-by proprietaire-teka --reference "$REF"
AM="<la liste --allow-missing de l'étape 1, identique aux paires nommées par l'essai 2>"
sudo $D --root $ROOT migrator $SHA $DBC -- pilot-programme extend --last-lesson-date 2026-09-30 --allow-missing "$AM" --recorded-by proprietaire-teka --reference "$REF"
sudo $D --root $ROOT migrator $SHA $DBC -- pilot-programme extend --last-lesson-date 2026-09-30 --allow-missing "$AM" --recorded-by proprietaire-teka --reference "$REF" --execute
sudo $D --root $ROOT migrator $SHA $DBC -- pilot-programme verify
```
- `--allow-missing` doit correspondre exactement aux paires manquantes : une paire en trop ou en moins est refusée.
  Seules les classes où un enfant est inscrit comptent. Les dates après le 2026-09-30 sont refusées par le code
  (autorisation limitée à septembre).
- Une requête du foyer en cours pendant `extend` n'a jamais été testée. Faites-le quand personne ne joue.
- Copiez la ligne `previous` et la nouvelle ligne dans `docs/v2-phase09b/PRODUCTION-LOG.md`, dans la même entrée.

Phrase d'autorisation : « J'autorise l'extension du programme pilote jusqu'au 30 septembre 2026, avec exactement les dates sans
leçon publiée affichées par l'essai à blanc (--allow-missing <liste>, interrupteurs ouverts). »

## 9. Arrêt et retour en arrière

- **Avant l'étape 6**, rien n'est changé en production : il suffit de ne pas continuer. Une enveloppe non utilisée expire
  après 12 heures. Les médias installés à l'étape 2 restent sans effet tant que rien ne les publie.
- **Arrêter l'expérience des familles**, sans rien effacer : `BATCH-3.md` §7, première ligne (`switches --state off`
  avec une entrée déjà installée, par exemple `cal-1`, et `$OP` de l'étape 6). Aucune enveloppe n'est nécessaire.
- **Revenir à l'application 91922b75** : `PROGRAMME-EXTENSION.md` §6 « Rollback ». Après l'extension, l'ancienne
  application montre des jours vides au-delà des dates publiées.
- Une publication ne se retire pas par une commande de ce kit. Une correction est une nouvelle version de contenu.

## 10. Test local du kit (aucune clé du propriétaire, aucun accès production)

```sh
nohup bash docs/v2-phase10a/batch4/tests/kit-check.sh /Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase10a/kit/<run> > /Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase10a/kit/<run>.nohup 2>&1 &
```
Il lance le vrai `owner-envelope-b4.sh` avec les variables `TEKA_B4_TEST_ONLY_*` (clé jetable marquée
`THROWAWAY-TEST-KEY`, lecture de la liste remplacée par la même requête sur une base jetable). En mode test, le script
refuse votre dossier de clé et l'empreinte de production, et écrit « FICTIF » dans l'enveloppe. Sans ces variables, il est
en mode production et n'accepte que votre clé.

Le même test lance aussi, sans les modifier :
- les deux lectures distantes en lecture seule (`B4_DBREAD`, `B4_WEBREAD` de `lib-b4.sh`), avec `hostname`, `psql` et `ls`
  simulés ;
- `web-install-b4.sh`, en root dans un conteneur Linux jetable sans réseau (nom d'hôte `vps-fd370808`) ;
- `owner-transfer-b4.sh media`, avec `ssh` et `scp` remplacés par `docker exec` et `docker cp` vers ce conteneur.

Il n'a jamais touché les vrais serveurs.
