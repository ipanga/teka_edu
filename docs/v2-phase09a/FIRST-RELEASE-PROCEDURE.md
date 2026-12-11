# Phase 09-A: first V2 production release, step by step (PREPARED, NOT AUTHORIZED)

Nothing in this file has been run against an OVH host. Each step names the **owner authorization** it needs
(`docs/DEVELOPMENT_WORKFLOW.md` §0.5): one authorization per tagged step, given explicitly for that action, naming the
commit, image IDs, hosts and step. An authorization for one step never covers the next; every read-only session is
its own named authorization too (AUTH-RO-1 … AUTH-RO-6), even when it changes nothing. A step that WRITES (a grant,
a sign-in, a row) is never inside a read-only authorization: it has its own tag ([AUTH-GRANT], [AUTH-SMOKE],
[AUTH-PROGRAMME], …). The procedure **ends at the
authorization gate of pilot stage 1**; activation is in `STAGED-ROLLOUT.md`.

V1 stays the serving application until step 10, and V2 stays **disabled** after step 10: the V2 environment variables
are absent, every V2 switch is false and no household is invited. The owner flips each switch later, one by one.

Authoritative texts this procedure orders (do not diverge from them): `deploy/ovh/RUNBOOK.md` §6, §6b, §7, §10;
`deploy/ovh/backup/README.md`; `deploy/ovh/backup/RECOVERY_RUNBOOK.md`; `docs/v2-phase08/readiness/ROLLOUT-PLAN.md`;
`deploy/ovh/V2-RELEASE-GATES-PREPARED.md`.

**Production targets (owner correction 2026-12-11; verified live 2026-12-11 by hostname, host key and database purpose).**
Teka Edu runs ONLY on the OVHcloud pair below, which it shares with FootRDC, ActuRDC and SportRDC. The `~/.ssh/config`
aliases `teka-rdc-*` (178.104.179.42, 167.233.50.242) belong to **Teka RDC, a separate project: never use them for Teka
Edu.** Always connect with `-F /dev/null`, so that no alias or shared ControlPath can apply.

| | Host | Public IP | WireGuard | User | Host key (ED25519) |
|---|---|---|---|---|---|
| W | `vps-fd370808` | 51.222.220.78 | 10.20.0.1 | ubuntu | `SHA256:ZlFiJ/bBIuRE6IdsgZcduexmnoSykVLWG460WbFzn1M` |
| DB | `vps-34a67c11` | 51.222.220.79 | 10.20.0.2 | ubuntu | `SHA256:sxTzXdS6Roo4Fam6fVg58PnpeIe1ryFzBve/WFJbpuk` |

```
ssh -F /dev/null -i ~/.ssh/ovh_wordpress -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes \
    -o UserKnownHostsFile=~/.ssh/known_hosts -o ForwardAgent=no -o ClearAllForwardings=yes \
    -o ControlMaster=no -o ControlPath=/Users/Apple/.ssh/cm-teka-edu-db-51.222.220.79 ubuntu@51.222.220.79
```

Before any change, check that `hostname` prints `vps-34a67c11` (DB) or `vps-fd370808` (W). Administration uses
`sudo` (non-interactive for `ubuntu`) and `sudo -u postgres psql` (peer); root login is disabled. Production
database: `teka_production`, owner `teka_migrator`, `database_purpose` = `canonical_production`.

Notation: `W` = WEB VPS, `DB` = DB VPS, `MAC` = the owner's Mac. `ROOT=/srv/tootiye/production`,
`T=$ROOT/kit-teka/teka-release.sh`, `D=$ROOT/kit-teka/teka-dbops.sh`. `<tag>` = the last migration tag of the release
tree (merged Phase 09-A tree: `0032_v2_pilot_programme`; the preflight prints it as `treeFinalTag`). Counts below are
DERIVED from that journal, never typed from this file: pending = journal entries after `0023_production_purpose`
(`treeCount - 24`: entries 0000 … 0023 are applied; 9 for the merged tree), recorded after migrate = `treeCount` (33), V2 tables = the static
`migrationTables` of `teka_v2_backup_coverage.py` on the release tree (34). If a number here disagrees with the tool,
the tool is right and this file is stale.

## 0. Preconditions (all must be true before step 1; none is an agent decision)

| Gate | State on 2026-12-11 |
|---|---|
| Pilot content: every lesson of 2026-09-01 … 09-11 (PS/MS/GS) that will be published has its educator and rights gates closed and passes the **audio gate (G5b, amended 2026-12-11)** below | OPEN (coordinator report) |
| **Audio gate (G5b, amended 2026-12-11).** Every audio file of each lesson in the release is `HUMAN_ACCEPTED` or `AUTO_ACCEPTED` in the frozen acceptance-state file `/Users/Apple/Documents/AppDev/Flutter/teka_edu-evidence/phase09a1/acceptance/acceptance-state.json` (path placeholder until the coordinator freezes it; schema `teka-v2-audio-acceptance/1`), each decision bound to the file's sha256 (changed bytes need a new verification). The critical-only human queue has no open item for any released lesson. A lesson with any `HUMAN_REVIEW_REQUIRED`, `REGENERATION_REQUIRED` or `BLOCKED` file is **excluded** from the release; it does not block the release of the others | OPEN (frozen candidate manifest + acceptance state: coordinator / AUDIO stream) |
| Release scope: the lesson list of the release = the eligible lessons above (educator + rights + audio), recorded with the sha256 of the frozen acceptance-state file and of the candidate manifest | coordinator |
| Independent review of the release-critical changes of 08.3 / 09-A, BLOCKER/MAJOR closed | coordinator |
| R50 14-day capture (`deploy/ovh/monitoring/teka_r50_capture.py`), not before 2026-12-12T15:40:00Z, owner review; R51 capacity decision | BLOCKED by time |
| Restore drill from a real backup (`deploy/ovh/V2-RELEASE-GATES-PREPARED.md` §3) | NEEDS-OWNER-AUTHORIZATION |
| Gate D (GitHub plan, protected `production` environment, workflows registered) or the offline route only | owner |
| Final candidate tag, bundle and local regression (coordinator) | coordinator |

**Dated note (2026-12-11, Phase 09-A.1, owner directive « automatic audio acceptance and accelerated production
release »).** The exhaustive listening of ordinary audio no longer applies (it replaced « only decisions with recorded
playback count » above). Ordinary audio that passes the automated checks is `AUTO_ACCEPTED`: publication eligibility
only, never educator approval, rights clearance or a deployment authorization; the 1,861 unplayed owner accepts are
never counted as human-listened. Manual listening is kept for the critical exceptions of the policy (taught phonemes,
minimal pairs, assessed real sounds, unresolved defects, conflicting checks, previously refused recordings). Every other
safeguard of this procedure is unchanged: backup coverage, isolated real restore drill, migration verification, signed
approval, rights, educator validation, essential real-device and supervised child tests, privacy and access control,
V1 and learner-data preservation, emergency rollback, FootRDC / SportRDC protection. Authorizations, in order, with
scope, impact and rollback: `docs/v2-phase09a1/AUTHORIZATIONS.md`.

## 0b. [AUTH-ROLE] Create the read-only preflight role (DB; one cluster role + grants; before any capture)

`sudo -u postgres psql -X -v ON_ERROR_STOP=1 -d teka_production -f provision-teka-preflight-role.sql`, then
`\password teka_preflight` (interactive) and ONE `pg_hba` line (`local teka_production teka_preflight scram-sha-256`,
reload). The role is LOGIN, NOSUPERUSER, **NOBYPASSRLS**, CONNECTION LIMIT 2, member of `pg_read_all_stats`, SELECT on the
migration journal and the 30 reference tables only; it reads **no family, child, learning or auth row**. Rehearsed with a
throw-away role on a local disposable database (`EV/preflight-r3/run.txt` R0). It must exist before step 1, because its
grants change ACLs that the fingerprint covers. Removal after the release: a separate authorization (REVOKE, DROP ROLE,
remove the HBA line).

What it can and cannot see (the tool reports it in every run):
- the catalogs (schema / security fingerprint), the storage and insert/update/delete counters of every table
  (`pg_stat_all_tables` is not filtered by RLS), other roles' open transactions (`pg_read_all_stats`);
- NOT the rows of the 29 RLS-forced or ungranted V1 tables: listed as `rowsNotVisible` and checked through the counters
  only, never compared empty-to-empty. Without `pg_read_all_stats` the tool refuses (`session_stats_not_visible`).

## 1. [AUTH-RO-1] Read-only re-check session (W and DB)

Purpose: facts only, no change. Run by the owner, or by an agent only inside this explicitly authorized session.
- W: `sudo $T --root $ROOT status`; `cat $ROOT/releases/current` (RELEASE, IMAGE, MODE=teka); `df -h /`;
  `docker image inspect --format '{{.Id}}' <V1 image>`; `sha256sum $ROOT/kit-teka/*`.
- DB, as `teka_preflight` (never `teka_migrator`, never a superuser):
  `python3 -I teka_v2_migration_preflight.py --dbname "user=teka_preflight dbname=teka_production" --expect-applied 0023_production_purpose --expect-final-tag <tag> --expect-tree-digest <treeDigest of the reviewed release> --expect-purpose canonical_production`
  Expected: `go: true`, `pending` = the V2 list with each file's sha256 (`treeCount - 24` entries: 9 for the merged tree), no blocker. `otherSessions` > 0 is
  normal (V1 pool). This run is a GO check only; the BEFORE capture for the comparison is taken at step 8.
- DB: the nightly includes Teka? If yes: `pg_restore -l <last archive> > toc.txt` on the DB host or the drill host, then
  `python3 -I teka_v2_backup_coverage.py --toc toc.txt` (expected `covered: true`; before the migration it lists no V2 table).
- RUNBOOK §10 list (cloudflared, XFF, free memory, Better Stack URL …).

**Stop line:** any blocker, a head other than 0023, an unexpected image, less free space than two web images + one DB dump.

## 2. [AUTH-P1] P1 amendment for `subsequent-ovh-production`

The owner dates and signs the amendment that allows the subsequent scope (`deploy/ovh/V2-RELEASE-GATES-PREPARED.md` §1).
The current production release was deployed under the first scope; the V2 release **replaces** it, so its record must
name `replaces = {release_sha, web_image_id, ahead_by}` read at step 1.

## 3. [AUTH-TOOL] Install the reviewed release tooling on W (no deployment)

Copy `teka-release.sh` (0700), `teka_release.py` (0600), `compose.production.yaml`, `compose.v2-release.yaml`,
`compose.migrator-v2.yaml`, `teka-dbops.sh` at the reviewed commit into `$ROOT/kit-teka/` (root-owned); verify each
SHA-256 against the commit; run the `teka_release.py` self-test. Same owner, same mode (`owner_offline_signed`).
**Stop line:** any hash mismatch.

## 4. [AUTH-GH] Release candidate

Push the reviewed commit to `release/ovh-production` (push is an owner authorization), exact-head `quality` with all
mandatory jobs, `release-candidate`, then `release-approval` (RUNBOOK §6 step 1). Download both zips to MAC.
**Stop line:** any job not green on the exact head; any digest typed by the owner differs from the summary.

## 5. [AUTH-SIGN] Offline approval record (MAC only; the key never leaves MAC)

`teka_release.py` writer with `--release-scope subsequent-ovh-production`, `replaces` from step 1, the signed
`expected_final_tag=<tag>`, 24 h validity, single use; then `ssh-keygen -Y sign -n teka-release-approval@v1`.
`unpack` and verify on MAC, then `scp -r` to `W:/home/ubuntu/teka-incoming/<sha>`.
Rehearsed locally with a TEST key: `EV/chain/r45/receipts.txt` (38/0).

## 5b. [AUTH-BACKUP-SNAP] Install the 15-minute DB snapshot service and timer (DB; before step 6)

`deploy/ovh/backup/systemd/` units and `teka-db-snapshot-job.sh` per `deploy/ovh/backup/README.md` (status there:
PREPARED, NOT INSTALLED). Step 6 starts this service, so it must be installed and its first run verified first
(`TEKA_SNAPSHOT_OK` + `teka_backup_receipt.py validate` → `RECEIPT VALID`).

## 6. [AUTH-SNAP] Pre-change protection (DB)

- `systemctl start teka-db-snapshot.service` (never between 01:45 and 02:15 UTC). Record the `TEKA_SNAPSHOT_OK … key=…
  ciphertext_sha256=…` line.
- `python3 -I teka_backup_receipt.py validate …` → `RECEIPT VALID` for that ciphertext.
- Media: no V2 media exist yet in production: record « no V2 media yet ».
**Stop line:** snapshot or receipt not OK.

## 7. [AUTH-LOAD] Load the bundle on W (dry run first)

`sudo $T --root $ROOT load /home/ubuntu/teka-incoming/<sha> <sha> --offline-approval-sha256=<record sha256> --dry-run`, then
without `--dry-run`. The scope gate re-checks the record against `releases/current`.
**Stop line:** exit ≠ 0 (a refused load moves the bundle to `rejected/`; nothing else changes).

## 8. [AUTH-MIGRATE] + [AUTH-RO-2] Database migration (separate authorizations; V1 keeps serving)

Window rules: no editorial, owner or curriculum operation between 8.1 and 8.5 (the reference tables must not be written);
no DB server restart or statistics reset in between (the counters would not be comparable: the tool refuses).
1. [AUTH-RO-2] BEFORE capture, right before `migrate`, as `teka_preflight`:
   `teka_v2_migration_preflight.py --dbname "user=teka_preflight dbname=teka_production" --expect-applied 0023_production_purpose --expect-final-tag <tag> --expect-tree-digest <treeDigest> --expect-purpose canonical_production --out preflight-before.json` → `go: true`.
2. [AUTH-MIGRATE] `sudo $D --root $ROOT migrator <sha> --confirm=db-<12 hex of MIGRATOR_IMAGE_ID> -- verify` → head `0023_production_purpose`.
3. [AUTH-MIGRATE] `… -- migrate --backup-sha256=<ciphertext sha256 of step 6> --expect-final-tag <tag>` → `applied N` (N = the pending count of
   step 1: 9 for the merged tree), `treeCount` recorded (33). `migrate` refuses before any change if the tag differs from the signed `expected_final_tag`.
4. [AUTH-MIGRATE] `… -- verify` → head `<tag>`.
5. [AUTH-RO-2] AFTER capture as `teka_preflight` (`--expect-applied <tag> --out preflight-after.json`), then
   `teka_v2_migration_preflight.py --compare preflight-before.json preflight-after.json --accept-privilege-change 'teka_ctx_user()'`
   → `v1Unchanged: true`.
   - **Hard stop line (schema / security):** any V1 catalog item added, removed or changed (columns, constraints,
     indexes, triggers incl. enabled state, rules, policies, RLS, owners/ACLs, schema ACLs, default privileges, Teka
     role attributes and memberships, event triggers, database ACL), any public function changed or removed, any
     privilege change other than the reviewed 0029 one. On 0024–0031 the rehearsal shows **no** catalog change.
   - **Data (meaningful while V1 serves):** reference tables: no insert/update/delete, same storage, same content;
     retained tables (V1 never deletes them): no delete, same storage, count not lower where readable; volatile
     tables (sessions, rate limits, …): same storage (no truncate). Inserts and updates by V1 traffic are normal.
   Rehearsed with simulated V1 traffic between the captures (`EV/preflight-r3/run.txt` E2, E3) and with the reviewer's
   three weakening changes, default privileges, a retained-row delete, a reference update and a truncate (N1–N7: each refused).
**Stop line:** any refusal, any other count, `v1Unchanged: false`. **Rollback:** none needed for a refused migrate (one
transaction). After a successful migrate the database stays forward; V1 reads no V2 data (rehearsed: upgrade rig, V1
on 0031 with V2 rows, `EV/chain/upgrade/`). A `v1Unchanged: false` after a successful migrate is investigated before
step 10 (the V1 image keeps serving); the owner decides (restore into a new database, never in place).

## 9a. [AUTH-GRANT] Let the preflight role read the approval digests (DB; a privilege WRITE, its own authorization)

The coverage check reads `teka_v2_release.edition_approval.media_manifest_sha256`. That is one column grant, run once as
the owner (superuser) on DB, after step 8 (the table exists only then):
```sql
GRANT USAGE ON SCHEMA teka_v2, teka_v2_pilot, teka_v2_release TO teka_preflight;
GRANT SELECT (media_manifest_sha256) ON teka_v2_release.edition_approval TO teka_preflight;
-- for the read-only programme check [AUTH-RO-6] (no household or child data in these tables):
GRANT SELECT ON teka_v2_release.pilot_programme, teka_v2_release.runtime_toggle, teka_v2_pilot.runtime_toggle, teka_v2.runtime_toggle TO teka_preflight;
-- verification (expect eight t):
SELECT pg_catalog.has_schema_privilege('teka_preflight', 'teka_v2', 'USAGE'),
       pg_catalog.has_schema_privilege('teka_preflight', 'teka_v2_pilot', 'USAGE'),
       pg_catalog.has_schema_privilege('teka_preflight', 'teka_v2_release', 'USAGE'),
       pg_catalog.has_column_privilege('teka_preflight', 'teka_v2_release.edition_approval', 'media_manifest_sha256', 'SELECT'),
       pg_catalog.has_table_privilege('teka_preflight', 'teka_v2_release.pilot_programme', 'SELECT'),
       pg_catalog.has_table_privilege('teka_preflight', 'teka_v2_release.runtime_toggle', 'SELECT'),
       pg_catalog.has_table_privilege('teka_preflight', 'teka_v2_pilot.runtime_toggle', 'SELECT'),
       pg_catalog.has_table_privilege('teka_preflight', 'teka_v2.runtime_toggle', 'SELECT');
```
It changes the catalog (an ACL), not V1: the step-8 comparison is already done. Alternative without a grant: run step 9
as the owner's reviewed operator role instead. Removal (end of pilot), its own authorization:
```sql
REVOKE SELECT ON teka_v2_release.pilot_programme, teka_v2_release.runtime_toggle, teka_v2_pilot.runtime_toggle, teka_v2.runtime_toggle FROM teka_preflight;
REVOKE SELECT (media_manifest_sha256) ON teka_v2_release.edition_approval FROM teka_preflight;
REVOKE USAGE ON SCHEMA teka_v2, teka_v2_pilot, teka_v2_release FROM teka_preflight;
```

## 9. [AUTH-RO-3] Backup coverage after the migration (read-only session)

- `python3 -I teka_v2_backup_coverage.py --db "user=teka_preflight dbname=teka_production"` → `covered: true`, `dbV2Tables`
  = the release tree's `migrationTables` (34 for the merged tree; `python3 -I teka_v2_backup_coverage.py` on the tree
  prints it), `dbClassifiedNotYetApplied: []`. Needs step 9a (or the operator role).
- After the next nightly / 15-minute snapshot: `--toc` on its listing → `covered: true`.

## 10. [AUTH-DEPLOY] Deploy the V2-capable web image with V2 OFF (dry run first)

`sudo $T --root $ROOT deploy <web image id printed by load> <sha> --confirm=<first 12 hex> --dry-run`, then without.
The environment must not carry `TEKA_V2_RELEASE` / `TEKA_V2_RELEASE_CONFIRM` (the overlay stays closed).
Exit codes: 0 deployed and verified; 1 refused, nothing changed; 3 failed and the previous application was restored and
verified; 4 `ROLLBACK FAILED` (act manually with `status`; the rollback record is kept). Exits 3/4 never touch the DB.

## 11. [AUTH-RO-4] Smoke, read-only part (read-only session)

`python3 -I deploy/ovh/network/verify_public_edge.py` (liveness 200 with the release, readiness not public, HSTS);
Better Stack `/api/health` green; FootRDC, ActuRDC, SportRDC 200; `sudo $T --root $ROOT status` (V2 closed); the read-only
SQL S3/S4 of `teka_r50_capture.py queries` (0 admitted households, every switch false). Nothing here signs in or writes.

## 11b. [AUTH-SMOKE] Smoke, write part (its own authorization: it writes V1 rows)

A V1 adult (the owner's own account) signs in and plays one V1 day. This WRITES production rows (a session, audit
events, the day's progress): it is a write smoke, authorized separately from [AUTH-RO-4], done by the owner or in the
owner's presence. **Stop line (11 and 11b):** any failure → step R1 below.

## 12. [AUTH-BACKUP-x] Remaining backup installations (each its own authorization)

a. Teka inclusion in the nightly `ovh-db-backup.sh`: `teka_backup_include.py plan` → `preflight` → `apply --confirm=include:<sha12>`.
b. (The 15-minute snapshot timer is installed at step 5b, before step 6.)
c. The V2 media backup timer and its off-site push (`scripts/v2/media-backup/`, `docs/v2-phase07b/ops/MEDIA-BACKUP.md` §4,
   bucket credentials created by the owner). Rehearsed locally: `EV/media/run.txt`.

## 13. [AUTH-PUBLISH, one signed envelope per action] Calendar, then the pilot lessons

Through the v2-operator entry (ROLLOUT-PLAN step 3d). Only lessons of 2026-09-01 … 09-11 whose educator and rights
gates are closed **and** whose every audio file is `HUMAN_ACCEPTED`, `AUTO_ACCEPTED` or `OWNER_POLICY_ACCEPTED` in the
frozen acceptance-state file (sha256-bound, §0 audio gate; amended 2026-12-11); lessons with open audio items are left
out, not waited for. Each edition gets its exact `edition_approval`.

**Audio binding (TD-72, enforced by the operator since 09-A.2).**
1. *Input preparation* (MAC, offline, read-only, no authorization). The freeze folder carries the gate output
   (`audio-gate-pilot.json`, from `scripts/v2/release-candidate/audio_acceptance_gate.py`; exit 1 only means some lessons
   are excluded) and its `FREEZE.SHA256SUMS`. **Package = the production builder, pilot-subset mode** (09-A.2 TASK 2;
   never the rehearsal assembler `docs/v2-phase09a1/release/tools/pilot-packages.ts`), from a clean checkout:
   ```
   F=<freeze dir>   # e.g. …/phase09a1/freeze-final-11
   npx tsx scripts/v2/package-builder/cli.ts build-pilot --rev $(git rev-parse HEAD) \
     --pilot-manifest $F/inputs/pilot-manifest-09a1.json \
     --sources $F/inputs/source-overrides.txt --sources $PWD/docs/v2-phase09a2/release/pilot-base-sources.txt \
     --audio-gate $F/audio-gate-pilot.json --audio-state $F/acceptance-state.json --freeze-sums $F/FREEZE.SHA256SUMS \
     --media-root <reviewed base media root> --first-release --out <new package dir>
   npx tsx scripts/v2/package-builder/cli.ts verify --package <package dir>
   npx tsx scripts/v2/package-builder/cli.ts install --package <package dir> --store <release media store>
   ```
   It packages exactly the lessons the gate marks audioEligible (`--only <slot>…` narrows; a non-eligible slot is
   refused), each from the approved document its `--sources` line names, read from the commit and byte-checked against
   the frozen manifest; gate, state, manifest, freeze-sums and media digests are recorded in
   `release-manifest.json` `inputs.pilotRelease`. Excluded lessons are simply absent. After a real publication, record
   the ledger (`cli.ts ledger --package … --out …`); later builds (corrections, rollbacks, more lessons) use
   `--prior-store <store> --ledger <pins.json>` instead of `--first-release`.
2. *Dry run*: `v2-release.ts publish … --package <dir> --audio-gate <gate.json> --audio-state <acceptance-state.json>`.
   The operator refuses (`audio_not_eligible`) a package with a lesson absent from the gate, not eligible, a file in a
   non-eligible state (`REGENERATION_REQUIRED`, `BLOCKED`, `HUMAN_REVIEW_REQUIRED`, any refusal, or `UNKNOWN` = bytes the
   state never evaluated), or audio that differs in any ref or sha256 from the gate's list for that lesson. It refuses
   (`audio_gate_mismatch` / `audio_gate_invalid`) a state whose sha256 is not the gate's `acceptanceStateSha256`, a gate
   verdict that disagrees with the state, or a gate output without the per-lesson audio list. The dry run prints
   `audioGateSha256`.
3. *Signing*: the owner's publish envelope **must contain `"audioGateSha256": "<sha256 of gate.json>"`** (new member,
   publish only; absent or null for calendar / invite / activate). An envelope without it is refused
   (`approval_mismatch`); an envelope written before 09-A.2 must be re-signed. Template:
   `docs/v2-phase09a2/release/publish-envelope-production.TEMPLATE.json` (every `<…>` replaced by the dry run's values;
   `audioGateSha256` = the dry run's `audioGateSha256` = `shasum -a 256 audio-gate-pilot.json` = the release manifest's
   `inputs.pilotRelease.audioGateSha256`).
4. *Execute*: same flags plus `--execute --approval … --signature … --approver-key …`. The publication transaction
   refuses unless the gate verified in step 2 for this exact package is the one the envelope names; each `published`
   event reason records `audio-gate:<sha256>`.
Corrections and rollbacks follow the same path, with packages from the same builder: a correction is the changed
approved document in a new freeze (new manifest, gate re-run), built with `--prior-store` + `--ledger` (`@n+1`
superseding `@n`, resume closed); a rollback is the earlier approved document built again (a NEW version with the earlier
content, never a rewrite). Re-published earlier bytes must be eligible in the CURRENT gate (else `audio_not_eligible`,
« eligible in the CURRENT gate »).
Then:
- media backup with `--required-digests` (from `teka_v2_backup_coverage.py --db teka_production --emit-required-media F`);
- [AUTH-RO-5] `teka_v2_backup_coverage.py --db … --media-snapshot <snapshot>` → `covered: true`;
- off-site push + `check --full --expect-object-lock`.
**Stop line:** operator refusal (any `audio_*` code included), a package differing from the candidate, coverage not
covered, a gate.json other than the one named in the envelope.

## 13b. [AUTH-PROGRAMME] Record the pilot programme row (W → DB through dbops; a production WRITE, its own authorization)

After step 13 (the pilot lessons of 2026-09-01 … 09-11 are published and approved) and **before** stage 1 activation
(`STAGED-ROLLOUT.md`). Without this row an invited household would see the real calendar (December), not the pilot
lessons (`docs/v2-phase09a/PILOT-ACCESS.md` §2–§3). The owner chooses `starts_on` (the civil date of pilot day 1, after
the window) and the reference text of the decision.

Path (the one reviewed production DB path; nothing is copied to DB): on **W**, the release's verified
production-migrator image through `teka-dbops.sh migrator` (installed at step 3), which mounts the WEB secret file
`teka_migrator_database_url` and the Teka CA, connects with verify-full TLS to the pinned DB address (the `pg_hba` line
for `teka_migrator` from W), proves the target identity, and runs `run.ts pilot-programme`
(`scripts/db/production/programme-lib.ts`). No password or connection string on any command line.
```sh
sudo $D --root $ROOT migrator <sha> --confirm=db-<12 hex of MIGRATOR_IMAGE_ID> -- pilot-programme record --starts-on <YYYY-MM-DD> --recorded-by "<operator>" --reference "<owner decision>"            # dry run: nothing written
sudo $D --root $ROOT migrator <sha> --confirm=db-<12 hex of MIGRATOR_IMAGE_ID> -- pilot-programme record --starts-on <YYYY-MM-DD> --recorded-by "<operator>" --reference "<owner decision>" --execute
```
What it runs, in ONE transaction as `teka_migrator`: refuses unless `current_user` AND `session_user` are `teka_migrator`
(no superuser session, no SET ROLE), 0032 is applied, and every V2 switch is off — the three `runtime_toggle` rows are
locked `FOR SHARE` first, so no switch can turn on before commit; then (parameters, every column written):
```sql
INSERT INTO teka_v2_release.pilot_programme (id, first_lesson_date, last_lesson_date, starts_on, recorded_by, reference, recorded_at)
VALUES (1, '2026-09-01', '2026-09-11', $starts_on, $recorded_by, $reference, now())
ON CONFLICT (id) DO UPDATE SET first_lesson_date = excluded.first_lesson_date, last_lesson_date = excluded.last_lesson_date,
  starts_on = excluded.starts_on, recorded_by = excluded.recorded_by, reference = excluded.reference, recorded_at = excluded.recorded_at;
```
and reads the row back inside the transaction (output `[production-db] pilot-programme {"status":"recorded", …}`). It never
writes a switch. Audit: `teka-dbops` records start/end with the arguments' sha256.
Verification: the output above, then [AUTH-RO-6] below.
What it changes: only how an INVITED, ADMITTED household's pilot day maps to a lesson date. With 0 households and every
switch off (the state here) nobody sees anything new; every gate (canonical database, switches, invitation, visible
editions and approvals, RLS) still applies first.
Rehearsed locally: the same operation through the candidate production-migrator image in the operator rig
(`b2_programme_via_production_migrator`: dry run, record, verify, remove) and on a migrated test database
(`tests/integration/production-programme.test.ts`: refusals with a switch on, as `teka_app`, as a superuser that SET ROLE).
The `teka-dbops.sh` wrapper itself is exercised by its fake-Docker scenarios for `migrator`; this exact production call is
PREPARED-NOT-EXECUTED.
**Stop line:** a refusal, a status other than `recorded`, `switchesOn` ≠ 0.

## 13c. [AUTH-RO-6] Read-only programme check (DB, as `teka_preflight`; needs the 9a grants)

```sh
psql -X -w -A -t -d "user=teka_preflight dbname=teka_production" -c "BEGIN READ ONLY;
  SELECT json_build_object('programme', (SELECT json_agg(p) FROM teka_v2_release.pilot_programme p),
    'switchesOn', (SELECT count(*) FROM teka_v2.runtime_toggle WHERE published_read OR staff_draft_read OR family_enrollment_write)
                + (SELECT count(*) FROM teka_v2_pilot.runtime_toggle WHERE staff_editorial OR family_read OR family_progress)
                + (SELECT count(*) FROM teka_v2_release.runtime_toggle WHERE family_read OR family_progress)); ROLLBACK;"
```
Expected: one row (id 1, 2026-09-01 … 2026-09-11, the owner's `starts_on`), `switchesOn` 0 before stage 1. Password from
the role's `PGPASSFILE`, never on the command line. Also usable at any later time (same tag, its own session).

## 14. AUTHORIZATION GATE — stop here

State at this point: V2 code and schema deployed, pilot content published but **invisible** (no V2 env, all switches
false, 0 households), the pilot programme row recorded (13b). Continue only with `STAGED-ROLLOUT.md` stage 1, which needs its own authorization.

## Rollback (any step)

| Situation | Action | Data |
|---|---|---|
| R1 after step 10, app problem | `sudo $T --root $ROOT rollback --confirm=rollback --dry-run`, then without (one level, to the recorded previous image) | DB stays forward; learner rows untouched |
| Before step 10 | nothing to roll back in the app; a loaded bundle is inert | — |
| Step 8 refused | nothing changed (single transaction) | — |
| After step 8, a DB problem | **no automatic restore.** Restore the step-6 snapshot only into a NEW database (`teka_restore_rehearsal.py`); the restored copy opens with every V2 switch off and reads `closed`; promotion is a separate reviewed owner operation | production DB untouched |
| Pilot programme row wrong or no longer wanted | [AUTH-PROGRAMME-REMOVE]: on W, `sudo $D --root $ROOT migrator <sha> --confirm=db-<12 hex> -- pilot-programme remove` (dry run), then the same with `--execute`; refuses while any V2 switch is on, so it runs after `switches --state off` (end of pilot, or a stop). A corrected row is a new [AUTH-PROGRAMME] (record rewrites every column) | the row only; households keep their history and progress, which reappear on calendar dates |
| Down migrations | never part of a normal rollback; owner decision only; `rollback-0031.sql` refuses while not-assessed records exist | never discards learner rows |
