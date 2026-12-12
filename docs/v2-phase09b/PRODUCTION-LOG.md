# Phase 09-B production log (owner authorizations of 2026-12-11)

Evidence: `teka_edu-evidence/phase09b-prod/` and `teka_edu-evidence/phase09a2-prod/`. Times are UTC.

| When | Authorization | Action | Result |
|---|---|---|---|
| 16:40 | AUTH-ROLE | `teka_preflight` on DB `vps-34a67c11` | Done. Password set by the owner; connection test unproven (no `.pgpass` yet) |
| 17:5x | AUTH-GH | push 91922b75 → `codex/phase4-v2-household-09b` | `quality` run 48843227196 started; lab and ops-tests green |
| 18:04 | AUTH-DRILL | fetch snap15 `20261211T175311Z` (sha `bdfed83c…` = receipt), streamed, no server write | OK |
| 18:05 | AUTH-DRILL | runs r1 and r2 refused | r1: key layout not accepted by the tool; r2: `teka_preflight` grants not mirrored. Tool fixed (a901dab6, tests OK) |
| 18:06 | AUTH-DRILL | run r3 into `teka_restore_check_20261211` on MAC (Docker, `--network none`) | **PASS**: 24 migrations, 59 public tables, seal `closed`, 0 V2 switches on, identity unchanged; container, work dir and ciphertext deleted |
| 18:06 | AUTH-RO-1 (WEB) | status, releases/current, kit hashes, containers, capacity | V1 `17d3b785` image `f3000c6b…` healthy; mode `owner_offline_signed`; kit = 17d3b785 files; avail. memory 5.6/7.7 GiB, load 1.5/4 CPU, disk 34 GB free, 0 OOM in 7 days; teka 357/512 MiB |
| 18:07 | AUTH-RO-1 (public) | edu, footrdc, acturdc, sportrdc | all 200 |
| 16:38 | AUTH-RO-1 (DB) | identity, roles, hba, backups | nightly `POSTGRES_DATABASES=()` (Teka NOT in the nightly); Teka covered by `teka-db-snapshot` (snap15 2 days, daily 35 days, `TEKA_SNAPSHOT_OK` every 15 min) |
| pending | AUTH-RO-1 (DB preflight) | `teka_v2_migration_preflight.py` as `teka_preflight` | waits for the owner's `.pgpass` command |

Pending migrations in 91922b75: 9, from `0024_v2_foundations` to `0032_v2_pilot_programme` (journal 33 entries;
production 24).
| 2026-12-12 06:32 | AUTH-TOOL | 6 files at 91922b75 installed in `kit-teka` (backup `kit-teka-backup-20261212T063218Z`); hashes match; `teka-release.sh status` OK (V1 running, V2 disabled); `teka_release.py` loads | **DONE**. `teka-dbops.sh status` shows that the target-conf pins are missing, and that `compose.migrator.yaml` on WEB is V1's (3de0f7ca), not 91922b75's (cec68b8e). Both are needed for the migration: new owner authorization requested (AUTH-TOOL-CONF) |
| 2026-12-12 06:31 | AUTH-SIGN (owner) | record `ed3b500f…` signed (good signature, SHA256:hk1sHIVJ…), expires 2026-12-13T06:31:52Z; copy to WEB under way | signed; transfer in progress |
| 2026-12-12 06:58 | AUTH-SIGN transfer | bundle + signed record on WEB; `sha256sum -c` 7/7 OK; record `ed3b500f…` identical to the Mac copy; not consumed | **DONE** |
| 2026-12-12 07:00 | AUTH-SNAP | `teka-db-snapshot.service` → `TEKA_SNAPSHOT_OK` snap15 `teka_production_20261212T070028Z`, 4,891,769 B, `f747b8d82559d9ccbe8caf7f1217be7a564d26cd68776b2c8160650601f3d28a`; restore check on the Mac PASS (r1 refused: Docker stopped, nothing decrypted); `validate` → **RECEIPT VALID**, receipt `c36f4ec7…` | **DONE**. Receipt tool extended for snap15/daily keys (aca3aaa8, d3e844f2; 152 tests OK; fresh-context review: no defects, its hardening finding applied). Gate identity to recapture ≤ 1 h before migrating |
| 2026-12-12 07:04 | AUTH-LOAD | dry run then real: web `sha256:0ee50780…` (config **39091bb6…**), migrator `sha256:2a5830ee…` (config **3c8e5a0d…**); mapping re-verified from the bundle (manifest hash → config digest); V1 still running; four sites 200 | **DONE**. Confirm prefixes follow the IMAGE ID: `db-2a5830ee7b31`, `op-2a5830ee7b31`, deploy `0ee507805f5c` |
| 2026-12-12 07:35 | AUTH-TOOL-CONF | `compose.migrator.yaml` → cec68b8e (backup `.bak-v1-20261212T073513Z`); 3 conf lines added (conf backup `.bak-20261212T073513Z`); `teka-dbops status`: 3 configured | **DONE** |
| 2026-12-12 07:36 | AUTH-RO-1 (DB) | `.pgpass` OK (`teka_preflight`, read-only `on`); GO check: head 0023, 9 pending, treeDigest `392863e2…` pinned, 0 blockers, 0 locks | **DONE** |
| 2026-12-12 07:36 | receipt refresh | fresh gate → RECEIPT VALID (`dc1262b0…`) for `f747b8d8…` | **DONE** |
| 2026-12-12 07:37 | AUTH-RO-2 + AUTH-MIGRATE | BEFORE go true; verify 24; `migrate --backup-sha256=f747b8d8… --expect-final-tag 0032_v2_pilot_programme` → applied 9, 33 recorded; verify 33; compare → **v1Unchanged true**, 0 catalog changes, privilege change = reviewed `teka_ctx_user()` only, +4 admin functions (0029), 4 new schemas. The AFTER capture flagged one V1 idle-in-transaction session (transient; recheck 07:38 → 0) | **DONE** |
| 2026-12-12 07:38 | AUTH-GRANT | §9a grants, verification 8 × t | **DONE** |
| 2026-12-12 07:38 | AUTH-RO-3 | coverage: covered true, dbV2Tables 34 = migrationTables 34, no gaps | **DONE** (snapshot TOC check after the next snapshot run) |
| 2026-12-12 07:39 | AUTH-DEPLOY | dry run, then real: `deploy sha256:0ee50780… (config 39091bb6…) --confirm=0ee507805f5c` → running, healthy, ready in 10 s; rollback target V1 f3000c6b | **DONE** |
| 2026-12-12 07:39 | AUTH-RO-4 | status: 91922b75, `v2: disabled`; edu/connexion/footrdc/acturdc/sportrdc 200; V2 routes 404; switches all false (3 tables); 0 programme, 0 pilot household, 0 enrollment; memory 5.9 GiB available, disk 34 GB free, 0 OOM; container limits unchanged | **DONE**. **Batch 2 complete.** |
| 2026-12-12 08:42 | AUTH-CONF-V2 | V2_APPROVER_KEY_SHA256=5da1211d… (pin re-derived from the public key), V2_MEDIA_ROOT, V2_OVERLAY_SHA256=93bb0c4d… (file verified); conf backup `.bak-batch3-20261212T084230Z`; V2 still disabled | **DONE** |
| 2026-12-12 08:43 | AUTH-RO-ID | `<family account e-mail>`: **0 accounts** (exact and case-insensitive); the DB holds 2 accounts and 1 household in total, which were not read further | **STOP**: the owner must name the sign-in address or create the account |
| 2026-12-12 08:44 | AUTH-SNAP-3 | snap15 `20261212T084346Z`, `a9560ec2…`; restore on the Mac PASS (33 migrations); RECEIPT VALID `e1c569bc…` | **DONE** (post-migration backup verified) |
| 2026-12-12 08:49 | AUTH-MEDIA | 444 entries transferred (MEDIA-OK), `web-install.sh` (02988c0a…, the same on both sides) installed `media/v2-release/758206a9…` root 755/644 | **DONE** |
| 2026-12-12 08:45 | AUTH-MEDIA-BACKUP-1 | `age` absent on WEB | **BLOCKED**: owner authorization for `apt install age` requested |
| 2026-12-12 09:18 | AUTH-RO-ID (<owner admin e-mail>) | account `<owner account>` active, verified, MFA on; staff grants editorial_owner + pedagogical_admin (state `pending_mfa_enrollment`, the only state the schema allows); **no household membership, no child**. V1 rule: an account with a staff grant can neither create a household nor open family pages (`households.ts:113`, `staff_access_disabled`) | **STOP**: owner decision (separate family account, or a reviewed code change) |
| 2026-12-12 09:19 | age | `apt-get install age` 1.2.1-1build1 (Ubuntu) on WEB | **DONE** |
| 2026-12-12 09:20 | AUTH-MEDIA-BACKUP-1 | tool dd8972a8… → encrypted repo `/srv/tootiye/backup/teka-media-backup/teka-v2-media` (age, recipient = the DB backups' one), 444 files, snapshot `d719c017…`; verify + check-repo OK; Mac: deep verify OK, isolated restore of 444 files identical byte for byte to the signed package; copy deleted | **DONE** (coverage `--required-media` after publish) |
| 2026-12-12 09:21 | AUTH-CALENDAR | cal-1 envelope re-verified (pin 5da1211d…, subject 5385983b…, expiry 20:54Z) and installed; launcher dry run + tool dry run OK | **WAITING**: `--execute` needs the owner's typed confirmation in an interactive terminal |
| 2026-12-12 10:15 | calendar recovery (read-only) | The owner's SSH session dropped at the typed prompt (10:04). The lock is **not stale**: PID 2842420 (teka-dbops) alive, container `teka-prod-dbops-v2operator-run-c379911d2c99` Up, node `v2-release.ts` waiting at the prompt on a dead pts. DB: no operator session, 0 ungranted locks, `calendar_profile_version` = 0 (nothing published). Approval e1d4ebae not consumed, valid until 20:54:49Z | lock NOT removed; recovery = stop that one container (teka-dbops then logs `dbops end` and releases its lock through its EXIT trap); owner authorization requested |
| 2026-12-12 10:20 | calendar recovery (authorized) | re-checked: lock owner = PID 2842420 = the cal-1 calendar operator, 0 non-app DB sessions, 0 calendar versions; `docker stop` of that one container → `dbops end exit=143`, lock released by its EXIT trap, no container left; dry runs repeated OK (subject 5385983b…); cal-1 unchanged (e1d4ebae…) and unconsumed | **RECOVERED**; the owner re-runs the interactive execute |
| 2026-12-12 10:21 | AUTH-RO-ID (<family account e-mail>) | family account `<family account>` active, verified, no staff grant; owner of household `<household>` (active, 1 member), 1 child profile | **DONE** (exactly one row) |
| 2026-12-12 10:20 | AUTH-CALENDAR (owner, interactive) | `dbops end exit=0`; `calendar_profile_version` = 1 | **DONE** |
| 2026-12-12 10:27 | envelopes pub-1 + inv-1 (owner) | re-verified: publish f01d9ef7… (subject e164344b…, manifests [758206a9…], audio gate 5410343c…, actor <owner account>, expires 22:24:47Z); invite 123d6e4c… (subject a7e44217…, household <household>, Africa/Kinshasa, expires 22:26:24Z); pin 5da1211d… | **verified** |
| 2026-12-12 10:40 | pub-1 / inv-1 transfer + install | hashes identical on both sides; package byte-identical (446 files) + gate + state; 451 files | **DONE** |
| 2026-12-12 10:41 | publish dry runs | launcher OK; tool: subject e164344b…, newManifest 758206a9…, audioGate 5410343c…, 24 editions | **ready**: owner's interactive execute |
| 2026-12-12 10:42 | AUTH-PROGRAMME + RO-6 | dry run, then execute, then verify: id 1, window 2026-09-01…09-11, starts_on 2026-12-12; switches all false | **DONE** |
| 2026-12-12 10:47 | AUTH-PUBLISH (owner, interactive) | `dbops end exit=0`; 24 editions (PS 8, MS 8, GS 8; 2026-09-01…09-11), 24 edition_approval on 758206a9…, 0 content_sha256 mismatches | **DONE** |
| 2026-12-12 10:48 | AUTH-RO-5 | DB: covered true, dbApprovedMediaManifests 1, required = 758206a9…; WEB: media backup `--required-digests` OK, snapshot `e306cb56…` (age); coverage `--required-media` + `--db` with that snapshot → covered true | **DONE** |
| 2026-12-12 10:49 | AUTH-V2-ENABLE | dry run, then real: overlay on 0ee50780…, healthy, media read-only, DB switches unchanged (all false); edu 200, /app 303, footrdc/acturdc/sportrdc 200 | **DONE** |
| 2026-12-12 10:54 | AUTH-INVITE (owner, interactive) | `dbops end exit=0`; pilot_household = exactly 1 row: <household> Africa/Kinshasa, invited 10:54:19Z, not revoked | **DONE** |
| 2026-12-12 11:00 | act-ro-1 | envelope 6aff9e32… verified (subject edaf0137…, manifests [758206a9…], expires 22:53:49Z, pin 5da1211d…); transferred and installed; dry runs OK (read-only = publishedRead + familyRead; enrollment/progress false) | **ready**: owner's interactive execute |
| 2026-12-12 11:29 | AUTH-SWITCH-RO (owner, interactive) | switches: teka_v2.published_read=t, teka_v2_release.family_read=t, the rest false; 1 household admitted; owner check with <family account e-mail>: satisfactory (owner statement) | **DONE** |
| 2026-12-12 11:32 | act-on-1 | envelope 06507296… verified (subject 6f70fd75…, manifests [758206a9…], expires 23:30:27Z); transferred, installed, dry runs | ready: owner's interactive execute |
| 2026-12-12 12:35 | AUTH-SWITCH-ON (owner, interactive) | `dbops end exit=0`. Verified 12:38: teka_v2 published_read=t, family_enrollment_write=t (staff_draft_read=f); teka_v2_release family_read=t, family_progress=t; 1 household admitted, none revoked; 24 editions / 24 approvals on 758206a9…; 444 media present; 1 class enrollment already made by the owner; admin account unchanged (active, MFA, 2 grants); W: healthy, 5.7 GiB available, load 1.35/4 CPU, Teka 130/512 MiB, 0 error lines in 2 h of app logs; container limits unchanged; DB load 0.3; edu 200, /app 303, footrdc/acturdc/sportrdc 200 | **PRIVATE PILOT ACTIVE.** First private production activation: 2026-12-12 |

## Rollback (no signature needed)
- `switches --state off` (v2-operator, any installed input; typed `switches teka_production`);
- `revoke` (inv-1; hidden household UUID, typed `revoke teka_production`);
- `teka-release.sh v2-disable --confirm=v2-disable`;
- `rollback --confirm=rollback` (back to V1 `f3000c6b…`).
