# Phase 09-B, batch 3: publication of the 24 pilot lessons, then activation for the owner's household only

Prepared 2026-12-12. PREPARATION ONLY: nothing here was run in production, and nothing was pushed. Each production step
is run by the coordinator or the owner, under the owner's authorization for that step (CLAUDE.md, `DEVELOPMENT_WORKFLOW.md`
§0.5). The commands were checked against the code at `91922b75`. §8 lists what was exercised locally and what was not.

Notation: `W` = WEB `vps-fd370808` (51.222.220.78), `DB` = `vps-34a67c11` (51.222.220.79), `MAC` = the owner's Mac.
```sh
ROOT=/srv/tootiye/production; T=$ROOT/kit-teka/teka-release.sh; D=$ROOT/kit-teka/teka-dbops.sh
SHA=91922b753d8dac55d56b9dba1085733b1e2eaada
# Image IDs on WEB are MANIFEST digests (releases/approved/$SHA.env, verified after AUTH-LOAD), NOT the config digests.
# Every --confirm prefix is "<kind>-" + characters 8..19 of the IMAGE ID (teka-dbops.sh migrator_image: ${mig:7:12};
# teka-release.sh v2-enable: ${id:7:12}).
#   MIGRATOR_IMAGE_ID   sha256:2a5830ee7b317eb24322f3fb724dd45ca768c482b7723653c8f5caa3c3acf5c5  (MIGRATOR_CONFIG_DIGEST sha256:3c8e5a0d363d…)
#   WEB_IMAGE_ID        sha256:0ee507805f5cfb6b999cc8d814777bbb81ab06d02c76b88114225e3c2355e643  (WEB_CONFIG_DIGEST sha256:39091bb644f3…)
OP=--confirm=op-2a5830ee7b31      # v2-operator: MIGRATOR_IMAGE_ID 2a5830ee7b31… (config digest 3c8e5a0d… is NOT used)
DBC=--confirm=db-2a5830ee7b31     # migrator: same MIGRATOR_IMAGE_ID
WEBIMG=sha256:0ee507805f5cfb6b999cc8d814777bbb81ab06d02c76b88114225e3c2355e643   # WEB_IMAGE_ID (config digest 39091bb6…)
V2C=--confirm=v2-0ee507805f5c     # v2-enable: WEB_IMAGE_ID 0ee507805f5c… (config digest 39091bb6… is NOT used)
B3=/Users/Apple/.codex/worktrees/teka-v2-p09a-app/teka_edu/docs/v2-phase09b/batch3     # on MAC
```
Fixed values:

| Value | |
|---|---|
| Package | `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a1/release/pilot-package-bd220d6a/release/` (package.json, manifest.json, release-manifest.json, 443 media) |
| packageSha256 (publish subject) | `e164344b8049997292addb316d56b872ad4333a5e2ad2588fc9cea89ec5791a1` |
| mediaManifestSha256 (`M`) | `758206a9e8495afb3c141ad42d12e64024f5da1b64f58598a0f4ad3cf69fc8c4` |
| audioGateSha256 | `5410343c0b24bf9af290fb3fc6e5235b9c0dc01b6a155b4fcf1fddd764d73ff5` (`freeze-final-11/audio-gate-pilot.json`) |
| acceptance state | `01290627f4ffd16b931ba26ad63a4bd90ed49a28833259f89cff2efeae03017e` (`freeze-final-11/acceptance-state.json`) |
| calendar subject | `5385983bf3326fb80f2bbfc028cfdac968f7234f421df7c81657835c0654d1a2` (foundations package of 91922b75, release `fr-cycle1-2026-2027`) |
| activate read-only subject | `edaf013715612c57bef81de0aaf5c3404846583c7745b002e6e83700a39170f5` |
| activate on subject | `6f70fd75f9400928ed35e175a0f319c839cb0ab4f7e739f2dbe2b78f092fe7e3` |
| invite subject | depends on the household UUID: `digestOf({action:"invite", householdId, timeZone:"Africa/Kinshasa"})`, printed by `envelope-tool.ts subject invite` and by the tool's dry run |
| `--operator` (and the envelope's `operator`) | `proprietaire-teka` |
| cluster system identifier | `7697312740553973564`: the sealed `canonical_production` purpose row in the 2026-12-11 read-only identity capture (`teka_edu-evidence/phase09a2-prod/db-identity/01-identity.txt`). Confirmed again at B3-2. |

Helper scripts (`docs/v2-phase09b/batch3/`):
- `owner-approver-key.sh`: MAC, owner. Creates the key once.
- `owner-envelope.sh`: MAC, owner. Writes, signs and verifies one envelope.
- `envelope-tool.ts`: called by the previous script. Uses the release code to compute subjects, write envelopes and verify them.
- `owner-transfer.sh`: MAC, owner. Copies files to W's drop zone only.
- `web-install.sh`: W, root. Installs the media or an operator input in the exact layout the tools require.

## 0. Preconditions (stop if any one is missing)

1. Batch 2 is done and its results are recorded in `PRODUCTION-LOG.md`:
   - migration to `0032_v2_pilot_programme`, with `v1Unchanged: true`;
   - deploy of `$WEBIMG` (WEB_IMAGE_ID `0ee50780…`, config digest `39091bb6…`) with V2 OFF;
   - AUTH-GRANT (§9a grants to `teka_preflight`);
   - AUTH-RO-3 `covered: true`;
   - AUTH-RO-4 green: 0 households, every switch false.
2. The AUTH-TOOL-CONF gap is closed, as the batch 2 migration already needed it. `$ROOT/kit-teka/compose.migrator.yaml` is the 91922b75 file (`cec68b8e0f4012855c69eaa021389875906a06fb45b092b6d4dd26aae794e4a1`, not V1's `3de0f7ca…`), and the conf has `MIGRATOR_COMPOSE_SHA256=cec68b8e…`. `pilot-programme` (B3-10) runs through `teka-dbops.sh migrator`.
3. `sudo $T --root $ROOT status` shows the running image `$WEBIMG` (the WEB_IMAGE_ID `sha256:0ee50780…`; `teka-release.sh` and Docker report image IDs, not the config digest `39091bb6…`), release `$SHA` and `v2: disabled`. `sudo $D --root $ROOT status` shows no operation running.

## 1. Target configuration (W, root; B3-1 and B3-2)

**B3-1 [AUTH-V2KEY] (MAC, owner, once).** No production V2 approver key exists today.
- I searched `~/.config`, `~/.ssh`, the evidence tree and the repo docs.
- The only release keys are the SSH release-approval key `~/.ssh/teka_release_approval_ed25519` (used by `ssh-keygen -Y`, OpenSSH format) and `~/.config/teka-release/teka-release.pub` (ECDSA). Neither is a PEM Ed25519 SPKI key for `verifyProductionApproval`.
- The rehearsal keys under `teka_edu-evidence/phase07b-ops/**/approver-keys` are synthetic and must never be used.

The owner runs, in Terminal:
```sh
bash $B3/owner-approver-key.sh
```
- `openssl` prompts for a new passphrase twice, then once more. Only the owner types it.
- The script writes `~/.config/teka-v2-approver/approver-ed25519.key.pem` (encrypted PKCS#8, mode 600), `approver-ed25519.pub.pem` and `pin.txt`.
- It prints `V2_APPROVER_KEY_SHA256=<64 hex>` = sha256 of the public key's SPKI DER, i.e. `openssl pkey -pubin -in approver-ed25519.pub.pem -outform DER | shasum -a 256`.

Owner sentence: « Je crée la clé d'approbation V2 de production ; voici son empreinte : <pin>. »

**B3-2 [AUTH-CONF] (W, root; a configuration write).** First confirm the identifier on DB (read-only):
```sh
sudo -u postgres psql -X -A -t -d teka_production -c "select system_identifier from pg_control_system()"   # expect 7697312740553973564
```
Then on W, back up the conf and add exactly these lines. Each key must appear once; if a key already exists, check its value instead of adding a second line.
```sh
sudo cp -p $ROOT/teka-release-target.conf $ROOT/teka-release-target.conf.bak-batch3
sudo grep -nE '^(V2_OPERATOR_COMPOSE_SHA256|DBOPS_EXPECTED_SYSTEM_IDENTIFIER|V2_APPROVER_KEY_SHA256|V2_MEDIA_ROOT|V2_OVERLAY_SHA256|V2_COMMON_MANIFEST_SHA256|MIGRATOR_COMPOSE_SHA256)=' $ROOT/teka-release-target.conf
sudo tee -a $ROOT/teka-release-target.conf >/dev/null <<'EOF'
V2_OPERATOR_COMPOSE_SHA256=322ba32ca81691f6240fdb95819beb04f0508820081155766f0af75b45373186
DBOPS_EXPECTED_SYSTEM_IDENTIFIER=7697312740553973564
V2_APPROVER_KEY_SHA256=<pin from B3-1>
V2_MEDIA_ROOT=/srv/tootiye/production/media/v2-release
V2_OVERLAY_SHA256=93bb0c4d58730d8dbd62ed06a3e447e6e70b9ecda83514a79515622930abf755
EOF
sudo sha256sum $ROOT/kit-teka/compose.migrator-v2.yaml $ROOT/kit-teka/compose.v2-release.yaml   # 322ba32c… / 93bb0c4d…
sudo $D --root $ROOT status    # no "NOT configured" line left
sudo $T --root $ROOT status    # still v2: disabled
```
Where each value comes from:
- v2-enable also checks that `$WEBIMG` equals `WEB_IMAGE_ID` in `releases/approved/$SHA.env`, the recorded current image, the running container's image and `TEKA_PROD_IMAGE` in `teka.env`. Passing the config digest `39091bb6…` is refused.
- `V2_OPERATOR_COMPOSE_SHA256`: sha256 of `deploy/ovh/compose.migrator-v2.yaml` at 91922b75.
- `V2_OVERLAY_SHA256`: sha256 of `compose.v2-release.yaml` at 91922b75. `teka-release.sh` requires it together with `V2_MEDIA_ROOT` (lines 167–170 and 484–487); the coordinator's list did not name it.
- `V2_MEDIA_ROOT`: the path already used in `PRODUCTION-RUNBOOK.md` and the media-backup unit.
- `V2_COMMON_MANIFEST_SHA256`: leave unset. It is optional; the shared common bundle is not part of this release, and every local rehearsal ran without it.

The conf must stay root-owned and not group- or world-writable.

**Media root layout** (`media_root_ok` and `v2_media_ok`, which apply the same rules):
- `$V2_MEDIA_ROOT/` holds ONLY directories named by a 64-hex manifest digest. Here that is exactly one, `758206a9…/`, containing `manifest.json` plus the 443 media files: 444 entries, 65 MB.
- No other entry is allowed: no `release-*.json` (the builder's `install` writes these next to the digest directories; they are refused), no `.partial-*`, no symlink.
- Everything is owned by root, with directories 755 and files 644. The operator container runs as 1000:1000, so `verifyManifestStore` sees a store it cannot write, as required.
- `manifest.json` hashes to the directory name.

## 2. Media installation (B3-3 [AUTH-MEDIA], W write)

MAC (owner). This copies `manifest.json` and the 443 media files, plus `web-install.sh`, to the drop zone, then checks every hash on W:
```sh
bash $B3/owner-transfer.sh media
```
It must end with `MEDIA-OK 444`.

W (root):
```sh
sha256sum /home/ubuntu/teka-incoming/batch3/web-install.sh    # = the sha256 of docs/v2-phase09b/batch3/web-install.sh in the merged commit
sudo bash /home/ubuntu/teka-incoming/batch3/web-install.sh media
```
The script:
- re-checks every hash;
- copies into `$ROOT/media/.v2-staging-<M>` and seals it (root:root, 755/644);
- moves it with one rename to `$ROOT/media/v2-release/<M>`;
- never overwrites an existing target and never changes the mode of an existing directory.

**Check:** the `--dry-run` launcher call at B3-6 runs `media_root_ok`. Expected: `DRY RUN: would run v2operator …` and no `REFUSED`.

**Overlay check:** at B3-12, `v2-enable --dry-run` runs `v2_overlay_ok` (the overlay file's bytes equal `V2_OVERLAY_SHA256`) and `v2_media_ok`.

**Stop line:** any `REFUSED`, or a count other than 444.

The calendar is NOT a file to install. `calendar` publishes the foundations package that is baked into the migrator image (`content/v2/foundations`, subject `5385983b…`), so nothing is copied for it.

## 3. Owner identifiers, envelopes, operator inputs

**B3-4 [AUTH-RO-ID] (DB, owner; a read-only session that reads the owner's own account and household rows; its own authorization).** `teka_preflight` cannot read auth or household rows, which are under RLS and not granted, so this read is done as the cluster owner:
```sh
read -r -p "Adresse e-mail du compte propriétaire : " EMAIL
sudo -u postgres psql -X -A -F ' | ' -d teka_production -v email="$EMAIL" <<'SQL'
BEGIN READ ONLY;
SELECT u.id AS actor_user_id, m.household_id, m.role, m.status AS membership, h.status AS household,
       (SELECT count(*) FROM public.child_profile c WHERE c.household_id = m.household_id AND c.archived_at IS NULL) AS children
  FROM public.auth_user u
  JOIN public.household_membership m ON m.user_id = u.id AND m.ended_at IS NULL
  JOIN public.household h ON h.id = m.household_id
 WHERE u.email = lower(:'email');
ROLLBACK;
SQL
```
- Expected: exactly ONE row, with role `owner`, membership `active` and household `active`.
- `actor_user_id` → the publish envelope's `actorUserId`. It is the owner's `auth_user.id`, recorded as `created_by_user_id` and `actor_user_id` of the 24 editions; there is no FK to auth_user.
- `household_id` → the invite.
- `children` tells whether child profiles already exist (see §5).

**Stop line:** zero rows, or more than one household. With more than one, the owner names the household to admit.

**Backup receipt before signing.** Every production envelope attests `attestsBackupReceipt: true`. Immediately before B3-5, take a fresh snapshot and validate it exactly as in BATCH-2 step 4 (AUTH-SNAP: `systemctl start teka-db-snapshot.service` outside 01:45–02:15 UTC, then `teka_backup_receipt.py validate` → RECEIPT VALID). Record the ciphertext sha256 in the log.

**B3-5 [AUTH-SIGN-1] (MAC, owner): calendar and publish envelopes.**
```sh
bash $B3/owner-envelope.sh calendar
bash $B3/owner-envelope.sh publish <actor_user_id from B3-4>
bash $B3/owner-transfer.sh input cal-1
bash $B3/owner-transfer.sh input pub-1
```
`owner-envelope.sh` steps:
- refuses if the repo tree differs from 91922b75 under `scripts/v2 scripts/operator src content/v2`, or if the pin differs from `pin.txt`;
- writes `approval.json` (schema `teka-v2-release-approval-production/1`);
- signs its exact bytes: `openssl pkeyutl -sign -rawin`, Ed25519, passphrase prompt, key never copied;
- writes `approval.sig` (base64) and `approver.pem` (public key);
- verifies with `verifyProductionApproval` and prints the three sha256.

The resulting envelopes:
- **calendar**: `manifestDigests: null`, `actorUserId: null`, no `audioGateSha256`.
- **publish**: subject `e164344b…`, `manifestDigests: ["758206a9…"]` (this is the first production publication, so recorded + new = the new one), `actorUserId`, `attestsNoFictionalContent: true`, `audioGateSha256: "5410343c…"`.

Validity is 12 h (`approvedAt` is 1 minute in the past; the maximum allowed is 24 h): run B3-6 and B3-7 within it. The approval directories go to `teka_edu-evidence/phase09b-prod/batch3/input/<name>/`.

Owner sentence: « J'approuve la publication du calendrier et des 24 leçons pilotes (paquet e164344b…, médias 758206a9…, porte audio 5410343c…). »

W (root), per input:
```sh
sudo bash /home/ubuntu/teka-incoming/batch3/web-install.sh input cal-1
sudo bash /home/ubuntu/teka-incoming/batch3/web-install.sh input pub-1
```
Operator-input layout (`input_dir` rules: a plain name, root-owned, no group or world write, no symlink, not empty). It is mounted read-only at `/v2in`.
```
$ROOT/operator-input/cal-1/{approval.json, approval.sig, approver.pem}
$ROOT/operator-input/pub-1/{approval.json, approval.sig, approver.pem, audio-gate-pilot.json, acceptance-state.json,
                            package/{package.json, manifest.json, release-manifest.json, 443 media}}
$ROOT/operator-input/inv-1/…   $ROOT/operator-input/act-ro-1/…   $ROOT/operator-input/act-on-1/…   (3 files each)
```
The package keeps its media because `loadPackage` resolves every media reference in the package directory itself. `pub-1` therefore holds 451 files.

## 4. Operator commands (W, root; each `--execute` is a production write under its own authorization)

Pattern for every v2-operator action:
- (a) Launcher dry run (`--dry-run` before `--`). It checks the conf, compose pin, secrets, image, input directory and media root, and starts no container.
- (b) Tool dry run (no `--execute`). The container runs offline and prints `subjectSha256`, which must equal the envelope's.
- (c) Execute. The tool verifies the envelope (key pinned by the conf, signature, subject, operator, cluster identifier, expiry ≤ 24 h, backup attestation), then asks you to type `"<command> teka_production"`.

**B3-6 [AUTH-CALENDAR]**
```sh
sudo $D --root $ROOT v2-operator $SHA cal-1 $OP --dry-run -- calendar --operator proprietaire-teka
sudo $D --root $ROOT v2-operator $SHA cal-1 $OP -- calendar --operator proprietaire-teka            # subjectSha256 5385983b…
sudo $D --root $ROOT v2-operator $SHA cal-1 $OP -- calendar --operator proprietaire-teka --database teka_production \
  --execute --approval /v2in/approval.json --signature /v2in/approval.sig --approver-key /v2in/approver.pem   # type: calendar teka_production
```

**B3-7 [AUTH-PUBLISH]**
```sh
P="publish --operator proprietaire-teka --package /v2in/package --audio-gate /v2in/audio-gate-pilot.json --audio-state /v2in/acceptance-state.json --media-store /srv/teka-v2-release-media"
sudo $D --root $ROOT v2-operator $SHA pub-1 $OP --dry-run -- $P
sudo $D --root $ROOT v2-operator $SHA pub-1 $OP -- $P     # subject e164344b…, newManifest 758206a9…, audioGate 5410343c…, editions 24
sudo $D --root $ROOT v2-operator $SHA pub-1 $OP -- $P --database teka_production --execute \
  --approval /v2in/approval.json --signature /v2in/approval.sig --approver-key /v2in/approver.pem          # type: publish teka_production
```
Expected: 24 editions published, each with its `edition_approval` (`media_manifest_sha256 = 758206a9…`).

Refusals that stop the batch:
- `audio_*`;
- `manifest_store_*`, e.g. a writable store;
- `approval_*`;
- `approver_key_unpinned` (the pin in the conf differs from the key);
- `production_env`;
- `confirmation_mismatch`.

**B3-8 (MAC, offline).** Record the pins ledger for later builds:
```sh
npx tsx scripts/v2/package-builder/cli.ts ledger --package <package dir> --out /Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09b-prod/batch3/pins-after-publish.json
```

**B3-9 [AUTH-RO-5] media coverage.**
1. DB, read-only as `teka_preflight`, from the kit directory used at AUTH-RO-3:
   ```sh
   python3 -I teka_v2_backup_coverage.py --db "user=teka_preflight dbname=teka_production" --emit-required-media /home/ubuntu/b3-required-media.txt
   ```
   Expect `dbApprovedMediaManifests: 1`, and the file holds exactly `758206a9…`.
2. Copy that one-line file to W.
3. W, root: media backup with `--required-digests`. **Later batches (after Phase 10-A step W2): use `docs/v2-phase10a/BACKUP-INSTALL.md` § W10 instead; this root command is then refused (`repo_layout_invalid`).** This writes the backup repository; it needs the media-backup installation of FIRST-RELEASE §12c.
   ```sh
   sudo python3 -I /usr/local/lib/teka-edu-ops/media-backup/teka_media_backup.py backup --media-root /srv/tootiye/production/media/v2-release \
     --repo /srv/tootiye/backup/teka-media-backup/teka-v2-media --label batch3 --encrypt-to /etc/teka-edu-ops/media-backup-recipients.txt \
     --required-digests /home/ubuntu/b3-required-media.txt
   ```
4. Then:
   ```sh
   python3 -I teka_v2_backup_coverage.py --required-media /home/ubuntu/b3-required-media.txt --media-snapshot <repo>/snapshots/<UTC>.json
   ```
   Expect `covered: true`.

**Stop line:** not covered. If the media backup is not installed, RO-5 cannot pass: stop and report. Do not invite.

**B3-10 [AUTH-PROGRAMME]**: before any switch. `<D>` is the activation day (§6); it must be after 2026-09-11 and ≤ 2027-06-30.
```sh
sudo $D --root $ROOT migrator $SHA $DBC -- pilot-programme record --starts-on <D> --recorded-by "proprietaire-teka" --reference "Phase 09-B batch 3, pilote foyer du propriétaire, décision du <date>"
sudo $D --root $ROOT migrator $SHA $DBC -- pilot-programme record --starts-on <D> --recorded-by "proprietaire-teka" --reference "Phase 09-B batch 3, pilote foyer du propriétaire, décision du <date>" --execute
sudo $D --root $ROOT migrator $SHA $DBC -- pilot-programme verify
```
- The dry run connects as `teka_migrator`. It refuses if a switch is on (`switches_on`) or if 0032 is missing.
- `--execute` asks no typed phrase.
- Then run **AUTH-RO-6** on DB, exactly as in FIRST-RELEASE §13c. Expect `programme` = one row (id 1, 2026-09-01 … 2026-09-11, `starts_on` = `<D>`) and `switchesOn` = 0.

**B3-11 [AUTH-INVITE]** (MAC: `owner-envelope.sh invite <household_id>`, then `owner-transfer.sh input inv-1`; W: `web-install.sh input inv-1`)
```sh
I="invite --operator proprietaire-teka --time-zone Africa/Kinshasa"
sudo $D --root $ROOT v2-operator $SHA inv-1 $OP --dry-run -- $I
sudo $D --root $ROOT v2-operator $SHA inv-1 $OP -- $I                     # hidden prompt: household UUID; subjectSha256 = the envelope's
sudo $D --root $ROOT v2-operator $SHA inv-1 $OP -- $I --database teka_production --execute \
  --approval /v2in/approval.json --signature /v2in/approval.sig --approver-key /v2in/approver.pem    # household UUID, then: invite teka_production
```
Expected status: `invited`. The invitation date (Kinshasa civil date) also enters the pilot start (§6).

**B3-12 [AUTH-V2-ENABLE]** (web overlay; recreates the web container)
```sh
sudo $T --root $ROOT v2-enable $WEBIMG $SHA $V2C --dry-run    # $WEBIMG = WEB_IMAGE_ID 0ee50780… (config 39091bb6…); --confirm=v2-0ee507805f5c
sudo $T --root $ROOT v2-enable $WEBIMG $SHA $V2C
sudo $T --root $ROOT status      # v2 open; media /srv/tootiye/production/media/v2-release read-only
```
- This writes `releases/v2.env` with `TEKA_V2_RELEASE=canonical_pilot` and `TEKA_V2_RELEASE_CONFIRM=invited_households_only`.
- It consumes no approval.
- Every switch is still false, so families see V1.
- Then run `verify_public_edge.py --expect-release $SHA`.

**B3-13 [AUTH-SWITCH-RO]** (MAC: `owner-envelope.sh activate-read-only`, transfer and install `act-ro-1`)
```sh
R="switches --state read-only --operator proprietaire-teka --media-store /srv/teka-v2-release-media"
sudo $D --root $ROOT v2-operator $SHA act-ro-1 $OP --dry-run -- $R
sudo $D --root $ROOT v2-operator $SHA act-ro-1 $OP -- $R                  # subjectSha256 edaf0137…
sudo $D --root $ROOT v2-operator $SHA act-ro-1 $OP -- $R --database teka_production --execute \
  --approval /v2in/approval.json --signature /v2in/approval.sig --approver-key /v2in/approver.pem    # type: switches teka_production
```
- Activation refuses without 1–5 admitted households, without the published calendar, if a visible edition is not canonical and approved, or if the store does not verify.
- The envelope's `manifestDigests` must equal the recorded list `["758206a9…"]` exactly.

**B3-14 owner check, read-only.** See §5. Re-run AUTH-RO-6: expect `switchesOn` = 2.
- These are `published_read` and `family_read`.
- `family_enrollment_write` and `family_progress` stay false.

**B3-15 [AUTH-SWITCH-ON]**: only after the owner says the check is good. MAC: `owner-envelope.sh activate-on`, transfer and install `act-on-1`.
```sh
O="switches --state on --operator proprietaire-teka --media-store /srv/teka-v2-release-media"
sudo $D --root $ROOT v2-operator $SHA act-on-1 $OP --dry-run -- $O
sudo $D --root $ROOT v2-operator $SHA act-on-1 $OP -- $O                  # subjectSha256 6f70fd75…
sudo $D --root $ROOT v2-operator $SHA act-on-1 $OP -- $O --database teka_production --execute \
  --approval /v2in/approval.json --signature /v2in/approval.sig --approver-key /v2in/approver.pem    # type: switches teka_production
```
Going from off directly to on is refused (`switch_state`), so read-only must come first.

## 5. How the owner reaches V2

1. Go to `https://edu.tootiye.com` and sign in with the existing V1 owner account (same e-mail and password, plus MFA if enabled).
2. `/app` shows « Qui joue aujourd’hui ? » for an admitted household; a V1 household sees « Mes enfants ». Children are listed from the V1 household.
3. **Child profiles.** They are V1 profiles created by the owner, not by an operator. A child plays V2 only with an open V2 class (`teka_v2.child_grade_enrollment`: PS, MS or GS).
   - An existing child: open the child from « Qui joue aujourd’hui ? », choose « Classe de l’enfant », then « Confirmer la classe ».
   - A new child: « Ajouter un enfant » (`/app/enfants/ajouter`), first name, class, then « Créer le profil ». This creates the profile and its class together.
   - Both need the switches **on** (`family_enrollment_write`). Only the household owner can choose the class (« Seul le propriétaire du foyer peut choisir la classe de l’enfant. »).
   - In read-only (B3-14) the owner can only look: the chooser is visible, but a class cannot be chosen and progress is not recorded.
   - The add-child flow and the chooser are the ones exercised by the local browser rehearsal (`docs/v2-phase09a1/release/tools/browser/rehearsal.spec.ts`).
4. The page says « Programme pilote, jour N sur 9 : leçon du … ».

**Pilot day → lesson** (PILOT-ACCESS.md).
- start = the later of `starts_on` (= `<D>`) and the invitation's civil date in Kinshasa.
- Day N = the number of weekdays from the start up to today, minimum 1. A weekend start counts Sat, Sun and Mon as day 1.
- From day 9 onward the clock stays on 2026-09-11.
- A grade with no lesson on its date shows no plan that day.

| Day | Date | PS | MS | GS |
|---|---|---|---|---|
| 1 | 2026-09-01 | Bonjour, les objets d’Oka | Qui fait quoi dans la cour ? | Les mots précis d’Oka |
| 2 | 2026-09-02 | Une cuillère pour chaque bol | — (excluded) | La journée d’Oka dans l’ordre |
| 3 | 2026-09-03 | Les mots du jardin | Le panier d’Oka | Les coquillages d’Oka |
| 4 | 2026-09-04 | Le matin d’abord | À chacun son tour | La phrase de la pirogue |
| 5 | 2026-09-07 | Fais comme Oka dit | Le matin, le midi, le soir | Aider et attendre |
| 6 | 2026-09-08 | Les couleurs du marché | Autant de poissons | Où range-t-on les mots ? |
| 7 | 2026-09-09 | — (excluded) | La petite phrase longue | — (excluded) |
| 8 | 2026-09-10 | La tête, la main, le pied de la poupée | Grand, petit, rond | Le mot dans la phrase |
| 9 | 2026-09-11 | Je commence, je m’arrête | Qu’est-ce qui vient après ? | Parce qu’il pleut |

That is 24 lessons: 27 minus MS 09-02, PS 09-09 and GS 09-09.

## 6. Owner actions and sentences, in order

`<D>`: choose a weekday (2026-12-14 at the earliest). Invite on `<D>` or before, so that day 1 is `<D>`.

| # | Owner does / says | Stop line |
|---|---|---|
| 1 | B3-1: runs `owner-approver-key.sh`, gives the pin. « Je crée la clé d'approbation V2 ; empreinte <pin>. » | — |
| 2 | Authorizes B3-2 and B3-3: « J'autorise l'ajout des cinq lignes V2 à la configuration de WEB et l'installation des médias 758206a9… » | `REFUSED`; not 444 |
| 3 | B3-4: authorizes and runs the read-only identity query; gives the two UUIDs. « J'autorise la lecture de mon compte et de mon foyer. » | not exactly one row |
| 4 | Authorizes the backup snapshot; then B3-5: runs two `owner-envelope.sh` and two `owner-transfer.sh` commands. « J'approuve la publication du calendrier et des 24 leçons pilotes (paquet e164344b…, médias 758206a9…, porte audio 5410343c…). » | envelope verify fails |
| 5 | Authorizes B3-6 and B3-7: « J'autorise la publication en production du calendrier puis du paquet pilote. » | any refusal; not 24 editions |
| 6 | Authorizes B3-9: « J'autorise la sauvegarde des médias et le contrôle de couverture. » | not `covered: true` |
| 7 | Chooses `<D>` and authorizes B3-10: « Le programme pilote commence le <D> ; j'autorise son enregistrement. » | refusal; RO-6 not as expected |
| 8 | Signs and transfers the invite; authorizes B3-11: « J'invite mon foyer <household UUID> (Africa/Kinshasa). » | not `invited` |
| 9 | Authorizes B3-12: « J'autorise l'ouverture de V2 sur WEB (v2-enable), interrupteurs encore fermés. » | edge check red → `v2-disable` |
| 10 | Signs and transfers `activate-read-only`; authorizes B3-13: « J'autorise V2 en lecture seule pour mon foyer. » | refusal |
| 11 | B3-14: signs in and checks. « La vérification en lecture seule est bonne. » Or a stop. | any problem → rollback |
| 12 | Signs and transfers `activate-on`; authorizes B3-15: « J'autorise l'activation complète de V2 pour mon foyer. » | refusal |
| 13 | Confirms each child's class (§5) and plays day 1. | — |

## 7. Rollback (each step is its own action; no envelope is needed to close)

| Situation | Action |
|---|---|
| Stop the family experience, keep everything | `S="switches --state off --operator proprietaire-teka"; sudo $D --root $ROOT v2-operator $SHA <any installed input, e.g. cal-1> $OP -- $S --database teka_production --execute` (type `switches teka_production`). This needs no envelope. The v2-operator launcher still requires a valid input directory and media root. |
| Remove the household | `sudo $D --root $ROOT v2-operator $SHA inv-1 $OP -- revoke --operator proprietaire-teka --database teka_production --execute` (hidden household UUID, then `revoke teka_production`). This needs no envelope. |
| Close the web overlay | `sudo $T --root $ROOT v2-disable --confirm=v2-disable --dry-run`, then without `--dry-run`. |
| App problem | `sudo $T --root $ROOT rollback --confirm=rollback --dry-run`, then without (back to V1 `f3000c6b…`). |
| Programme row | Only after switches are off: `migrator $SHA $DBC -- pilot-programme remove --execute`. |
| Published editions | Stay. They are invisible with the switches off and no household. A correction is a new version through the builder, never a rewrite. |
| Media / conf | Leave them; they are inert while V2 is closed. The conf backup is `teka-release-target.conf.bak-batch3`. |

## 8. What was verified, and what was not

Verified locally (no production, no network beyond the Mac, synthetic throw-away key). Evidence: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09b-prod/batch3-local-exercise/`.

- **Production dry runs of the CLI at 91922b75** (an export of the commit) on the real package, gate and state:
  - calendar `5385983b…`;
  - publish `e164344b…`, `758206a9…`, `5410343c…`, 24 editions;
  - switches read-only `edaf0137…`, on `6f70fd75…`, off.
  - A store with writable permissions is refused (`manifest_store_writable`).
- **`owner-approver-key.sh` and `owner-envelope.sh`** for all five kinds, with a throw-away key in a scratch directory. The OpenSSL 4.1.1 Ed25519 `-rawin` signing works, and `verifyProductionApproval` accepts each envelope.
- **The real `v2-release.ts --production --execute` at 91922b75**, with the production environment (opt-in, `TEKA_ENV=production`, the identifier, the throw-away pin), the five envelopes and the paths given locally:
  - each envelope was accepted up to the typed confirmation; a wrong phrase gives `confirmation_mismatch` before any secret or database is touched;
  - negatives: the `on` envelope used for read-only → `approval_mismatch (subjectSha256)`; the invite with another time zone → `approval_mismatch (subjectSha256)`; an edited calendar envelope → `signature_invalid`.
- **`input_dir` and `media_root_ok`**, extracted verbatim from `teka-dbops.sh` at 91922b75:
  - they accept the layouts above;
  - they refuse `../x`, a group-writable input directory, and a `release-*.json` file in the media root.

Not verified:
- Anything on W or DB: the conf, the file modes as root on Linux, docker compose rendering, the real container, TLS and the database.
- `web-install.sh` and `owner-transfer.sh`: only `bash -n` was run. They need root on Linux and the SSH hosts.
- The pilot-programme command: it connects to production in its dry run, and the identity proof cannot be reproduced locally.
- The B3-4 SQL. It was written against the 0000/0003 schema and never run.
- The media backup and coverage commands of B3-9: whether the media backup is installed on W is unknown.
- `v2-enable` on this host.
- The pilot UI on the production build. The add-child, class and chooser flow was exercised only in the local browser rehearsal of 09-A.1.
- The cluster identifier `7697312740553973564` comes from a recorded read-only capture. B3-2 re-checks it.
- No independent reviewer has read this procedure. This is a self-check.
