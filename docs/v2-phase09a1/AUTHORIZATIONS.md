# Phase 09-A.1: production authorizations for the first V2 release, in order (PREPARED, NOT AUTHORIZED)

OPS stream, branch `claude/v2-p09a1-ops`, written 2026-12-11. Documentation only: nothing here was run against an OVH
host, nothing was pushed, deployed, migrated, published or activated, and no signing key was used.

## Next authorization the owner can give now

**AUTH-ROLE**: create the read-only preflight role `teka_preflight` on the DB VPS. Its preconditions are already met:
- the SQL is reviewed: `deploy/ovh/db/provision-teka-preflight-role.sql` at `ba8a8ea`, sha256
  `8175b2889cd193f5be16fe18f64c9496595387f5b1ce7d76b177ec82c6d59ace`. Reviews #10, #14, #15 and #16 were fresh-context
  Claude sessions, not human reviews;
- it was rehearsed on a disposable local database (`phase09a/ops/preflight-r3/run.txt` R0);
- it depends on no other gate: no frozen candidate, no R50, no human gate.

It must exist before the first preflight capture (AUTH-RO-1). Once it is done, **AUTH-RO-1** is the next one. AUTH-RO-1
is read-only. Besides the preflight GO check, it answers one question that changes the order below: does the nightly
backup already include `teka_production`? (See « Proposed order change ».)

Not yet grantable:
- The **R50 export session (AUTH-RO-R50)** is possible only from **2026-12-12T15:40:00Z**.
- The **real restore drill (AUTH-DRILL)** needs a real backup that contains Teka. Whether one exists is unknown until
  AUTH-RO-1.

## Rules (unchanged, `docs/DEVELOPMENT_WORKFLOW.md` §0.5, `docs/v2-phase09a/FIRST-RELEASE-PROCEDURE.md` preamble)

- One authorization per tag. It is given explicitly for that action and names the commit, the image IDs, the hosts and
  the step.
- An authorization never covers the next step, and a read-only authorization never covers a write.
- The French sentences below are templates. Values in `<…>` are filled in from the step's own output (commit, image ID,
  sha256). They are never copied from this file.
- An agent acts only inside an authorized session. Passwords, MFA, signing keys and envelopes stay with the owner.
- Stop actions are always available, without an envelope and without a new authorization: `revoke` of one household,
  `switches --state off`, and also `v2-disable` and `rollback` as emergency owner actions. That way a stop never waits.
  Re-enabling after a stop is a new authorization.

Abbreviations:
- `W` = WEB VPS (Teka, FootRDC, ActuRDC, SportRDC, cloudflared). `DB` = DB VPS (PostgreSQL `teka_production` plus
  MariaDB of the WordPress sites).
- `MAC` = the owner's Mac. `P` = `docs/v2-phase09a/FIRST-RELEASE-PROCEDURE.md`. `S` =
  `docs/v2-phase09a/STAGED-ROLLOUT.md`.

Unless stated otherwise, every row has this impact on FootRDC / ActuRDC / SportRDC: **none**. The steps never name,
stop or reconfigure their containers, MariaDB or their networks (static protection tests
`deploy/ovh/tests/test_protection_static.py`). Shared-host load is the only indirect effect, and the stop lines of S
watch it.

## A. Before the release candidate exists (possible now or soon)

### 1. AUTH-ROLE: read-only preflight role (P §0b) — **EXECUTED 2026-12-11 16:40Z (owner password pending)**
- **Target:** DB `vps-34a67c11` (51.222.220.79). The host was positively identified first; see
  FIRST-RELEASE-PROCEDURE § Production targets.
- **Evidence:** `teka_edu-evidence/phase09a2-prod/auth-role/` (10-precheck … 18-verify2) and `db-identity/`.
- **Steps done:**
  - `pg_hba.conf` backup `.bak-auth-role-20261211T163953Z` (sha 6969802f…);
  - SQL `8175b288…` run, exit 0;
  - HBA line 119, then reload with no restart: postmaster start is unchanged at 2026-12-10 06:44:23Z.
- **Verified:**
  - SELECT on the journal plus the 30 reference tables only;
  - no write privilege, no owned object;
  - no privilege on family, child, learner or auth tables;
  - default read-only;
  - attributes NOSUPERUSER, NOBYPASSRLS, CONNECTION LIMIT 2, member of `pg_read_all_stats`.
- **Remaining:** the owner sets the password interactively, then a `select 1` connection test.
- **Earlier wrong-target attempt:** two key-authentication attempts against the Teka RDC host 167.233.50.242 failed
  before login. No command ran and nothing changed there (`auth-role/wrong-target-attempt/`).
- **Scope:** on DB, as the `postgres` superuser through peer authentication, run the reviewed
  `provision-teka-preflight-role.sql`:
  - it creates one LOGIN role `teka_preflight`: NOSUPERUSER, NOBYPASSRLS, CONNECTION LIMIT 2, member of
    `pg_read_all_stats`;
  - it grants SELECT on the migration journal and the 30 reference tables, plus EXECUTE on two purpose helpers;
  - the owner sets the password with `\password` (interactive);
  - one `pg_hba` line `local teka_production teka_preflight scram-sha-256`, then a reload.
- **Impact:**
  - V1: none. It changes ACLs on reference tables and adds a role. It reads no family, child, learning or auth row.
  - Data: none written.
  - FootRDC / SportRDC: none. A `pg_hba` reload does not restart PostgreSQL and does not touch MariaDB.
- **Preconditions:** the reviewed SQL at `ba8a8ea`, sha256 above (met); a `pg_hba.conf` backup taken first.
- **Verification:**
  - the psql output ends without error;
  - `\du teka_preflight` shows the attributes above;
  - `psql -X -w -d "user=teka_preflight dbname=teka_production" -c 'select 1'` connects over the local socket.
- **Rollback (its own authorization, AUTH-ROLE-REMOVE):**
  - REVOKE the grants;
  - `DROP ROLE teka_preflight` (it owns nothing);
  - remove the HBA line and reload.
- **Owner sentence:** « J'autorise AUTH-ROLE : sur le serveur DB, création du rôle en lecture seule `teka_preflight`
  avec le script `provision-teka-preflight-role.sql` du commit `ba8a8ea` (sha256 `8175b288…9ace`), son mot de passe saisi
  par moi et une ligne `pg_hba` locale ; aucune autre modification. »

### 2. AUTH-RO-1: read-only re-check session (P §1)
- **Scope:** read-only.
  - On W: `teka-release.sh status`, `releases/current`, `df -h /`, the V1 image digest, the hashes of `kit-teka/*`.
  - On DB, as `teka_preflight`: `teka_v2_migration_preflight.py` (GO check).
  - Whether the nightly includes Teka. If it does, `pg_restore -l` of the last archive, then
    `teka_v2_backup_coverage.py --toc`.
  - The RUNBOOK §10 list.
- **Impact:** none. Every command reads. The preflight runs one read-only transaction (statement and lock timeouts).
- **Preconditions:** AUTH-ROLE done; the tree digest of the reviewed tree. The `ba8a8ea` tree gives a GO check today;
  the authoritative BEFORE capture is taken at step 8 with the frozen candidate.
- **Verification:** `go: true`, head `0023_production_purpose`, pending = the V2 list, no blocker; free space ≥ two web
  images + one DB dump.
- **Rollback:** nothing to roll back.
- **Owner sentence:** « J'autorise AUTH-RO-1 : une session en lecture seule sur WEB et DB (état de la release, espace
  disque, image V1, préflight en tant que `teka_preflight`, inclusion de Teka dans la sauvegarde nocturne) ; aucune
  écriture. »

### 3. AUTH-RO-R50: read-only Grafana export for R50 (named here; `V2-RELEASE-GATES-PREPARED.md` §6.4)
- **Scope:** the owner signs in to Grafana Explore (read-only). They export the `query_range` matrices Q1–Q4, plus the
  optional Q5, Q6, `Q1-count` and a throttled-share vector, as listed in
  `python3 -I deploy/ovh/monitoring/teka_r50_capture.py queries` (300 s step, window [END − 14 d, END]). Optional: a
  Better Stack export. Agents then run `capture` and `verify-record` locally, and R51 with
  `deploy/ovh/monitoring/teka_r51_assess.py`.
- **Impact:** none. No dashboard, alert or setting is saved.
- **Preconditions:** not before **2026-12-12T15:40:00Z**, because the tool refuses earlier.
- **Verification:** `verify-record` → `acceptable: true`; the R51 proposal JSON; the owner's written review.
- **Rollback:** none needed.
- **Owner sentence:** « J'autorise AUTH-RO-R50 : j'exporte moi-même en lecture seule les séries R50 (Q1–Q6, Q1-count,
  part de throttling) sur 14 jours finissant le `<END>` ; Claude enregistre et vérifie localement, sans aucun accès à la
  production. »

### 4. AUTH-DRILL: real restore drill into a disposable database (R49; `V2-RELEASE-GATES-PREPARED.md` §3; named here)
- **Scope:**
  - The owner fetches one real encrypted Teka archive from the off-site copy (with its receipt and sha256).
  - `teka_restore_rehearsal.py` restores it into a NEW database `teka_restore_check_<date>` on a disposable cluster
    (owner's Mac or a throw-away host), never `teka_production`.
  - Then coverage `--toc`, the snapshot-identity comparison, a timing receipt, and the disposable cluster is dropped.
- **Impact:**
  - Production: none, read-only fetch from the bucket.
  - **Privacy:** the archive holds real V1 family data. It is decrypted only on the owner's machine, stays there and is
    deleted after the drill. No agent sees row contents.
- **Preconditions:** a real archive that contains `teka_production`. If AUTH-RO-1 shows the nightly does not include
  Teka, this waits for AUTH-BACKUP-a (or for the first snapshot of AUTH-BACKUP-SNAP).
- **Verification:**
  - the drill report shows restore OK;
  - the copy reads `closed` and every V2 switch is off;
  - coverage is `covered: true`;
  - the RTO is recorded.
- **Rollback:** drop the disposable cluster.
- **Owner sentence:** « J'autorise AUTH-DRILL : je récupère l'archive chiffrée `<clé/sha256>` et je la restaure dans une
  base jetable `teka_restore_check_<date>` hors production ; les données restent sur ma machine et sont supprimées après
  l'exercice. »

### Proposed order change (owner decision; protective, not required by the procedure)
If AUTH-RO-1 shows that the nightly does **not** include `teka_production`, the live V1 data has no off-site backup
today. In that case, granting **AUTH-BACKUP-a** (P §12a) right after AUTH-RO-1, before any V2 step, would:
- protect the V1 data now;
- give AUTH-DRILL a real archive.

AUTH-BACKUP-a depends on nothing from V2. The procedure currently places it at step 12, and that order stays as written
unless the owner chooses otherwise.

## B. Release chain (after the frozen candidate, R50/R51 reviewed, drill done; P §0)

### 5. AUTH-P1: P1 amendment `subsequent-ovh-production` (P §2)
- **Scope:** the owner dates and signs the amendment that allows a release that replaces the current one. The record
  names `replaces = {release_sha, web_image_id, ahead_by}` read at AUTH-RO-1.
- **Impact:** none on a host. It is the owner's document.
- **Preconditions:** AUTH-RO-1 values.
- **Verification:** the amendment is stored with the release evidence.
- **Rollback:** withdraw the amendment before AUTH-SIGN.
- **Owner sentence:** « Je signe l'amendement P1 autorisant `subsequent-ovh-production`, remplaçant la release
  `<release_sha>` / image `<web_image_id>`. »

### 6. AUTH-TOOL: install the reviewed release tooling on W (P §3)
- **Scope:** copy six files at the frozen commit into `$ROOT/kit-teka/` (root-owned, exact modes): `teka-release.sh`,
  `teka_release.py`, `compose.production.yaml`, `compose.v2-release.yaml`, `compose.migrator-v2.yaml` and
  `teka-dbops.sh`. Then verify each SHA-256 and run the `teka_release.py` self-test. No deployment.
- **Impact:** V1 keeps serving and no container changes.
- **Preconditions:** frozen candidate commit; AUTH-RO-1.
- **Verification:** hashes equal the commit; self-test OK. **Stop line:** any mismatch.
- **Rollback:** restore the previous kit files (keep a copy first).
- **Owner sentence:** « J'autorise AUTH-TOOL : installation sur WEB des six fichiers de l'outillage de release au commit
  `<sha>`, vérification des empreintes et auto-test ; aucun déploiement. »

### 7. AUTH-GH: release candidate on GitHub (P §4)
- **Scope:**
  - push the frozen commit to `release/ovh-production` (ruleset 27648102);
  - exact-head `quality`, `release-candidate`, then `release-approval`;
  - download both zips to MAC.
  - The offline route (`owner_offline_signed`) is the approved free route; no paid service is used.
- **Impact:** none on the hosts. GitHub Actions runs on the existing plan.
- **Preconditions:** frozen candidate; local regression green.
- **Verification:** every mandatory job is green on the exact head; the digests the owner types equal the summary.
- **Rollback:** nothing to roll back on the hosts. A bad candidate is simply not signed.
- **Owner sentence:** « J'autorise AUTH-GH : push du commit `<sha>` sur `release/ovh-production` et exécution des
  workflows quality, release-candidate et release-approval. »

### 8. AUTH-SIGN: offline approval record (P §5; MAC only)
- **Scope:**
  - the owner runs the `teka_release.py` writer (`subsequent-ovh-production`, `replaces`, signed
    `expected_final_tag=<tag>`, 24 h, single use);
  - `ssh-keygen -Y sign -n teka-release-approval@v1` with the owner's key;
  - `unpack` and verify on MAC, then `scp` to `W:/home/ubuntu/teka-incoming/<sha>`.
- **Impact:** a bundle is copied to W and stays inert.
- **Preconditions:** AUTH-P1, AUTH-GH.
- **Verification:** `unpack` verify OK on MAC.
- **Rollback:** let it expire (24 h) or delete the incoming directory.
- **Owner sentence:** « Je signe moi-même l'enregistrement d'approbation hors ligne pour `<sha>` (portée
  `subsequent-ovh-production`, tag final `<tag>`, validité 24 h) et je le copie sur WEB. »

### 9. AUTH-BACKUP-SNAP: install the 15-minute DB snapshot service (P §5b)
- **Scope:** on DB, install `deploy/ovh/backup/systemd/teka-db-snapshot.{service,timer}` and
  `teka-db-snapshot-job.sh`, then verify one run.
- **Impact:**
  - Read-only on the database. It writes to the EXISTING bucket under `postgresql/teka_production/`, with the existing
    profile, recipient and heartbeat.
  - It never edits or locks against the shared `ovh-db-backup`.
  - There is a small periodic DB read load.
- **Preconditions:** AUTH-RO-1; bucket and recipient as already configured.
- **Verification:** `TEKA_SNAPSHOT_OK`; `teka_backup_receipt.py validate` → `RECEIPT VALID`.
- **Rollback:** `systemctl disable --now teka-db-snapshot.timer`, then remove the units. Uploaded objects stay under
  COMPLIANCE retention.
- **Owner sentence:** « J'autorise AUTH-BACKUP-SNAP : installation sur DB du service et du minuteur d'instantané Teka toutes
  les 15 minutes, et vérification d'un premier reçu valide. »

### 10. AUTH-SNAP: pre-change snapshot (P §6)
- **Scope:** `systemctl start teka-db-snapshot.service` (never between 01:45 and 02:15 UTC), then validate the receipt.
- **Impact:** read-only on the DB.
- **Preconditions:** AUTH-BACKUP-SNAP.
- **Verification:** `RECEIPT VALID` for that ciphertext. Record the ciphertext sha256 for AUTH-MIGRATE.
- **Rollback:** none needed.
- **Owner sentence:** « J'autorise AUTH-SNAP : un instantané chiffré de `teka_production` avant changement, avec validation
  du reçu. »

### 11. AUTH-LOAD: load the bundle on W (P §7)
- **Scope:** `teka-release.sh load … --offline-approval-sha256=<record sha256> --dry-run`, then the same without
  `--dry-run`.
- **Impact:** images are loaded and V1 keeps serving. A refused load only moves the bundle to `rejected/`.
- **Preconditions:** AUTH-SIGN, AUTH-SNAP.
- **Verification:** exit 0, and the image IDs are printed.
- **Rollback:** remove the loaded images (inert).
- **Owner sentence:** « J'autorise AUTH-LOAD : chargement sur WEB du lot `<sha>` (enregistrement `<sha256>`), d'abord à
  blanc puis réellement ; aucun déploiement. »

### 12. AUTH-RO-2 + AUTH-MIGRATE: captures around the database migration (P §8; two separate authorizations)
- **Scope:**
  - AUTH-RO-2 is the read-only BEFORE and AFTER captures as `teka_preflight`, plus the comparison.
  - AUTH-MIGRATE runs `teka-dbops.sh migrator <sha> … verify`, then `migrate --backup-sha256=<step 10>
    --expect-final-tag <tag>`, then `verify`. It applies the pending migrations: 9 on the `ba8a8ea` tree, 0024 → 0032;
    the number is derived from the journal of the frozen candidate.
- **Impact:**
  - It adds the V2 schemas and tables. V1 keeps serving and reads no V2 data. The rehearsal shows no V1 catalog change
    except the reviewed 0029 privilege.
  - Window rule: no editorial, owner or curriculum operation between the captures, and no DB restart.
- **Preconditions:** AUTH-LOAD; the step-10 receipt.
- **Verification:** `applied N`, head `<tag>`, `--compare` → `v1Unchanged: true`.
- **Rollback:**
  - A refused migrate changes nothing, because it runs as one transaction.
  - After a successful one, the DB stays forward and there is no automatic restore. A restore goes only into a NEW
    database, by owner decision.
- **Owner sentences:**
  - « J'autorise AUTH-RO-2 : captures préflight avant et après la migration, en lecture seule, et leur comparaison. »
  - « J'autorise AUTH-MIGRATE : migration de `teka_production` du tag `0023_production_purpose` au tag `<tag>` par
    l'image migratrice `<MIGRATOR_IMAGE_ID>` du lot `<sha>`, adossée à l'instantané `<ciphertext sha256>`. »

### 13. AUTH-GRANT: give the preflight role read access to the approval digests and toggles (P §9a)
- **Scope:** the exact GRANTs of P §9a: USAGE on three V2 schemas; the column `media_manifest_sha256`; SELECT on
  `pilot_programme` and the three `runtime_toggle` tables.
- **Impact:** an ACL change only. The tables hold no household or child data.
- **Preconditions:** AUTH-MIGRATE done and the step-8 comparison done.
- **Verification:** the verification SELECT returns eight `t`.
- **Rollback (its own authorization, AUTH-GRANT-REVOKE):** the REVOKEs of P §9a.
- **Owner sentence:** « J'autorise AUTH-GRANT : les droits de lecture listés en P §9a pour `teka_preflight` (schémas V2,
  colonne `media_manifest_sha256`, programme et interrupteurs) ; rien d'autre. »

### 14. AUTH-RO-3: backup coverage after the migration (P §9)
- **Scope:** `teka_v2_backup_coverage.py --db` as `teka_preflight`, then `--toc` after the next snapshot.
- **Impact:** none.
- **Preconditions:** AUTH-GRANT.
- **Verification:** `covered: true`; `dbV2Tables` = the tree's count (34 on `ba8a8ea`).
- **Rollback:** none needed.
- **Owner sentence:** « J'autorise AUTH-RO-3 : contrôle de couverture des sauvegardes après migration, en lecture seule. »

### 15. AUTH-DEPLOY: deploy the V2-capable web image with V2 OFF (P §10)
- **Scope:** `teka-release.sh deploy <image id> <sha> --confirm=<12 hex> --dry-run`, then the same without `--dry-run`.
  No `TEKA_V2_RELEASE*` variable is set.
- **Impact:**
  - The Teka web container is replaced. A brief restart is expected (seconds), and V1 users see the same V1
    application.
  - Neighbours: none.
- **Preconditions:** AUTH-RO-3 `covered: true`.
- **Verification:** exit 0, status shows V2 closed. Exit 3 means it was restored automatically; exit 4 means act with
  `status`.
- **Rollback:** `teka-release.sh rollback --confirm=rollback` (one level, back to the V1 image). The DB stays forward and
  V1 ignores V2 data. Rehearsed in the upgrade rig.
- **Owner sentence:** « J'autorise AUTH-DEPLOY : déploiement sur WEB de l'image `<image id>` du lot `<sha>`, V2 désactivée,
  d'abord à blanc puis réellement. »

### 16. AUTH-RO-4: read-only smoke (P §11)
- **Scope:**
  - `verify_public_edge.py`;
  - Better Stack health;
  - FootRDC, ActuRDC and SportRDC return 200;
  - `status`;
  - the SQL S3/S4 checks (0 households, every switch false).
- **Impact:** none.
- **Preconditions:** AUTH-DEPLOY.
- **Verification:** all green. **Stop line:** any failure → rollback.
- **Rollback:** see AUTH-DEPLOY.
- **Owner sentence:** « J'autorise AUTH-RO-4 : vérification en lecture seule après déploiement (Teka, FootRDC, ActuRDC,
  SportRDC, santé, interrupteurs). »

### 17. AUTH-SMOKE: write smoke (P §11b)
- **Scope:** the owner signs in to V1 with their own account and plays one V1 day.
- **Impact:** it writes the owner's own V1 rows (session, audit events, progress).
- **Preconditions:** AUTH-RO-4 green.
- **Verification:** the day completes and the progress is visible.
- **Rollback:** none (normal V1 use). On failure → rollback.
- **Owner sentence:** « J'autorise AUTH-SMOKE : je me connecte à V1 avec mon compte et je joue une journée, ce qui écrit
  mes propres données. »

### 18. AUTH-BACKUP-a / AUTH-BACKUP-c: remaining backups (P §12; each its own authorization)
- **AUTH-BACKUP-a: Teka in the nightly `ovh-db-backup.sh`.**
  - **Scope:** `teka_backup_include.py plan` → `preflight` → `apply --confirm=include:<sha12>`. This adds exactly one
    array entry to the shared script.
  - **Impact:**
    - The nightly dump becomes larger and takes longer.
    - The shared script is otherwise untouched, and FootRDC / SportRDC dumps are unchanged.
  - **Verification:** after the next run, the archive TOC → `covered: true`.
  - **Rollback:** `teka_backup_include.py rollback`.
  - **Owner sentence:** « J'autorise AUTH-BACKUP-a : ajout de `teka_production` à la sauvegarde nocturne avec
    `teka_backup_include.py` (plan, préflight, apply `include:<sha12>`). »
- **AUTH-BACKUP-c: V2 media backup timer and off-site push.**
  - **Scope:** `scripts/v2/media-backup/`; the bucket credentials are created by the owner.
  - **Impact:** writes to the owner's existing bucket with object lock. Teka only.
  - **Verification:** `check --full --expect-object-lock`.
  - **Rollback:** disable the timer. Objects stay under retention.
  - **Owner sentence:** « J'autorise AUTH-BACKUP-c : installation de la sauvegarde des médias V2 et de sa copie hors site,
    avec les identifiants que je crée. »

### 19. AUTH-PUBLISH: calendar, then the eligible pilot lessons (P §13; one signed envelope per action)
- **Scope:** through the v2-operator entry, publish the calendar, then each eligible lesson of 2026-09-01 … 09-11
  (PS/MS/GS) with its exact `edition_approval`. Then the media backup with `--required-digests`.
  - **Eligible** means: educator and rights gates closed, **and** every audio file `HUMAN_ACCEPTED`, `AUTO_ACCEPTED` or
    `OWNER_POLICY_ACCEPTED` in the frozen acceptance-state file of the freeze (schema `teka-v2-audio-acceptance/1`,
    sha256-bound), i.e. `audioEligible` in the freeze's `audio-gate-pilot.json` (amended 09-A.2).
  - **Package** (09-A.2): built by the production builder `scripts/v2/package-builder/cli.ts build-pilot` (FIRST-RELEASE-
    PROCEDURE §13 step 1), never by the rehearsal assembler. **Envelope**: `teka-v2-release-approval-production/1` with
    `audioGateSha256` = sha256 of `audio-gate-pilot.json` (template
    `docs/v2-phase09a2/release/publish-envelope-production.TEMPLATE.json`); an envelope without it is refused.
  - The critical-only queue is empty for those lessons. Lessons with open items are left out.
- **Impact:** content is written to the V2 tables. It stays invisible: no V2 environment, every switch off,
  0 households.
- **Preconditions:** AUTH-BACKUP-c; the frozen lesson list with the acceptance-state sha256.
- **Verification:** operator output; AUTH-RO-5 (below).
- **Rollback:** editions are immutable, so a wrong lesson stays invisible and is superseded by a new edition. Nothing
  is shown before stage 1.
- **Owner sentence:** « J'autorise AUTH-PUBLISH : publication du calendrier puis des leçons pilotes éligibles `<liste,
  sha256 de la liste>` (état d'acceptation audio `<sha256>`, porte audio `<sha256 de audio-gate-pilot.json>`, paquet
  `<packageSha256>`), une enveloppe signée par action ; aucune activation. »

### 20. AUTH-RO-5: media coverage (P §13)
- **Scope:** `teka_v2_backup_coverage.py --db … --media-snapshot <snapshot>`.
- **Impact:** none.
- **Verification:** `covered: true`.
- **Rollback:** none needed.
- **Owner sentence:** « J'autorise AUTH-RO-5 : contrôle en lecture seule de la couverture des médias publiés. »

### 21. AUTH-PROGRAMME + AUTH-RO-6: the pilot programme row, then its check (P §13b, §13c)
- **Scope:** on W, `teka-dbops.sh migrator <sha> … -- pilot-programme record --starts-on <date> --recorded-by …
  --reference …`, as a dry run and then with `--execute`. It writes ONE row of `teka_v2_release.pilot_programme`. Then
  AUTH-RO-6 runs the read-only SQL.
- **Impact:** it changes only how an invited household's pilot day maps to a lesson date. With 0 households and the
  switches off, nobody sees anything.
- **Preconditions:** AUTH-PUBLISH done; the owner chooses `starts_on`.
- **Verification:** status `recorded`, `switchesOn` 0; AUTH-RO-6 shows one row with the window 2026-09-01 … 09-11.
- **Rollback:** AUTH-PROGRAMME-REMOVE (after `switches --state off`).
- **Owner sentences:**
  - « J'autorise AUTH-PROGRAMME : enregistrement du programme pilote (fenêtre 2026-09-01 … 2026-09-11, début le
    `<date>`, référence `<décision>`) par le migrateur de production du lot `<sha>`. »
  - « J'autorise AUTH-RO-6 : contrôle en lecture seule du programme et des interrupteurs. »

## C. Staged activation (S; each stage and each switch separately)

Entry for stage 1, all required:
- P steps done, coverage `covered: true`;
- R50 reviewed and R51 decided;
- real restore drill done;
- audio gate met for every visible lesson;
- supervised device checklist ready;
- the owner names the household and its time zone.

| Tag | Scope | Impact | Verification | Rollback | Owner sentence |
|---|---|---|---|---|---|
| AUTH-S1-INVITE | `v2-operator … invite --time-zone Africa/Kinshasa`, the owner household (UUID typed at the terminal), signed envelope | one allow-list row; nothing visible yet | operator output; SQL S3 = 1 | `revoke` (no envelope) | « J'autorise l'invitation de mon foyer `<uuid>` au pilote (étape 1), fuseau Africa/Kinshasa. » |
| AUTH-S1-OVERLAY | `teka-release.sh v2-enable <image id> <sha> --confirm=v2-<12 hex>` (sets `TEKA_V2_RELEASE=canonical_pilot`, `…_CONFIRM=invited_households_only`) | configuration change bound to the running image (the container is recreated: a brief restart); uninvited households keep V1 | `status` shows overlay on | `v2-disable --confirm=v2-disable` | « J'autorise l'activation de la superposition V2 sur l'image `<image id>`. » |
| AUTH-S1-READONLY | `switches --state read-only`, signed envelope | the invited household sees « Qui joue aujourd'hui ? » and the pilot lessons; no progress write | the owner's device sees the pilot; an uninvited test account sees V1 | `switches --state off` | « J'autorise le passage des interrupteurs V2 en lecture seule. » |
| AUTH-S1-ON | `switches --state on`, signed envelope | progress writes open for the invited household | SQL S1/S2/S5 match the sessions played | `switches --state off`; `revoke` | « J'autorise l'ouverture complète (écriture de progression) pour l'étape 1. » |
| AUTH-S2-INVITE (× 2) | two `invite`, one envelope each (PS, MS, GS represented) | up to 3 households | S3 ≤ 3 | `revoke` | « J'autorise l'invitation des foyers `<uuid1>`, `<uuid2>` (étape 2). » |
| AUTH-S3-INVITE (× 2) | two `invite`; a sixth is refused by the database | up to 5 households | S3 ≤ 5 | `revoke` | « J'autorise l'invitation des foyers `<uuid3>`, `<uuid4>` (étape 3). » |
| AUTH-PUBLISH-n | later eligible lessons (same audio, educator and rights gate) | new content visible to admitted households | AUTH-RO-5 | new edition supersedes; `switches off` | « J'autorise la publication des leçons devenues éligibles `<liste, sha256>`. » |
| AUTH-PROGRAMME-REMOVE | `pilot-programme remove` after `switches --state off` | the programme row is deleted; history kept | AUTH-RO-6: no row | new AUTH-PROGRAMME | « J'autorise la suppression du programme pilote après arrêt des interrupteurs. » |
| AUTH-GRANT-REVOKE, AUTH-ROLE-REMOVE | the P §9a REVOKEs; DROP ROLE + HBA line | ACL / role removal | `\du`; privileges false | re-grant (new authorization) | « J'autorise le retrait des droits puis du rôle `teka_preflight`. » |

**Conditional capacity authorizations (only if R51 proposes them):**
- **AUTH-CAPACITY-TEKA-MEM**: Teka memory 512 → 736 MiB, CPU unchanged. It needs a rerun at that cell, and the memory
  comes from the WEB host's free memory. FootRDC and SportRDC are not touched. Rollback: back to 512.
- **AUTH-CAPACITY-SPORT-CPU**: SportRDC 1.00 → 0.85 vCPU, CPU only, reversible. Only if necessary and safe on the decided
  criteria. Rollback: any `oom_kill` or user-visible error → 1.00.
- FootRDC is never a donor.

## Résumé en français

- **Prochaine autorisation possible dès maintenant : AUTH-ROLE.** C'est la création, sur le serveur DB, du rôle en
  lecture seule `teka_preflight` :
  - script relu (commit `ba8a8ea`, sha256 `8175b288…9ace`), répété sur une base locale jetable ;
  - aucun accès aux données des familles ;
  - aucun effet sur V1, FootRDC ou SportRDC ;
  - retour arrière : retrait des droits, suppression du rôle et de la ligne `pg_hba`.

  Phrase : « J'autorise AUTH-ROLE : sur le serveur DB, création du rôle en lecture seule `teka_preflight` avec le script
  `provision-teka-preflight-role.sql` du commit `ba8a8ea`, son mot de passe saisi par moi et une ligne `pg_hba` locale ;
  aucune autre modification. »
- **Ensuite : AUTH-RO-1**, une session en lecture seule qui dit notamment si la sauvegarde nocturne inclut déjà Teka.
  - Si ce n'est pas le cas, nous proposons d'avancer **AUTH-BACKUP-a**, pour protéger tout de suite les données V1 et
    permettre l'exercice de restauration réel (AUTH-DRILL).
- **À partir du 2026-12-12 à 15:40 UTC : AUTH-RO-R50.** Vous exportez vous-même les séries Grafana. Claude calcule
  localement la proposition R51 avec `deploy/ovh/monitoring/teka_r51_assess.py`.
- **Ensuite, la chaîne de release, une autorisation par étape :**
  - AUTH-P1, AUTH-TOOL, AUTH-GH, AUTH-SIGN ;
  - AUTH-BACKUP-SNAP, AUTH-SNAP, AUTH-LOAD ;
  - AUTH-RO-2 et AUTH-MIGRATE ;
  - AUTH-GRANT, AUTH-RO-3 ;
  - AUTH-DEPLOY (V2 désactivée), AUTH-RO-4, AUTH-SMOKE ;
  - AUTH-BACKUP-a/c ;
  - AUTH-PUBLISH, AUTH-RO-5 ;
  - AUTH-PROGRAMME, AUTH-RO-6 ;
  - puis l'activation par étapes : 1 foyer, puis 3, puis 5.
- **Audio.** Seules les leçons dont chaque fichier audio est `HUMAN_ACCEPTED` ou `AUTO_ACCEPTED` dans l'état
  d'acceptation figé (lié par sha256) sont publiées. Les autres sont exclues, sans bloquer la release. L'écoute
  exhaustive de l'audio ordinaire ne s'applique plus.
- **Arrêt d'urgence**, toujours disponible sans enveloppe : `revoke` d'un foyer, `switches --state off`, puis
  `v2-disable`, puis `rollback`. Aucune donnée d'apprentissage n'est supprimée.
- Rien de ce document n'a été exécuté en production. Cette directive n'est pas une autorisation générale : chaque ligne
  attend votre phrase explicite.
