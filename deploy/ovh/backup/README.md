# Teka Edu: encrypted backup inclusion, pre-migration receipt, seal-aware restore (PREPARED, NOT AUTHORISED)

Nothing here has run against the DB VPS, the WEB VPS, the OVH bucket, a production key or any production database.
Each OWNER step needs the owner's separate, explicit authorisation for that step. Facts come from the dated handoff
(2026-11-18, `migration_ovhcloud/docs/handoffs/TEKA_EDU_OVHCLOUD_PRODUCTION_DEPLOYMENT_HANDOFF.md`) and the OVH
migration receipts. Re-check them read-only before use.

| Tool | Where | Changes anything? |
|---|---|---|
| `teka_backup_include.py` | DB VPS, root | `apply`/`rollback` change ONE line of the shared script (owner-confirmed); `plan`/`preflight` are read-only |
| `teka_backup_receipt.py` | DB VPS (`object-evidence`, `db-identity`); anywhere (`validate`) | No. Read-only S3 GET into a 0700 temp dir that is deleted; read-only SQL transaction |
| `teka_restore_rehearsal.py` | owner's Mac | Only its own disposable offline container, removed on exit |
| `teka-db-snapshot-job.sh` + `systemd/teka-db-snapshot.{service,timer}` (DR option B) | DB VPS, root, every 15 min | Uploads COMPLIANCE-retained objects under `postgresql/teka_production/` of the EXISTING bucket with the existing profile, recipient and heartbeat hook; read-only on the database; never edits or locks against the shared `ovh-db-backup`. **PREPARED, NOT INSTALLED** (RECOVERY_RUNBOOK §12.2) |

All three are Python 3 standard library, run with `python3 -I` (Ubuntu 26.04 and macOS ship it). They print codes,
counts, digests and non-secret bindings, never a credential, recipient, row or e-mail address.

## 1. Verified facts used (and what is NOT verified)

- VERIFIED (handoff §5, 18 Nov): `/usr/local/sbin/ovh-db-backup.sh`, `ovh-db-backup.timer` daily 02:00 UTC,
  `POSTGRES_DATABASES=()` empty, `pg_dumpall --globals-only`, age encryption, OVH S3 `ovh-vps-db-backups-2026`, size
  verification, Better Stack heartbeat (`infra/monitoring/heartbeat/`: `ExecStopPost` drop-in, success only on exit 0).
- VERIFIED (receipts 22 Oct–3 Nov): journal format `OK: <key> (<n> bytes)` / `BACKUP SUCCESS: <utc>`; keys
  `mariadb/<db>/<db>_<UTC>.sql.zst.age` and `postgresql/globals/postgresql_globals_<UTC>.sql.zst.age`; one X25519
  stanza per object; the A9 inclusion pattern (`backup-add.sh`: exact old line, `.bak-<site>`, `bash -n`, same mode).
- VERIFIED quoting style of the array entries: `MARIADB_DATABASES=("footrdc_production" "acturdc_production" ...)`.
- **NOT VERIFIED (owner must read them on the DB VPS before `apply`, via `plan`, which prints them masked):**
  1. the body of the `POSTGRES_DATABASES` loop: `pg_dump` format (plain or `-Fc`) and flags, the user it runs as;
  2. the object key for a PostgreSQL database (the tools accept only
     `postgresql/teka_production/teka_production_<UTC>.(sql|dump).zst.age`, by analogy; anything else is refused);
  3. whether one failing database stops the other dumps (`set -e` position): the order matters for other tenants;
  4. retention: the bucket lifecycle (the RUNBOOK proposes 35 days for Teka; a per-prefix rule is an owner decision).

## 2. The proposed change (exactly one array entry)

```diff
-POSTGRES_DATABASES=()
+POSTGRES_DATABASES=("teka_production")
```

`ovh-db-backup.teka-inclusion.diff` holds the same spec. Line number and context are unknown off-host, so the owner
gets the exact unified diff from `plan` on the DB VPS. `apply` refuses unless: exactly one `POSTGRES_DATABASES=` line
exists and it is exactly `POSTGRES_DATABASES=()`; the script iterates `"${POSTGRES_DATABASES[@]}"` (otherwise the entry
would back up nothing); the file is a root-owned, non-group/world-writable regular file; no `.bak-teka` exists; the
backup service is not running; and `--confirm=include:<12 hex>` matches the CURRENT script SHA-256. It writes
`<script>.bak-teka` (O_EXCL), checks `bash -n`, keeps owner/mode, replaces atomically and prints a JSON record. It never
starts the service, never edits a unit, timer, drop-in, heartbeat, recipient, bucket, profile or credential.

## 3. OWNER sequence on the DB VPS (each step separately authorised)

Prerequisites: `teka_production` exists and is sealed (`canonical_production`, migration 0023 reviewed and applied);
`select system_identifier from pg_control_system()` was recorded at provisioning (RUNBOOK §3 step 3).

```sh
sudo install -d -m 0755 /usr/local/lib/teka-edu-ops/backup
sudo install -m 0644 teka_backup_include.py teka_backup_receipt.py /usr/local/lib/teka-edu-ops/backup/  # SHA-256 per commit
T=/usr/local/lib/teka-edu-ops/backup
# 3.1 state hygiene BEFORE (§4); save the output with the release record
# 3.2 read-only plan: facts, masked loop lines, exact diff, confirm token
sudo python3 -I $T/teka_backup_include.py plan
# 3.3 Teka-only dry run: pg_dump teka_production -> /dev/null (nothing uploaded; rc and seconds only)
sudo python3 -I $T/teka_backup_include.py preflight
# 3.4 OWNER: the one-line change
sudo python3 -I $T/teka_backup_include.py apply --confirm=include:<token from plan>
# 3.5 verification run: EITHER wait for the 02:00 UTC timer, OR (OWNER, same as the A9 precedent; re-dumps every
#     tenant, about 1 min) `sudo systemctl start ovh-db-backup.service`, then:
sudo journalctl -u ovh-db-backup.service -n 20 --no-pager -o cat | grep -E 'BACKUP|OK:|ERROR'
# 3.6 evidence of the stored Teka object (read-only GET, temp copy deleted)
sudo python3 -I $T/teka_backup_receipt.py object-evidence --key postgresql/teka_production/teka_production_<UTC>.sql.zst.age
# 3.7 state hygiene AFTER (§4) and compare
```

**Rollback** (OWNER): `sudo python3 -I $T/teka_backup_include.py rollback --confirm=rollback:<12 hex of the current
script>`. It refuses if anything other than the Teka line changed since (then restore `.bak-teka` by hand after
review). The `.bak-teka` copy is kept; a later re-apply needs its deliberate removal. Teka objects already uploaded stay
in S3 until the lifecycle removes them (no deletion tool is provided).

## 4. State hygiene for the shared backup timer/services (read-only, before and after)

```sh
systemctl is-enabled ovh-db-backup.timer; systemctl is-active ovh-db-backup.timer
systemctl list-timers ovh-db-backup.timer --no-pager | sed -n 2p
systemctl show ovh-db-backup.service -p ActiveState,Result,ExecMainStatus,DropInPaths
sudo sha256sum /usr/local/sbin/ovh-db-backup.sh /etc/systemd/system/ovh-db-backup.service.d/heartbeat.conf /usr/local/sbin/ovh-heartbeat
sudo ls -l /usr/local/sbin/ovh-db-backup.sh* /etc/ovh-heartbeat/            # names and modes only, never cat
sudo find /usr/local/sbin -name 'ovh-db-backup.sh.new.*'                    # must be empty
sudo find /var/lib/db-backup/tmp -maxdepth 1 -name 'teka-receipt.*'         # must be empty
```

Expected after `apply`: only the script SHA-256 changes (to the value `apply` printed) and one `.bak-teka` appears;
timer enabled/active with the same next run; drop-in and hook unchanged; the service result of the next run `success`.
The heartbeat is unchanged and now also covers Teka: a failed Teka dump fails the shared unit and opens the existing
« OVH DB backup » incident (intended), which is why §1 item 3 must be read first. For planned work, Pause/Resume the
heartbeat in Better Stack as the heartbeat README says. Nothing here writes to `/etc/ovh-heartbeat` or prints a URL.

## 5. Pre-migration receipt (gate for `run.ts migrate --backup-sha256=<hex> --expect-final-tag <tag>`)

`run.ts` only RECORDS the digest it is given; it verifies nothing. The gate is `teka_backup_receipt.py validate`, which
prints a digest only when four independent pieces of evidence bind together:

| Evidence | Produced by | Proves |
|---|---|---|
| `source` | `db-identity` on the DB VPS within 6 h of the backup | dumped database = `teka_production`, cluster = owner-recorded `system_identifier`, seal row + class `canonical_production`, migrations, schema digest |
| `object` | `object-evidence` on the DB VPS | fresh full GET of the stored ciphertext: bytes = S3 ContentLength = journal `OK:` bytes; run reported `BACKUP SUCCESS`; age v1, ≥1 X25519 stanza, no passphrase/plugin stanza; captured on `vps-34a67c11`; temp copy removed |
| `restore` | `teka_restore_rehearsal.py` on the Mac | a SECOND independent hash of the same bytes; real decryption + decompression; restore into another name in another cluster; restored copy reads `closed` while keeping the production binding; migrations and schema digest equal `source`; cleanup and identity hygiene |
| `gate` | `db-identity` again, at most 1 h before migrating | production schema and migrations unchanged since the backup (otherwise: new backup) |

```sh
# DB VPS (OWNER): source identity right after the backup run, then the object evidence (§3.6)
sudo python3 -I $T/teka_backup_receipt.py db-identity > source.json
# Mac (OWNER): fetch the ciphertext the established way (FootRDC B7: streamed from S3 through the DB VPS over the
#   pinned SSH command, never through GitHub), then rehearse with the real age identity read in place:
python3 -I deploy/ovh/backup/teka_restore_rehearsal.py --encrypted teka.age --key <key> \
  --expected-sha256 <object.sha256> --expected-system-identifier <recorded id> --evidence-out restore.json
# DB VPS (OWNER), right before migrating:
sudo python3 -I $T/teka_backup_receipt.py db-identity > gate.json
# anywhere (copy the four JSON files together; they hold no secret and no row):
python3 -I teka_backup_receipt.py validate --object object.json --source source.json --restore restore.json \
  --gate gate.json --expected-system-identifier <recorded id> [--claimed-sha256 <hex>]
```

`RECEIPT VALID … next: run.ts migrate --backup-sha256=<sha> --expect-final-tag <tag>` is the only output that names a digest to record. An
arbitrary or mistyped SHA (`--claimed-sha256`) is refused. Freshness: backup ≤ 24 h (`--max-age-hours`), gate ≤ 1 h.
Limits, stated: writes made after the dump are not in the backup (RPO = dump time to migration); the receipt proves a
restorable, correctly bound copy, not that the migration is safe.

## 6. Seal-aware restore and adoption policy

- The restored copy is ALWAYS a new name (`teka_restore_check_<suffix>`, regex-checked, never `teka_production`) in
  ANOTHER cluster (the disposable container). The purpose seal (0022/0023) binds name + cluster, so the copy reads
  `closed`: no editorial, family or canonical path treats it as production. The tool FAILS if it does not.
- `pg_dump` restores the seal row before its triggers, so the row keeps its ORIGINAL binding. The tool checks that
  binding equals `teka_production` + the owner-recorded production cluster id: this ties the backup to production.
- The tool cannot re-seal, UPDATE/DELETE the seal, disable triggers, rename a database, restore over or into
  `teka_production`, or reach production. It has no adopt/promote mode. Plain dumps with `CREATE/ALTER/DROP DATABASE`,
  `\connect` or any psql meta-command other than `\restrict`/`\unrestrict` are refused before the line reaches psql.
- Stated bound (0022 comment): a logical restore under the SAME name into the SAME cluster keeps a valid binding.
  That is exactly why such a restore is never automated here.
- **Adopting a restored copy as live is out of scope and never automatic.** It needs, later and separately: an
  incident decision by the owner; the original database preserved untouched (no drop, no overwrite, no rename without
  its own review); a written, reviewed procedure covering the seal (a copy cannot be re-bound by design), roles, RLS,
  secrets and the app's readiness gate; then the owner's explicit authorisation naming the database, cluster and steps.
- **2026-11-19 update (prepared, lab-tested, not authorised):** that written procedure now exists for ONE lane only,
  [`RECOVERY_RUNBOOK.md`](RECOVERY_RUNBOOK.md) + `teka_db_recovery.py`: a **fenced** source (write exclusion with
  equal digests before and after its custom-format dump, each fence record signed by a separately pinned source-
  custodian machine key, the dump's SHA-256 attested at source) adopted into a NEW, EMPTY `teka_production` on
  another cluster with a FRESH seal derived by the unchanged 0023 guard — still never a copy of the old seal row.
  Opening needs a signed post-adoption `T_open`. Everything else (unplanned total loss, unknown interval, attested-only
  evidence, a nightly dump on its own, a source that can no longer sign `T_open`) is HOLD: this rehearsal tool and
  its closed quarantine remain the only supported use of such a backup. Until the custodian key is provisioned and
  pinned (owner prerequisite), live use answers HOLD by construction. This tool above is unchanged.

## 7. Tests and evidence (this preparation)

| Suite | Command | Result (2026-11-19) |
|---|---|---|
| Offline unit suites (inclusion 13, receipt 12, restore 12) | `python3 -I tests/run_all.py --tmp <scratch>` | 37/37 OK |
| With network suites (egress 10, public edge 5) | `… --with-network-suites` | 52/52 OK |
| Disposable Docker rehearsal (PostgreSQL 17.11, offline, tmpfs) | `python3 -I tests/integration_docker.py --work <scratch>` | 36/36 checks PASS |

**Crypto is MOCK in the tests.** The authoring session was not permitted to run `age` or `zstd` (or `bash` scripts),
so `tests/mock_age.py` / `tests/mock_zstd.py` stand in. They reproduce the CLI shape, the age v1 header structure and
authentication (tampering fails), NOT age cryptography. Evidence produced with them is stamped `test_mode`/`MOCK` and
`validate` refuses it outside test mode. The real-age path (`age -d -i`, `zstd -tq`, `zstd -dcq`) is exercised only
when the owner runs the rehearsal on a real backup. `bash -n` in `apply` was exercised as pass/fail stubs only.
PostgreSQL parts are real: `pg_dump` plain and custom format from PostgreSQL 17.11, restore with `psql`/`pg_restore`.
The fixture (`tests/fixtures/synthetic_production_seal.sql`) is SYNTHETIC: the 0023 class function body verbatim, the
0022/0023 table shape, a simplified seal guard, fictional rows.
