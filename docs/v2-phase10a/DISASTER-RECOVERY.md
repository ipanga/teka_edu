# Phase 10-A: disaster recovery coverage (complete DB VPS loss, complete WEB VPS loss)

Written 2026-12-12 by Claude Code, workstream DR, branch `claude/v2-p10b-dr`. **Analysis document: no production
action.** The production facts below were read on 2026-12-12 between 16:58 and 17:09 UTC, read-only, on the DB VPS
`vps-34a67c11` only (owner authorization TD-90): object listings, `head-object`, bucket configuration reads, unit
files, the app-config script with secret-bearing lines filtered, file names and SHA-256 of installed tools. No
configuration file content holding secrets was read. The WEB VPS `vps-fd370808` was **not** accessed; its items come
from the repository and the dated production logs, and are marked as such.

Evidence: `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase10a/td90/` (files `01`–`06`, `30`–`43`).

## 0. Summary

| Loss | Recoverable today? | Main blocker | Minimal fix |
|---|---|---|---|
| **Complete DB VPS loss** | **No adoption possible (HOLD).** Data exists off-host (snap15 + daily, encrypted, locked, replicated), but every archive taken since the V2 migrations (2026-12-12 07:37Z) is refused by `build-lost-bundle` with `hold_inventory_differs` | The DB host still runs the 2026-11-20 broker `3d76ea03` for the 15-minute job. Its signed manifest covers `public` + `drizzle` only; the current broker requires the V2 tables too (TD-94) | Owner-authorized reinstall of the current broker on the DB host (one file), one manual snapshot, then the TD-90 dry run again on the new set |
| **Complete WEB VPS loss** | **Partly.** The release images exist on the owner Mac; the Teka configuration, secrets, release ledger, audit log and V2 media exist **only on WEB** | No off-host copy of `/srv/tootiye/production` (the weekly app-config job is FootRDC-only); media off-site copy not installed yet; `teka_auth_secret` escrow open | Extend the existing app-config pull with a Teka mode (no secrets); install the planned media off-site copy (BACKUP-INSTALL.md); owner escrow of the Teka secrets |
| Both VPS, or the OVH account | No | Bucket and servers share one provider account | Owner-held offline copy of one `daily/` set + the age identity (runbook §12.1, open) |

## 1. Complete DB VPS loss

### 1.1 Inventory

| Item | Where it is backed up today | Verified how (2026-12-12) | Gap | Minimal fix |
|---|---|---|---|---|
| **`teka_production` data** | Bucket `ovh-vps-db-backups-2026` (eu-west-par), `postgresql/teka_production/snap15/` (every 15 min, COMPLIANCE 2 d) and `daily/` (COMPLIANCE 35 d). Each set = `<stem>.dump.zst.age` + `<stem>.snap.json` + `.sig` | Listing: newest snap15 16:52:04Z, newest daily 00:07:02Z; `head-object` COMPLIANCE + retain-until; TD-90 dry run decrypted the 16:52:04Z set and matched its signed digests | **The sets are not adoptable** in the LOST-SOURCE lane (TD-94, § 1.2) | Reinstall the current broker on DB (§ 1.3) |
| Off-host copy of the bucket | **Bucket replication exists**: rule `ovh-backup-…` → `backup-fcvt7k-ovh-vps-db-backups-2026`, STANDARD_IA, all prefixes, **delete markers not replicated** | `get-bucket-replication` (read-only). `ReplicationStatus` = COMPLETED on most recent objects, **PENDING** on some (a snap15 of 12-02, one of 12-09) | Not documented in the handoff or the runbook; replica retention unknown; replica lock state unknown; it lives in the same OVH account | Document it; owner reads the replica bucket's lifecycle/lock in the Control Panel. No duplicate DB backup is needed |
| Teka roles and globals | (a) Nightly `pg_dumpall --globals-only` → `postgresql/globals/` (85 objects, newest 2026-12-12 02:00:56Z, 1,045 B) by `ovh-db-backup.sh`; (b) the broker never replays roles: `provision-teka-production.sql` (new passwords) + `provision-teka-recovery-preflight-role.sql` re-create them on the target | `ovh-db-backup.sh` lines 104–111 (read-only grep); listing | None for recovery: role **passwords** are deliberately not restored (new ones at provisioning). The globals file is a convenience copy only | None |
| Snapshot evidence: signed snapshot records | In the bucket next to each archive (`.snap.json` + `.sig`) | Fetched one; signature verified | None | None |
| **Source-custodian public key** (needed to verify the `.sig`) | DB host only: `/etc/teka-db-recovery/source-custodian.key.pub`. **Not pinned on the owner Mac** (`/etc/teka-db-recovery/` absent on the Mac) | Fingerprint read on DB (`SHA256:11bsB1pV…dstcM`); the same key is embedded in every `.sig` | After a DB loss the owner can only take the key from the signature itself (self-attesting) | Record the fingerprint `SHA256:11bsB1pVGmY5w94Jv/OK8KPJB/6xOSOzH6zl9kdstcM` in the owner's offline records now, and pin `source_signers` + SHA-256 on the owner Mac (runbook §12.2 step 2, never finished on the Mac) |
| Source-custodian **private** key | DB host only (root 0600) | File listing | Lost with the host — **by design** (a new source gets a new key; the lost lane needs only the public key) | None |
| age identity (decrypts every backup) | Owner Mac `~/.config/ovh-db-backup/identity.txt` (read in place); recipient on DB `/etc/db-backup/recipient.txt` | TD-90 decryption | Second offline copy still open (handoff item R, runbook §12.2 step 5) | Owner: second offline copy |
| Owner recovery key `teka_db_recovery_ed25519` (signs S1/S2) | Owner-held, passphrase. **Not found in `~/.ssh` on this Mac**; the Mac also has no `/etc/teka-db-recovery/recovery.conf` | `ls` | If it does not exist yet, no real lost-source adoption can be signed | Owner: confirm it exists offline; otherwise generate it and pin `allowed_signers` (runbook §2) before an incident |
| S3 credentials | DB host `/root/.aws` profile `ovh-db-backup` only | Unit/script reads | Lost with the host | Runbook §12.2 step 6 (new credentials from the OVH Control Panel). Add: a read-only S3 user kept by the owner |
| Network to a new DB | WireGuard `wg0` 10.20.0.2, pg_hba `hostssl` + SCRAM, Teka CA (`deploy/ovh/pki`) | Repository only | A new DB host needs new WG keys, a server certificate from the Teka CA, and a new `DATABASE_URL` on WEB | Already covered by the runbook (target provisioning); no backup needed |

### 1.2 TD-90 result on the real archive (2026-12-12)

Archive `postgresql/teka_production/snap15/teka_production_20261212T165204Z.dump.zst.age`, ciphertext SHA-256
`d797f705006ed72572110d093151a1ddcea6a78ed1c2e5dabfc869c54cb52f28` (5,076,653 B), plaintext
`2f8e1414…3dbe` (6,927,260 B, equal to the signed record), record `84c005ae…7677`, journal 33 entries (through 0032).

- **TD-85 is correct on the real catalog.** Rebuilt from the deployed tree (`91922b75`, 33 migrations), the reference
  matches the signed **catalog, globals and journal exactly** with overlay **`base_v2`**, and only with it
  (`absent` differs in `columns,database,functions,relations,schemas`; `base` in `columns,relations,schemas`).
- **The lane still HOLDs**: `hold_inventory_differs`. The signed manifest holds 60 tables and 7 sequences
  (`public` + `drizzle`); the reference holds 94 tables and 8 sequences. Only in the reference: the 34 V2 tables
  (`teka_v2.*` 22, `teka_v2_pilot.*` 7, `teka_v2_release.*` 4, `teka_superadmin.media_review_event`) and the sequence
  `teka_superadmin.media_review_event_id_seq`. Nothing is only in the signed record.
- **Cause.** The DB host's broker is `/usr/local/lib/teka-edu-ops/backup/teka_db_recovery.py` SHA-256 `7303dfe7…adce`,
  i.e. the file of commit `3d76ea03` (2026-11-20). R61 (`e418a1e1`, 2026-12-10) widened the data scope to the V2
  schemas, but the DB copy was never updated. TD-85.md §5 said "source DB host: nothing to install"; that is true for
  TD-85 alone but not for R61. Consequences:
  - no archive taken since 2026-12-12 07:37Z (V2 migrations) is adoptable in the LOST-SOURCE lane;
  - the V2 content (pilot programme, attempts, approvals) is in the dump, whose plaintext SHA-256 the custodian signs,
    but it has **no per-table manifest attestation** (rows + digest per table), which the lane requires.
  - "Every archive since 07:37Z" is inferred from the code scope and one tested set, not tested per archive.
  - Not a security weakening: the broker fails closed.

### 1.3 Minimal fix (owner authorization needed; production change)

1. Install the current reviewed broker (the merged TD-85 tree, `5427bd47` or later) at
   `/usr/local/lib/teka-edu-ops/backup/teka_db_recovery.py` (root, 0644), keeping the old file as a dated `.bak`.
   The job script `teka-db-snapshot-job.sh` (`a1042e72…`, = commit `877e9af3`) is unchanged and needs no change.
2. `systemctl start teka-db-snapshot.service` once; check `TEKA_SNAPSHOT_OK` and that the new `.snap.json` lists 94
   tables.
3. Re-run `docs/v2-phase10a/ops/td90_dryrun.py --stage full` on that set (same authorization type as TD-90). Expected:
   bundle PASS, overlay `base_v2`, then the target checks below pass without the replay.

Evidence that step 1 works: the TD-90 **lab-provenance replay** (§ 1.4) ran the current broker's own
`snapshot-identity` against a cluster restored from the real archive. It produced a record of 94 tables whose
catalog, globals, journal and all 60 V1 `[rows, digest]` pairs equal the real signed record (pg_dump/psql 17.11 from the
container via `docker exec`, not the host's `runuser` binaries).

Between 07:37Z and the reinstall, every set stays HOLD. The closed quarantine rehearsal (`teka_restore_rehearsal.py`)
still restores those archives; adoption would need a separate owner decision (runbook §8, "skip path").

### 1.4 What the dry run proved after the HOLD (lab provenance, labelled)

Because the real set is HOLD, the rest of the lane was run on the **same real content** with lab provenance: the real
archive restored into an offline source container (role model + `teka_preflight` created as on production; its role
attributes are outside the globals digest), the current
broker's `snapshot-identity` signed by a throw-away lab custodian key, a throw-away lab owner key for S1/S2, and an
offline target container. Result (run 5, `15-run5.log`): 29 of 30 checks passed; the one failure is the real-set HOLD.

- bundle PASS (22.9 s), overlay `base_v2`, reference catalog = signed catalog;
- `prepare-target` → `preflight_role: reviewed`; adopt **COMMITTED** (`teka-recovery-lost-reset/2`); verify PASS
  (after adopt and standalone);
- **V2 switches:** 2 switch rows ON as archived (production state), **0 after adoption** (rows kept, 1 per table);
- **`teka_preflight`:** NOLOGIN, no password verifier, no elevated attribute, connection limit 2; readable relation
  set (table or column SELECT) = the reviewed `PREFLIGHT_READABLE['base_v2']` (36 relations); `edition_approval`
  readable only through `media_manifest_sha256`; no INSERT/UPDATE/DELETE/TRUNCATE anywhere;
- **row counts:** 94 tables (60 V1, 34 V2); archive 11,536 rows, target 11,527. The only differences are the tables
  the fixed plan empties: `auth_session` 7 → 0, `auth_mfa_challenge` 1 → 0, `auth_verification` 1 → 0. Against the
  **real** custodian record, the 60 V1 tables' `[rows, digest]` are equal; the 34 V2 tables are compared only with the
  lab record built from the same content;
- `open-check-lost`: HOLD now (`email_verification_ttl_not_elapsed_since_adoption`), OPEN_READY with the test clock
  past `open_not_before`.

## 2. Complete WEB VPS loss

WEB was not accessed. Facts are from `docs/v2-phase09b/PRODUCTION-LOG.md`, `deploy/ovh/RUNBOOK.md`,
`deploy/ovh/web/teka-release.sh`, `deploy/ovh/network/README.md`, `docs/v2-phase10a/BACKUP-ARCHITECTURE.md` and the
FootRDC app-config handoff (`migration_ovhcloud/docs/review/footrdc-production-release-20261031/README.md` §4).

| Item | Where it is backed up today | Gap | Minimal fix |
|---|---|---|---|
| **Release images** (web + migrator, release `91922b75`) | WEB `releases/bundles/<sha>` (root-only); **owner Mac** `teka_edu-evidence/phase09b-prod/candidate/bundle/teka-{web,migrator}-91922b75….docker.tar`; GitHub artifact of `release-candidate` run 48852140318 (7-day retention: gone within a week of the run) | One off-WEB copy only (the Mac); a release is reproducible from the commit, but not byte-identically guaranteed | Keep the Mac bundle with the release record and add it to the owner's offline copy; or push the two tars as encrypted objects to a new `releases/teka/` prefix (owner decision; small: two tars per release) |
| **V2 media store** `/srv/tootiye/production/media/v2-release/<root>` (65 MB) and its encrypted repository on WEB | WEB only. The off-site copy `media/teka-v2/` is designed and lab-tested but **not installed** (`media/teka-v2/` listed empty today) | Lost with WEB | Install BACKUP-INSTALL.md (scoped push user, daily timer, heartbeat). The content is also reproducible from the repository's media sources + the release manifest, but the pinned manifest root must match |
| **`/srv/tootiye/production` configuration**: `teka-release-target.conf` (pins: allowed signers, compose SHA-256, `DBOPS_EXPECTED_SYSTEM_IDENTIFIER`, V2 approver key pin, media root, overlay SHA), `kit-teka/` (compose files, `teka-release.sh`, `teka_release.py`, `teka-dbops.sh`, `allowed_signers`) | WEB only (+ dated `.bak-*` copies on WEB). `kit-teka/` files are repository files at known commits (kit hashes in the batch evidence) | The conf values are recorded in the production log only partly | Add a Teka mode to the existing forced command `ovh-media-export` (`app-config:teka`: `kit-teka/`, the target conf, `releases/` minus `bundles/`, the Teka Traefik route), pulled weekly by the existing `ovh-app-config-backup` job into `app-config/teka/` (same script pattern, same secret-path refusal). No new service |
| **Secrets** `/srv/tootiye/production/secrets/` (`DATABASE_URL`, `teka_auth_secret`, Resend key, …) | WEB only | Lost with WEB. `teka_auth_secret` loss means staff TOTP ciphertext cannot be decrypted (runbook §11); the escrow is open (runbook §12.2 step 5) | Owner: offline escrow of `teka_auth_secret` (and the Resend key) now. The DB passwords need no escrow (new ones at a rebuild) |
| **Release ledger + audit log** `releases/{current,approved,approvals,consumed}/`, `releases/audit.log`, `releases/v2.env` | WEB only; copies of the signed approvals and receipts in the owner's evidence tree | The authoritative single-use markers and the audit log are lost | Include them in `app-config:teka` (no secrets: records, hashes, signatures). After a rebuild the ledger restarts from a first-release approval, which the tool already supports |
| **V2 approver public key + conf** (`V2_APPROVER_KEY_SHA256=5da1211d…`) | Public key: owner Mac `~/.ssh/teka_release_approval_ed25519.pub` (private key there too); pin in the production log | None material (public, reproducible) | Include the conf in `app-config:teka` |
| **Traefik route** (Teka-only `tootiye.yaml`) and shared Traefik files | The FootRDC app-config archive includes Traefik `compose.yaml`, `00-rdc-common.yaml`, `footrdc.yaml` only | The Teka route file is not backed up (it is in the repository: `deploy/ovh/network/traefik-teka-readiness-private.yaml` and the handoff) | Include it in `app-config:teka` |
| **cloudflared** (`ovh-cloudflared`, tunnel token) | Shared WEB service, not Teka-owned; the token is a Cloudflare secret | Outside Teka scope; recreatable from the Cloudflare dashboard | None in Teka; note in the owner's WEB rebuild list |
| **Egress rules / timer** (`teka_egress.py`, chain `TEKA-EGRESS`) | Repository (`deploy/ovh/network/`) | Rules are re-applied by the tool; nothing to back up | None |
| Monitoring (Alloy, heartbeats) | Shared; Teka has no WEB heartbeat yet | — | Part of BACKUP-INSTALL.md |

**Avoid duplication.** No extra DB backup is proposed: the 15-minute + daily sets, their COMPLIANCE locks and the
bucket replication already cover the data once TD-94 is fixed. Adding Teka to the nightly `ovh-db-backup.sh` stays
SKIPPED (BACKUP-ARCHITECTURE.md §5).

## 3. Order of the fixes (each a separate owner authorization)

1. **TD-94** (critical for DR): reinstall the current broker on DB, one snapshot, re-run the TD-90 dry run.
2. Owner offline records: custodian key fingerprint, second age identity copy, `teka_auth_secret` escrow, confirm the
   owner recovery key exists.
3. BACKUP-INSTALL.md (media off-site).
4. `app-config:teka` mode + `app-config/teka/` prefix (TD-95).
5. Document the bucket replication; owner reads the replica's lifecycle and lock in the Control Panel (TD-89).

## 4. Not verified

- WEB was not accessed: every WEB path is from the repository and the dated logs.
- The replica bucket `backup-fcvt7k-ovh-vps-db-backups-2026` was not read (no authorization, likely no access with
  the DB profile): its lifecycle, lock and size are unknown.
- The replay proves the lane on real content with **lab** provenance; the real custodian-signed path to a bundle
  PASS is proven only after the TD-94 reinstall.
- The adoption ran into an offline container, not a new host: WireGuard, TLS, pg_hba `hostssl` and the web cutover
  were not exercised.
- Whether the owner recovery key and the second age identity copy exist offline was not checked.
