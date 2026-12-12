# Phase 10-A: backup installation procedure (owner-authorized, step by step)

Written 2026-12-12 by Claude Code, branch `claude/v2-p10a-backup`. **Nothing here has been run in production.**
Design and reasons: [BACKUP-ARCHITECTURE.md](BACKUP-ARCHITECTURE.md).

Each step:

- names its host;
- says whether it is read-only;
- ends with a stop line and a rollback;
- carries the exact French sentence the owner types to authorize it (`DEVELOPMENT_WORKFLOW.md` § 0.5).

A step without its sentence is not run. Read-only steps (D0, W0, W5) still get a sentence, because they open a
session on a production host.

Hosts: WEB = `vps-fd370808`, DB = `vps-34a67c11`. Never `teka-rdc-*`. Never print a URL, a key, a recipient or the
contents of `/etc/teka-edu-ops/*.url`, `/root/.aws/*` or `media-offsite-aws-credentials`.

Files to transfer from this tree to WEB, into `/home/ubuntu/teka-p10a-backup/` (flat):

| File in this tree | Installed as |
|---|---|
| `scripts/v2/media-backup/teka_media_offsite.py` | `/usr/local/lib/teka-edu-ops/media-backup/teka_media_offsite.py` (0644) |
| `deploy/ovh/backup/teka_media_ops_check.py` | `/usr/local/lib/teka-edu-ops/media-backup/teka_media_ops_check.py` (0644) |
| `docs/v2-phase07c/ops/systemd/notify.sh` | `/usr/local/lib/teka-edu-ops/media-backup/notify.sh` (0755) |
| `docs/v2-phase07c/ops/systemd/teka-v2-media-{backup,offsite,offsite-check}.service`, `teka-v2-media-{heartbeat,alert}@.service`, `teka-v2-media-{backup,offsite-check}.timer` | `/etc/systemd/system/` (0644) |
| `docs/v2-phase10a/ops/systemd/teka-v2-media-backup.service.d/10-disk-guard.conf` | `/etc/systemd/system/teka-v2-media-backup.service.d/` (0644) |
| `docs/v2-phase10a/ops/media-offsite.env` | `/etc/teka-edu-ops/media-offsite.env` (0644) |
| `docs/v2-phase10a/ops/install-pins.sha256` | stays in the staging directory (checked by `install-check --pins`) |

`teka_media_backup.py` (`dd8972a8…`) is already installed and is **not** reinstalled. The pins file checks it.

---

## D0. DB, read-only: facts the design depends on

```sh
# 1. ovh-media-backup prune scope: which prefixes it lists or removes (expect media/footrdc|acturdc|sportrdc only)
sudo grep -nE 's3 (rm|ls)|media/|SITES|for site' /usr/local/sbin/ovh-media-backup.sh
# 2. how aws was installed on DB (WEB copies the method at W1)
command -v aws; aws --version; dpkg -S "$(readlink -f "$(command -v aws)")" 2>/dev/null || echo not-from-dpkg
# 3. bucket lifecycle (Teka DB rules of RECOVERY_RUNBOOK §12.2 step 1 present?) and the new prefix is empty
S3="sudo aws --profile ovh-db-backup --region eu-west-par --endpoint-url https://s3.eu-west-par.io.cloud.ovh.net"
$S3 s3api get-bucket-lifecycle-configuration --bucket ovh-vps-db-backups-2026 || echo no-lifecycle
$S3 s3 ls s3://ovh-vps-db-backups-2026/media/                    # top-level "folders" only
$S3 s3 ls s3://ovh-vps-db-backups-2026/media/teka-v2/ || echo empty
$S3 s3 ls s3://ovh-vps-db-backups-2026/postgresql/teka_production/daily/ | tail -1   # one key name for the W6 deny probe
```

Stop lines:

- The prune can touch `media/` beyond the three sites. Then use the prefix `teka-v2-media`: edit the two env lines and
  the two policy ARNs, recompute the pins, and get this document re-reviewed.
- `media/teka-v2/` is not empty.

Also record whether the lifecycle rules for `postgresql/teka_production/snap15/` and `daily/` exist. If they are
missing, see ARCHITECTURE R-11 (owner decision, not part of this procedure).

Rollback: none (read-only).

> « J'autorise l'étape D0 de Phase 10-A : lecture seule sur le serveur DB vps-34a67c11 (script ovh-media-backup, version
> d'aws, cycle de vie du bucket, listage des préfixes media/ et postgresql/teka_production/daily/), sans aucune
> modification. »

## O1. OVH Control Panel (owner only; no agent logs in)

1. Public Cloud project › Object Storage › **Users** › create the S3 user **`teka-media-push`**. It must not be the
   bucket's owner user; the IAM guide says implicit deny does not apply to the bucket owner. Generate its S3
   credentials. They are shown once: keep them on the clipboard for W4 only.
2. On that user's row, choose `…` › **Import a policy**, and import `docs/v2-phase10a/ops/ovh-s3-policy-teka-media-push.json`.
   The import replaces the default policy.
   - If OVH refuses the action names `s3:GetObjectVersion` / `s3:DeleteObjectVersion`, which are absent from its
     documented table, remove those two names from the file and import again.
   - Record that change: the W6 probes then decide whether versioned reads work.
3. Optional, for the Mac drill: create user **`teka-media-read`** and import `ovh-s3-policy-teka-media-read.json`.
   Its credentials go into the Mac's `~/.aws/credentials` under `[ovh-media-read]`, written through an editor, never
   printed. Disable or delete the key between drills if preferred.
4. Read the Object Storage rate and the bucket's current billed size (ARCHITECTURE § 7).

Stop line: OVH refuses the policy, or the user list shows that the new user owns the bucket.

Rollback: delete the user(s) in the Control Panel. Objects already pushed stay, under COMPLIANCE.

> « J'autorise la création dans le Control Panel OVH de l'utilisateur S3 teka-media-push avec la politique
> ovh-s3-policy-teka-media-push.json (écriture seulement sous media/teka-v2/, suppression interdite) [et de l'utilisateur
> teka-media-read avec ovh-s3-policy-teka-media-read.json], sans autre changement du bucket ovh-vps-db-backups-2026. »

## O2. Better Stack (owner only)

Create two heartbeats. Their URLs go to W4 through the clipboard.

| Heartbeat | Period | Grace |
|---|---|---|
| `Teka V2 media backup (daily 02:30 UTC)` | 1 day | 2 h |
| `Teka V2 media off-site (daily)` | 1 day | 3 h |

If the free plan refuses a second heartbeat, create only the first and use its URL in all four files at W4
(ARCHITECTURE § 6).

> « J'autorise la création de deux heartbeats Better Stack pour la sauvegarde média Teka V2 (sauvegarde quotidienne et
> copie hors site). »

## W0. WEB, read-only preflight

```sh
id teka-media-backup 2>/dev/null || echo user-absent                       # expect absent
sudo stat -c '%U:%G %a %n' /srv/tootiye/backup /srv/tootiye/backup/teka-media-backup /srv/tootiye/backup/teka-media-backup/teka-v2-media
sudo find /srv/tootiye/backup/teka-media-backup ! -user root | head -3     # expect nothing (root-created today)
sudo ls /srv/tootiye/backup/teka-media-backup/teka-v2-media/snapshots      # expect 2 snapshots
sudo stat -c '%U:%G %a %n' /etc/teka-edu-ops /etc/teka-edu-ops/media-backup-recipients.txt
sudo sha256sum /usr/local/lib/teka-edu-ops/media-backup/*                   # teka_media_backup.py = dd8972a8…
command -v aws || echo aws-absent
df -BM --output=avail,target /srv/tootiye/backup                            # record; must be >= 2048M + growth
sudo find /srv/tootiye/production/media/v2-release \( -type d ! -perm -o=rx \) -o \( -type f ! -perm -o=r \) | head -3   # expect nothing
ls /etc/systemd/system | grep -E 'teka-v2-media' || echo no-units          # expect no-units
systemctl --version | head -1                                               # expect >= 249 (OnSuccess=)
stat -c '%a %n' /srv /srv/tootiye /srv/tootiye/production /srv/tootiye/backup /etc/teka-edu-ops   # every one needs o+x
pgrep -af 'teka_media_(backup|offsite)' || echo none-running
```

Stop lines:

- The user already exists.
- Files in the repository are not owned by root, or a snapshot is unexpected.
- The installed tool's hash differs.
- The media root has entries that are not world-readable.
- Less than 2048 MiB is free.
- A backup is running.
- systemd older than 249: `OnSuccess=` would be ignored and the off-site copy would never run.
- Any of `/srv`, `/srv/tootiye`, `/srv/tootiye/production`, `/srv/tootiye/backup` or `/etc/teka-edu-ops` lacks `o+x`.
  W2 then also needs `chmod o+x` on that directory, and that goes into the W2 sentence. `/etc/teka-edu-ops` holds only
  0600 secret files, so `o+x` exposes no content.

> « J'autorise l'étape W0 de Phase 10-A : lecture seule sur le serveur WEB vps-fd370808 (propriétaires, modes,
> empreintes, espace disque, présence d'aws), sans aucune modification. »

## W1. WEB: install the `aws` CLI (only if W0 says `aws-absent`)

Use the method D0 found on DB:

- if `dpkg` owns it: `sudo apt-get install -y awscli`;
- otherwise: the official AWS CLI v2 installer, the same version as DB, with its checksum verified.

Then:

```sh
aws --version                                     # record the version
```

Install DB's **exact** version (risk R-13).

Stop lines:

- The package is not available. Stop and report; do not improvise another source.
- `command -v aws` resolves under `/snap`: snap confinement does not run under `NoNewPrivileges`, and `/snap/bin` is
  not on the systemd PATH.

Rollback: `sudo apt-get remove -y awscli`, or remove `/usr/local/aws-cli` and its two links.

> « J'autorise l'installation du client aws (même méthode que sur le serveur DB) sur le serveur WEB vps-fd370808. »

## W2. WEB: dedicated user and repository ownership

```sh
pgrep -af 'teka_media_backup' && { echo "a backup is running: stop"; exit 1; }
sudo useradd --system --user-group --home-dir /nonexistent --no-create-home --shell /usr/sbin/nologin teka-media-backup
sudo chown -R teka-media-backup:teka-media-backup /srv/tootiye/backup/teka-media-backup
sudo chmod 0700 /srv/tootiye/backup/teka-media-backup
R=/srv/tootiye/backup/teka-media-backup/teka-v2-media; T=/usr/local/lib/teka-edu-ops/media-backup
sudo -u teka-media-backup python3 -I $T/teka_media_backup.py check-repo --repo $R --require-encrypted   # exit 0
sudo -u teka-media-backup python3 -I $T/teka_media_backup.py verify --repo $R --snapshot all            # exit 0
sudo -u teka-media-backup python3 -I $T/teka_media_backup.py compare --repo $R --snapshot latest \
  --tree /srv/tootiye/production/media/v2-release --expect-snapshot-sha256 <snapshotSha256 recorded at AUTH-RO-5 (e306cb56…)>  # exit 0
```

Stop line: any exit code other than 0.

Rollback:

```sh
sudo chown -R root:root /srv/tootiye/backup/teka-media-backup && sudo userdel teka-media-backup
```

The bytes are never touched.

> « J'autorise l'étape W2 de Phase 10-A sur le serveur WEB vps-fd370808 : création de l'utilisateur système
> teka-media-backup (sans shell) et changement de propriétaire (chown -R) du dépôt /srv/tootiye/backup/teka-media-backup,
> puis vérifications check-repo, verify et compare (elles peuvent créer le fichier .lock et nettoyer tmp/), sans modifier
> aucun objet, index, instantané ni média. »

## W3. WEB: install the tools and units (nothing enabled, nothing started)

```sh
cd /home/ubuntu/teka-p10a-backup
T=/usr/local/lib/teka-edu-ops/media-backup
sudo install -m 0644 -o root -g root teka_media_offsite.py teka_media_ops_check.py $T/
sudo install -m 0755 -o root -g root notify.sh $T/
sudo install -m 0644 -o root -g root teka-v2-media-backup.service teka-v2-media-backup.timer \
  teka-v2-media-offsite.service teka-v2-media-offsite-check.service teka-v2-media-offsite-check.timer \
  'teka-v2-media-heartbeat@.service' 'teka-v2-media-alert@.service' /etc/systemd/system/
sudo install -d -m 0755 -o root -g root /etc/systemd/system/teka-v2-media-backup.service.d
sudo install -m 0644 -o root -g root 10-disk-guard.conf /etc/systemd/system/teka-v2-media-backup.service.d/
sudo install -m 0644 -o root -g root media-offsite.env /etc/teka-edu-ops/media-offsite.env
sudo systemctl daemon-reload
# First Linux verification of the Phase 10-A drop-in (the 07-C units passed both in the lab):
sudo systemd-analyze verify /etc/systemd/system/teka-v2-media-backup.service /etc/systemd/system/teka-v2-media-backup.timer \
  /etc/systemd/system/teka-v2-media-offsite.service /etc/systemd/system/teka-v2-media-offsite-check.service \
  /etc/systemd/system/teka-v2-media-offsite-check.timer
sudo systemd-analyze security teka-v2-media-backup.service teka-v2-media-offsite.service | tail -2
systemctl cat teka-v2-media-backup.service | grep -c 'ExecStartPre=.*disk-guard'   # 1
```

Stop lines:

- `verify` reports any error for these units.
- The exposure is clearly worse than in the lab (backup 0.2, off-site 1.2). Scores from another systemd version are
  only indicative: read the listed exposures, not only the score.

Rollback:

```sh
sudo systemctl disable --now teka-v2-media-backup.timer teka-v2-media-offsite-check.timer 2>/dev/null || true
sudo rm -f /etc/systemd/system/teka-v2-media-*.service /etc/systemd/system/teka-v2-media-*.timer
sudo rm -rf /etc/systemd/system/teka-v2-media-backup.service.d
sudo rm -f $T/teka_media_offsite.py $T/teka_media_ops_check.py $T/notify.sh /etc/teka-edu-ops/media-offsite.env
sudo systemctl daemon-reload
```

> « J'autorise l'étape W3 de Phase 10-A sur le serveur WEB vps-fd370808 : installation des outils, des unités systemd
> teka-v2-media-* et du fichier media-offsite.env aux empreintes de install-pins.sha256, sans activer ni démarrer
> aucune unité. »

## W4. WEB: secrets (the owner types or pastes them; nothing is printed or echoed)

```sh
E=/etc/teka-edu-ops
stty -echo                                                                # the pasted values are not shown on screen
sudo -v                                                                   # enter the sudo password BEFORE stty hides it
sudo sh -c "umask 077; cat > $E/teka-v2-media-backup-heartbeat.url"      # paste the URL of heartbeat 1, Enter, Ctrl-D
sudo install -m 0600 -o root -g root $E/teka-v2-media-backup-heartbeat.url $E/teka-v2-media-backup-alert.url
sudo sh -c "umask 077; cat > $E/teka-v2-media-offsite-heartbeat.url"     # heartbeat 2 (or heartbeat 1 again, see O2)
sudo install -m 0600 -o root -g root $E/teka-v2-media-offsite-heartbeat.url $E/teka-v2-media-offsite-alert.url
sudo sh -c "umask 077; cat > $E/media-offsite-aws-credentials"           # paste exactly the 3 lines below, Ctrl-D
#   [ovh-media]
#   aws_access_key_id = <teka-media-push key id>
#   aws_secret_access_key = <teka-media-push secret>
stty echo
```

Rollback:

```sh
sudo rm -f /etc/teka-edu-ops/teka-v2-media-*.url /etc/teka-edu-ops/media-offsite-aws-credentials
```

Then revoke the key in OVH.

> « J'autorise l'étape W4 de Phase 10-A : je dépose moi-même sur le serveur WEB vps-fd370808 les adresses des heartbeats
> et la clé S3 teka-media-push (fichiers root 0600), sans qu'elles soient affichées. »

## W5. WEB: installation check (read-only)

The staging directory is writable by `ubuntu`. Before using it, compare the pins file's SHA-256 with the value of
`docs/v2-phase10a/ops/install-pins.sha256` in the committed tree:

- Mac: `shasum -a 256 docs/v2-phase10a/ops/install-pins.sha256`;
- WEB: `sha256sum /home/ubuntu/teka-p10a-backup/install-pins.sha256`.

```sh
sudo python3 -I /usr/local/lib/teka-edu-ops/media-backup/teka_media_ops_check.py install-check --offsite \
  --pins /home/ubuntu/teka-p10a-backup/install-pins.sha256
```

Expect `"ok": true`, `problems: []`, `facts.offsite.prefix = media/teka-v2`, `retainDays = 400`, and `pinsChecked` = the
number of lines in the pins file. The tool never prints a key, URL or recipient.

Stop line: any problem.

Rollback: none (read-only).

> « J'autorise l'étape W5 de Phase 10-A : vérification en lecture seule de l'installation sur le serveur WEB
> vps-fd370808. »

## W6. WEB: prove the key's scope BEFORE any push (first contact of WEB with the bucket)

Run in **bash**: the `$A` pattern relies on bash word splitting.

```sh
A="sudo env AWS_SHARED_CREDENTIALS_FILE=/etc/teka-edu-ops/media-offsite-aws-credentials AWS_CONFIG_FILE=/dev/null \
  AWS_REGION=eu-west-par aws --profile ovh-media --endpoint-url https://s3.eu-west-par.io.cloud.ovh.net"
B=ovh-vps-db-backups-2026
# Allowed, no write:
$A s3 ls s3://$B/media/teka-v2/ ; echo "rc=$?"                                        # empty listing (rc 0 or 1), never AccessDenied
$A s3api head-object --bucket $B --key media/teka-v2/_probe/absent; echo "rc=$?"      # MUST be 404 Not Found (not 403)
$A s3api get-object-retention --bucket $B --key media/teka-v2/_probe/absent; echo "rc=$?"   # MUST be NoSuchKey (not AccessDenied)
# Must be refused:
printf 'teka deny probe\n' > /tmp/teka-deny-probe.txt
MD5=$(openssl md5 -binary /tmp/teka-deny-probe.txt | base64)
$A s3api put-object --bucket $B --key _teka-deny-probe/outside-prefix.txt --body /tmp/teka-deny-probe.txt --content-md5 "$MD5"; echo "rc=$?"   # MUST be AccessDenied
$A s3api head-object --bucket $B --key <daily key from D0>; echo "rc=$?"                                      # MUST be 403
$A s3api delete-object --bucket $B --key media/teka-v2/_deny-probe/never-existed; echo "rc=$?"               # MUST be AccessDenied
$A s3api delete-object --bucket $B --key media/teka-v2/_deny-probe/never-existed --version-id null; echo "rc=$?"   # MUST be AccessDenied
rm -f /tmp/teka-deny-probe.txt
```

**Stop lines:**

- Any "MUST be refused" probe succeeds.
- Any refusal is not an explicit AccessDenied (for example a 400 InvalidRequest is ambiguous).
- An "Allowed" probe returns AccessDenied, which would mean the key cannot do what the tool needs.

In any of these cases:

- revoke the key in OVH;
- delete the credentials file;
- report.

The probes are harmless if they do succeed. The outside put leaves a 16-byte object under `_teka-deny-probe/` (bucket
default GOVERNANCE 30 d). A delete leaves a delete marker on a key that never existed, which is never listed. Record
either case. Fallback: ARCHITECTURE § 4.3 option D, with a new decision.

Not provable without a write: a versioned HEAD of a real object. The first W7 put is that proof (ARCHITECTURE § 4.3).

Rollback: none (no write is expected).

> « J'autorise l'étape W6 de Phase 10-A : tests de portée de la clé teka-media-push depuis le serveur WEB vps-fd370808
> (un listage et deux lectures d'objets absents sous media/teka-v2/, et quatre essais qui doivent être refusés), sans
> aucune sauvegarde. »

## W7. WEB: first real run (backup + off-site copy), still without timers

```sh
sudo systemctl start teka-v2-media-backup.service            # oneshot: returns when backup + verify are done
systemctl show teka-v2-media-backup.service -p Result,ExecMainStatus          # success / 0
# The off-site unit is started by OnSuccess=: wait until it has an invocation, then until it is no longer running
# (the loop ends on success AND on failure: review finding 2).
until [ -n "$(systemctl show -p InvocationID --value teka-v2-media-offsite.service)" ]; do sleep 2; done
while s=$(systemctl is-active teka-v2-media-offsite.service); [ "$s" = activating ] || [ "$s" = active ]; do sleep 5; done
systemctl show teka-v2-media-offsite.service -p Result,ExecMainStatus         # success / 0 (anything else: stop)
systemctl show 'teka-v2-media-heartbeat@teka-v2-media-backup.service' 'teka-v2-media-heartbeat@teka-v2-media-offsite.service' -p Result   # success x2
sudo python3 -I -c 'import json;d=json.load(open("/var/lib/teka-v2-media-backup/last-run.json"));print(d["snapshot"],d["snapshotSha256"])'
sudo python3 -I -c 'import json;d=json.load(open("/var/lib/teka-v2-media-offsite/last-run.json"));print(d["ok"],d["pushed"],d["snapshotSha256"])'
journalctl -u 'teka-v2-media-*' --since -30min -o cat | grep -c betterstack   # 0 (no URL in the journal)
```

Record the `snapshotSha256` in the release record. The off-site value must be the same. The first push uploads about
5 objects, about 68 MB. Better Stack shows both heartbeats Up, with the same hash in the body.

Stop lines:

- Either unit fails.
- The two hashes differ.
- A URL appears in the journal.

If the off-site unit fails with a memory-protection error from `aws` (risk R-3: `MemoryDenyWriteExecute`), stop. The
relaxation `/etc/systemd/system/teka-v2-media-offsite{,-check}.service.d/20-mdwe.conf` containing
`[Service]` / `MemoryDenyWriteExecute=no` is a separate decision, with its own sentence.

Rollback:

- Nothing to undo locally: the repository is append-only, and the snapshot is valid.
- The objects already pushed stay, under COMPLIANCE, by design.
- To stop further runs: `sudo systemctl disable --now teka-v2-media-backup.timer` (not enabled yet at this point).

> « J'autorise l'étape W7 de Phase 10-A : premier lancement manuel de teka-v2-media-backup.service sur le serveur WEB
> vps-fd370808, avec la copie hors site vers s3://ovh-vps-db-backups-2026/media/teka-v2/ verrouillée en COMPLIANCE
> 400 jours (irréversible), et les deux heartbeats. »

## W8. WEB: enable the timers

```sh
sudo systemctl enable --now teka-v2-media-backup.timer teka-v2-media-offsite-check.timer
systemctl list-timers 'teka-v2-media-*' --no-pager          # next: 02:30–02:35 UTC daily; Sun 12:00–12:15 UTC
```

Next morning:

- both units `success`;
- heartbeats Up;
- `pushed` = 1 (the new snapshot only), unless media changed.

Rollback:

```sh
sudo systemctl disable --now teka-v2-media-backup.timer teka-v2-media-offsite-check.timer
```

Then Pause both heartbeats in Better Stack.

> « J'autorise l'activation des minuteries teka-v2-media-backup.timer (quotidienne, 02:30 UTC) et
> teka-v2-media-offsite-check.timer (hebdomadaire, dimanche 12:00 UTC) sur le serveur WEB vps-fd370808. »

## W9. Owner Mac: first media restore drill (then monthly)

H is the `snapshotSha256` in the latest Better Stack heartbeat body. Take it from Better Stack, never from the bucket.

```sh
cd <clean checkout of this tree>
D=$(mktemp -d "$HOME/teka-media-drill.XXXXXX")
ssh <WEB alias> sudo cat /var/lib/teka-v2-media-offsite/ledger.jsonl > "$D/ledger.jsonl"   # no secret: names, sizes, digests, versions
AWS_REGION=eu-west-par python3 -I scripts/v2/media-backup/teka_media_offsite.py pull --s3-bucket ovh-vps-db-backups-2026 --s3-prefix media/teka-v2 \
  --s3-endpoint https://s3.eu-west-par.io.cloud.ovh.net --aws-profile ovh-media-read \
  --to "$D/pulled" --expect-snapshot-sha256 H --ledger "$D/ledger.jsonl"                   # exit 0; note "snapshot" = NAME
python3 -I scripts/v2/media-backup/teka_media_backup.py verify --repo "$D/pulled" --snapshot NAME --deep \
  --identity "$HOME/.config/ovh-db-backup/identity.txt" --expect-snapshot-sha256 H         # exit 0 (identity read in place)
python3 -I scripts/v2/media-backup/teka_media_backup.py restore --repo "$D/pulled" --snapshot NAME --target "$D/restored" \
  --identity "$HOME/.config/ovh-db-backup/identity.txt" --expect-snapshot-sha256 H         # exit 0
python3 -I scripts/v2/media-backup/teka_media_backup.py compare --repo "$D/pulled" --snapshot NAME --tree "$D/restored" \
  --expect-snapshot-sha256 H                                                                 # exit 0
find "$D/restored" -type f | wc -l                                                           # = live file count
chmod -R u+w "$D" && rm -rf "$D"
```

Record in the release record:

- the date;
- H and NAME;
- the exit codes;
- the file count.

Without `teka-media-read`, run the same `pull` on DB with `--aws-profile ovh-db-backup` into a `mktemp -d` 0700
directory, then transfer that directory to the Mac. This needs its own sentence.

Stop line: any exit code other than 0. The production media and repository are not touched.

> « J'autorise l'exercice de restauration média Phase 10-A : lecture du registre d'envoi ledger.jsonl sur le serveur
> WEB vps-fd370808 (sudo cat, sans modification), puis sur mon Mac téléchargement en lecture seule depuis
> media/teka-v2/, vérification profonde avec ma clé age lue sur place, restauration dans un dossier jetable, puis
> suppression). »

**DB drill** (monthly, and before every migration), unchanged: fetch the newest `postgresql/teka_production/daily/`
object the established way (as for the 2026-12-11 drill, `teka_edu-evidence/phase09b-prod/drill/`), then:

```sh
python3 -I deploy/ovh/backup/teka_restore_rehearsal.py --encrypted <file> --key "$HOME/.config/ovh-db-backup/identity.txt" \
  --expected-sha256 <object sha256> --expected-system-identifier <recorded id> --evidence-out restore.json
```

Expect exit 0, the copy `closed`, and container and work directory removed.

> « J'autorise l'exercice mensuel de restauration de la base Teka Phase 10-A sur mon Mac, à partir de l'objet daily
> <clé>, dans un conteneur jetable hors ligne. »

## W10. Procedure change after every publication (replaces BATCH-3 step 3 for later batches)

Once W2 is done, root can no longer write the repository: a root run is refused (`repo_layout_invalid`, exit 3)
before anything is written. After each publication:

```sh
sudo -u teka-media-backup python3 -I /usr/local/lib/teka-edu-ops/media-backup/teka_media_ops_check.py disk-guard \
  --path /srv/tootiye/backup/teka-media-backup --min-free-mib 2048                     # exit 0, else stop (R-1)
sudo install -m 0444 -o teka-media-backup -g teka-media-backup /home/ubuntu/<required-media>.txt \
  /var/lib/teka-v2-media-backup/required-media-<UTC>.txt
sudo -u teka-media-backup python3 -I /usr/local/lib/teka-edu-ops/media-backup/teka_media_backup.py backup \
  --media-root /srv/tootiye/production/media/v2-release --repo /srv/tootiye/backup/teka-media-backup/teka-v2-media \
  --label publish --encrypt-to /etc/teka-edu-ops/media-backup-recipients.txt \
  --required-digests /var/lib/teka-v2-media-backup/required-media-<UTC>.txt         # record snapshotSha256
sudo systemctl start teka-v2-media-offsite.service     # push the new root now rather than at 02:30
```

The coverage check (`teka_v2_backup_coverage.py --media-snapshot <repo>/snapshots/<UTC>.json`) only reads, and does
no ownership check. Run it as before, with plain `sudo`: the backup user cannot read a script or file under
`/home/ubuntu`, because the home directory is 0750.

`docs/v2-phase09b/BATCH-3.md` step 3, which runs the backup as root, is superseded by this section once W2 is done.
Run after W2, the old command is refused safely (`repo_layout_invalid`, exit 3) before anything is written. This runs inside the publication's own authorization; it adds no new
sentence.

## N. Teka in the nightly `ovh-db-backup.sh`: NOT recommended now (ARCHITECTURE § 5)

Nothing to run. If the owner decides otherwise, for example as an emergency fallback when the snapshot job is broken
for more than 24 h, the prepared path is `deploy/ovh/backup/README.md` §§ 3–4 (DB, root):

1. `teka_backup_include.py plan` (read-only: masked loop body, `set -e` position, exact diff, confirm token);
2. `preflight` (Teka-only dump to /dev/null);
3. `apply --confirm=include:<token>`;
4. state hygiene before and after.

Rollback: `rollback --confirm=rollback:<12 hex>`.

> « J'autorise l'ajout de teka_production à POSTGRES_DATABASES dans ovh-db-backup.sh sur le serveur DB vps-34a67c11
> via teka_backup_include.py (plan, preflight, puis apply avec le jeton affiché), en sachant que ces sauvegardes
> nocturnes ne sont jamais purgées. »

## Order and dependencies

D0 → O1, O2 → W0 → W1 (if needed) → W2 → W3 → W4 → W5 → W6 → W7 → W8 → W9.

- W2 can run alone: the daily backup still works manually, as `teka-media-backup`.
- Never run W7 or W8 before W6 passes.
- Never run any step between 01:45 and 02:15 UTC.

## R. Independent review (2026-12-12)

One fresh-context reviewer (a separate agent given the diff of commit `66cc43d7`, not the author's conclusions) read:

- the new tool and tests;
- the procedure and the architecture;
- the policies;
- the rehearsal script;
- the tools and 07-C units they rely on.

It ran the 20 ops-check tests (20/20). It did not run the rehearsal, did not use network, and contacted no server.

Its 10 confirmed findings (2 MAJOR, 8 MINOR), NIT items and 6 speculative items were all resolved in the
following commit:

| # | Finding | Resolution |
|---|---|---|
| 1 MAJOR | The policies lacked `s3:GetObjectVersion`; the tool always reads by version id | Added to both policies, plus Deny `s3:DeleteObjectVersion`. O1 fallback if OVH refuses the names. W6 no-write probes (404 / NoSuchKey / versioned delete). ARCHITECTURE § 4.3 corrected |
| 2 MAJOR | The W7 wait loop spun forever when the off-site unit failed | Waits for an InvocationID, then while `activating`/`active`; also checks both heartbeat results |
| 3 | install-check did not check that the user can traverse parent directories | `ancestors_searchable` → `path_not_traversable_by_backup_user`; W0 stop line on `o+x`; test added |
| 4 | Traceback on non-UTF-8 pins or a file vanishing during the walk | Usage error; vanished entries skipped; catch-all `internal_error` (type only); unreachable files reported; test added |
| 5 | W3 rollback after W8 left timer links | `disable --now` first |
| 6 | `grep -c disk-guard` printed 2 | Pattern `ExecStartPre=.*disk-guard` |
| 7 | W10 coverage as the backup user cannot read `/home/ubuntu`; BATCH-3 stale | Coverage with plain sudo; W10 states that it supersedes BATCH-3 step 3 |
| 8 | Disk-guard arithmetic confused the floor with the headroom | ≈ 1.8 GiB of new media trips it; R-1 decision point moved there; W10 runs the guard before a manual backup |
| 9 | Scope tests were cited as W7 | Now W6 everywhere |
| 10 | W9 and W2 sentences and the drop-in comment were inaccurate | Sentences and comment reworded |
| NIT | Pasted secrets were echoed; bash-only `$A`; security score comparison; pins file in a writable directory; vacuous wrong-pin assertion | `stty -echo`; "run in bash"; score is indicative only; the pins file's hash is compared before W5; the rehearsal asserts `snapshot_sha256_mismatch` |
| S1 | A compromised key could create costs nobody can remove | Accepted and stated as R-12 |
| S2 | aws CLI checksum defaults; snap-installed aws | R-13: exact DB version, two allowed env keys (tested); snap is a W1 stop line |
| S3 | systemd ≥ 249 needed | R-14 + W0 stop line |
| S4 | Ambiguous outside put | `--content-md5`; only an explicit AccessDenied counts |
| S5 | No region in the Mac pull | `AWS_REGION=eu-west-par` |
| S6 | Group branch vs `PrivateUsers` | Harmless for the 755/644 tree; noted here, no change |
