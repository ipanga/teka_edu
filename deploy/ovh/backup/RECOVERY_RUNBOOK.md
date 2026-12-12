# Teka Edu — cross-cluster PostgreSQL recovery runbook (FENCED lane, LOST-SOURCE lane, HOLD)

**Status: PREPARED AND LAB-TESTED ON DISPOSABLE CLUSTERS ONLY.** Nothing here has been run against production. Every
real use needs the owner's separate authorisation for that incident, naming the source, the target and the steps.
Tool: `deploy/ovh/backup/teka_db_recovery.py` (Python stdlib, `python3 -I`). Tests: §10.

## 1. What this does and does not claim

| Situation | Verdict | What happens |
|---|---|---|
| **FENCED**: the source is write-excluded (§3) and machine-attested at `T_dump` and `T_final` with **equal** catalog, globals, journal and content digests, and a custom-format dump was taken between them | **ADOPTABLE** | A new, empty `teka_production` on another PostgreSQL 17 cluster receives the exact content, a fresh seal derived by the unchanged 0023 guard, and every bearer credential invalidated (§7), in ONE transaction |
| Fence evidence missing, unfenced, unequal, owner-attested only, or the source changed after the dump | **HOLD** | No adoption. The backup is used only in the existing closed quarantine rehearsal (`teka_restore_rehearsal.py`, class `closed`, container removed) |
| **Complete loss of the source DB host** (owner decision 2026-11-20, DR option B) | **ADOPTABLE in the LOST-SOURCE lane (§12)**, with data loss | The newest complete **snapshot-bound** set under the Teka prefix of the backup bucket (digests + `pg_dump` in ONE exported snapshot, custodian-signed by the 15-minute job) is adopted with an owner-signed **loss declaration** and the fixed fail-safe reset `teka-recovery-lost-reset/2` (= `teka-recovery-reconcile/3` + the unchanged reset fragment of `/1`) (every password cleared, every staff grant revoked, every caregiver membership ended; factors kept). **Every write after the snapshot is lost (RPO > 0, never zero).** Opening waits 24 h after the committed adoption. The zero-loss standby design of §9.2 was not chosen and stays lab-only |
| Adopted, but the source can no longer produce a signed `T_open` (lost after `T_final`) | **HOLD (open refused)** | **Live use is prohibited.** `open-check` cannot prove the fence held after the adoption, so it never answers `OPEN_READY`. The tool offers no override. Any decision to open anyway is outside this tool and outside this runbook |
| Any existing nightly backup on its own | **Never eligible** | The archive must be the one whose SHA-256 the source custodian attested, in the signed `T_final` (§3) or in the signed snapshot-identity record of the same object set (§12) |

An owner signature is **never** interval evidence: the S1 record's `interval_evidence` is derived by the tool from two
**source-custodian-signed** fence records and refused unless it is `fenced_equal` (test: owner-signed
`owner_attested` → HOLD; fence record signed by the owner key → refused; edited fence record → refused).
Timestamps and transaction counters are recorded only as supplementary facts; the decision rests on digest equality,
the fence state and the signatures.

**Exact limit (owner-held prerequisite).** Fence evidence is only as good as the source custodian key. That key must
be generated on the source DB VPS, held root-only (0600) there, and its public key pinned on the owner Mac and the
target (`SOURCE_SIGNERS` + SHA-256) **before** any incident. It does not exist yet. Until it does, every live use of
this tool answers HOLD (`conf_incomplete` / `signers_missing`), which is the intended fail-closed behaviour. The key
proves which host produced a record; it cannot exclude a root compromise of that host (§11).

## 2. Roles, keys and files (operator-held prerequisites for a real incident)

| Item | Where | Notes |
|---|---|---|
| Owner recovery key `teka_db_recovery_ed25519` (passphrase) | Owner Mac only | Separate from the P3 release key. Principal `teka-db-recovery-owner`, namespaces `teka-db-recovery-point@v1` (S1) and `teka-db-recovery-target@v1` (S2). The P3 key / namespace is refused, and vice versa |
| Source custodian key `teka_db_source_fence_ed25519` (no passphrase: machine key) | **Source DB VPS** only, root 0600, path in the source's `recovery.conf` as `SOURCE_FENCE_KEY` | Principal `teka-db-source-custodian`, namespace `teka-db-source-fence@v1` only. Signs fence records, nothing else. Generated and pinned **before** an incident |
| `source_signers` (one line, the custodian public key) | Owner Mac and target host `/etc/teka-db-recovery/`, root, not group/world-writable | Pinned by `SOURCE_SIGNERS_SHA256`. The owner key is refused here and the custodian key is refused for S1 / S2 |
| `allowed_signers` (one line, both namespaces) | Owner Mac and target host `/etc/teka-db-recovery/`, root, not group/world-writable | Pinned by `ALLOWED_SIGNERS_SHA256` in `recovery.conf` |
| `recovery.conf` (`ALLOWED_SIGNERS`, `ALLOWED_SIGNERS_SHA256`, `SOURCE_SIGNERS`, `SOURCE_SIGNERS_SHA256`, `MIGRATOR_PASSFILE`, `TARGET_SOCKET_DIR`, `WORK_PARENT`) | Target host and owner Mac `/etc/teka-db-recovery/recovery.conf`, root 0600; on the source only `SOURCE_FENCE_KEY` | Every path component root-owned and not group/world-writable (checked; symlinks only if root-owned). `WORK_PARENT` (required on the target) = a root 0700 tmpfs (private bundle copy) |
| `MIGRATOR_PASSFILE` (pgpass for the NEW target's `teka_migrator`) | Target host, root 0600 | New passwords at target provisioning; the old cluster's credentials are never reused |
| age identity of the backups | Owner Mac (`~/.config/ovh-db-backup/identity.txt`) | Read in place by `age -d -i`; never copied |
| Docker + `postgres:17.11-bookworm` (image id pinned in the tool) | Owner Mac | Offline (`--network none`), tmpfs-only reference and quarantine containers |
| Release checkout at the exact release SHA | Owner Mac | Its `src/server/db/migrations` is the trusted schema source |
| State dir `/var/lib/teka-db-recovery` | Target host, root 0700 | `prepared.json`, `consumed/<S2 sha>/` (never removed), `receipts.jsonl` |

No source or personal key, password or plaintext is ever stored in the repository or in CI artifacts.

## 3. The source fence (separately authorised, on the SOURCE DB VPS, as the PostgreSQL superuser by peer)

```sql
-- Owner, after stopping the web (no teka_app writer remains):
ALTER DATABASE teka_production CONNECTION LIMIT 0;   -- no non-superuser can connect
ALTER ROLE teka_app NOLOGIN;
ALTER ROLE teka_migrator NOLOGIN;
-- terminate any remaining teka_app / teka_migrator backend; no prepared transaction may remain
```

`fence-identity` reports `fenced: true` only when, in its own read-only snapshot: `datconnlimit = 0`, both login roles
are `NOLOGIN`, no other client backend is connected to `teka_production`, no `teka_app` / `teka_migrator` backend
exists anywhere in the cluster, there is no prepared transaction and no logical slot on the database. **The fence is
kept until the source is permanently excluded from service** (powered off, or its database dropped after the owner's
separate decision). Residual: a superuser can still write; the superuser is the owner, who must not.

## 4. Procedure

```sh
# SOURCE (root): T_dump, then a custom-format dump (pg_dump -Fc) of the FENCED database, then T_final, which hashes
# that dump AT SOURCE. Each record is signed at once by the source custodian key (<out>.sig).
python3 -I teka_db_recovery.py fence-identity --phase=t_dump  --out=t_dump.json
#   ... pg_dump -Fc of the fenced teka_production -> teka_production.dump (then zstd + age as the backup system does) ...
python3 -I teka_db_recovery.py fence-identity --phase=t_final --archive=teka_production.dump --out=t_final.json
# Copy the JSON files and their .sig off the source (digests, counts and settings only), with the ciphertext.

# OWNER MAC: plaintext archive (age -d | zstd -d), then the unsigned S1, then sign it.
python3 -I teka_db_recovery.py assess --t-dump=t_dump.json --t-dump-sig=t_dump.json.sig \
    --t-final=t_final.json --t-final-sig=t_final.json.sig                                  # ADOPTABLE or HOLD (+ reasons)
python3 -I teka_db_recovery.py write-recovery-point --t-dump=t_dump.json --t-dump-sig=t_dump.json.sig \
    --t-final=t_final.json --t-final-sig=t_final.json.sig \
    --archive=teka_production.dump --ciphertext=<object>.dump.zst.age --release-sha=<40 hex> --out=point.json
ssh-keygen -Y sign -f ~/.ssh/teka_db_recovery_ed25519 -n teka-db-recovery-point@v1 point.json
python3 -I teka_db_recovery.py decrypt --point=point.json --point-sig=point.json.sig \
    --encrypted=<object>.dump.zst.age --identity=<age identity> --out=verified.dump        # SHA-bound re-decryption
python3 -I teka_db_recovery.py build-bundle --point=point.json --point-sig=point.json.sig --archive=verified.dump \
    --t-dump=t_dump.json --t-dump-sig=t_dump.json.sig --t-final=t_final.json --t-final-sig=t_final.json.sig \
    --migrations=<release checkout>/src/server/db/migrations --out=bundle/

# TARGET (root): new cluster provisioned with deploy/ovh/db/provision-teka-production.sql (NEW passwords), HBA with
# NO teka_app line, only `local teka_production teka_migrator scram-sha-256` (+ postgres peer); psql >= 17.6.
# TD-85 (§7b): ONLY if build-bundle printed "preflight_role": "present" (every archive since 2026-12-11 16:40Z), also:
#   sudo -u postgres psql -X -v ON_ERROR_STOP=1 -d teka_production -f deploy/ovh/db/provision-teka-recovery-preflight-role.sql
python3 -I teka_db_recovery.py prepare-target          # prints hostname, system_identifier, nonce, preflight_role

# OWNER MAC: S2 bound to S1, the bundle, this broker file, the reconciliation plan, the target host, its system
# identifier and the nonce; valid <= 6 h; the statement is typed exactly.
python3 -I teka_db_recovery.py write-target-authorization --point=point.json --bundle=bundle/ \
    --target-hostname=<h> --target-system-identifier=<sysid> --nonce=<nonce> \
    --statement="I authorise one adoption of this fenced recovery point into this empty target." --out=auth.json
ssh-keygen -Y sign -f ~/.ssh/teka_db_recovery_ed25519 -n teka-db-recovery-target@v1 auth.json

# Transfer point.json(.sig), auth.json(.sig) and bundle/ to the target over the pinned SSH path (root 0700 tmpfs).
# TARGET (root):
python3 -I teka_db_recovery.py adopt --point=point.json --point-sig=point.json.sig \
    --authorization=auth.json --authorization-sig=auth.json.sig --bundle=bundle/ [--max-seconds=3600]
#   -> COMMITTED + "open_binding" + RECOVERY_VERIFY=PASS, or ROLLED_BACK / AMBIGUOUS / REFUSED (§6)
SIGNED="--point=point.json --point-sig=point.json.sig --authorization=auth.json --authorization-sig=auth.json.sig --bundle=bundle/"
python3 -I teka_db_recovery.py verify $SIGNED                                                # re-verifiable at any time

# SOURCE (root), still fenced, after the adoption: T_open, bound to the committed outcome (open_binding).
python3 -I teka_db_recovery.py fence-identity --phase=t_open --binding=<open_binding> --out=t_open.json
# TARGET (root), within 1 h of T_open:
python3 -I teka_db_recovery.py open-check $SIGNED --t-final=t_final.json --t-final-sig=t_final.json.sig \
    --t-open=t_open.json --t-open-sig=t_open.json.sig
```

`open-check` prints `OPEN_READY` only when, under the state lock and recomputed **live** (no earlier receipt or PASS
counts): S1 and S2 verify in their own namespaces; S2 is the consumed generation and its outcome is committed; no
other generation is committed, ambiguous or unresolved; `T_final` is the one S1 binds; `T_open` is signed by the
source custodian, fenced, equal to `T_final`, carries this outcome's `open_binding` (so it postdates the adoption),
is at most 1 h old and not in the future (5 min skew); the live verification passes (catalog, globals, journal,
content, reconciled invariants, seal bound to this cluster after S2 was issued, RLS probe); 24 h (the e-mail
verification token TTL, `auth.ts`) have elapsed since `T_dump`; and the HBA is still closed with no non-admin
client connected. It prints the binding: `authorization_sha256`, `recovery_point_sha256`, `bundle_sha256`,
`target_system_identifier`, `open_binding`.

**Opening is the owner's separate act** (not automated), and only directly after a live `OPEN_READY`: the owner
compares the printed binding with the S2 they signed (`sha256sum auth.json`, the bundle SHA they authorised, the
target system identifier) and refuses to open on any difference. Then: add the `teka_app` HBA line, put the new
database URL / passwords in the web's secrets through the separately authorised cutover, keep the web's
`teka_auth_secret` unchanged (TOTP ciphertext depends on it), switch the web, and power the source off (or remove
its `teka_app` HBA line). **Prerequisite as implemented: the source must still be reachable and fenced** after the
adoption so that it can sign the generation-bound `T_open`. If the source cannot produce `T_open` any more, the
answer stays HOLD (§1, §9); there is no permanent-loss rescue and no override.

## 5. What the adoption transaction does (one `psql` session as `teka_migrator`, explicit BEGIN … COMMIT)

1. Advisory lock; then, under it: session and current user `teka_migrator` (not superuser, not BYPASSRLS), database
   `teka_production`, the S2 system identifier, no user relation / function / extra schema, no other client backend.
2. Temporary `GRANT USAGE, CREATE ON SCHEMA public TO teka_authz, teka_editor` (0019–0023 precedent). For a V2
   database (§7a) the same two roles also get `USAGE, CREATE` on each existing V2 schema before every `SET ROLE` (0030
   precedent on `teka_superadmin`), revoked in step 8.
3. Trusted pre-data from the reference (built offline from the exact migrations; never from the archive), each TOC
   owner run replayed under `SET ROLE teka_authz` / `teka_editor` when that role owns it. FORCE RLS lands here; ENABLE
   RLS, policies, triggers and FKs do not exist yet (PostgreSQL 17.11 pg_dump ordering, verified).
4. Binary `\copy` of `curriculum_revision` and `staff_guard`; the three `database_purpose` triggers; then
   `INSERT (id, purpose) VALUES (1, 'canonical_production')`: the unchanged guard derives name, cluster, sealer and
   time on the still-fresh database. The source's seal row is never loaded. Checked: one row, bound here, class
   `canonical_production`.
5. Binary `\copy` of every other table (statements built from reference identifiers only), `setval` of sequences.
6. Content proof: per table `count` + SHA-256 over sorted row hashes (canonical settings) == the signed S1 manifest;
   sequences and the migration journal equal. Any difference raises `TR020/TR021/TR022` → ROLLBACK.
7. Reconciliation `teka-recovery-reconcile/3` (fixed, parameter-free, hash-bound in S2; §7 and §7a), then its
   invariants (no session / step-up / permit / challenge / pending factor / verification value, no pending invitation,
   no pending or claimed mail job; for V2: switch tables of the reviewed shape, `TR053`, and every V2 switch off, `TR052`) proven before ENABLE RLS exists.
8. Trusted post-data (constraints validated, indexes, triggers, ENABLE RLS, policies), then the trusted ACL entries
   (replayed last so the non-superuser owner can create triggers on definer-owned functions first), then
   `REVOKE CREATE` on `public` and `REVOKE USAGE, CREATE` on every V2 schema from the two definer owners.
9. Final proof: catalog digest (16 sections: schemas, relations incl. RLS flags and ACLs, columns, sequences,
   constraints, indexes, triggers incl. `tgenabled`, policies, functions incl. owner / ACL / `SECURITY DEFINER` /
   config / body hash, types, views, rules, other objects incl. extensions / event triggers / publications / large
   objects, default ACLs, comments, database ACL and per-role settings) and globals digest (Teka role attributes and
   memberships) == the reference; schema release; all triggers `O` (public, drizzle and the V2 schemas); no
   CREATE on `public`, `drizzle` or a V2 schema for `teka_authz`, `teka_editor`, `teka_app`; `teka_app` not superuser / BYPASSRLS / member of anything; post-reconcile invariants.
10. COMMIT. Then `verify` (read-only, separate session): the same digests, content except reconciled tables, seal
    binding, and the RLS probe as `teka_app` without context (0 rows).

No trigger is disabled, no RLS is toggled, no replication role, no superuser session, no new role or function, no
catalog edit, no migration, and nothing of the suspect archive's SQL runs against the target.

## 6. Failure, timeout, replay and discard

- Every failure before COMMIT leaves the target **empty** (tested at every phase). Receipts hold the SQLSTATE /
  `TRxxx` code and the last phase only; never stderr text, SQL or values. Receipt fields are allow-listed and every
  value is checked against a code / digest shape before it is written; refusal details that are not such tokens are
  replaced by `redacted`; any unexpected exception becomes `RECOVERY_REFUSED=internal_error_<class>` (no traceback).
- `adopt` holds the state lock for its **whole** run: every gate (consumption, preparation, target facts, HBA
  closure), the transaction, the outcome and the verification. A parallel broker is refused, never interleaved.
- HBA closure: before preparing and again before adopting, the HBA **file** must be closed (every non-`reject` rule
  is a `local` rule naming only `postgres` or `teka_migrator`; `all`, `+group`, `@file`, regex, `teka_app`, other
  roles and every `host*` path count as open) and error-free; the tool then reloads it and waits for a newer
  `pg_conf_load_time`, so the **loaded** rules are the closed ones; no non-admin client may remain connected.
- Wall deadline (`--max-seconds`, default 3600): psql reads the script from a private **file** (no pipe a writer
  could block on), runs in its own process group, and is killed (`SIGKILL` to the group) at the deadline. The
  recovery backend carrying this run's exact tag (`teka-db-recovery-<S2 sha prefix>-<random>`, in
  `teka_production`, as `teka_migrator`) is terminated; the state is then resolved read-only within a fixed 90 s
  budget: `ROLLED_BACK` (empty), `COMMITTED_AFTER_TIMEOUT` / `COMMITTED_AMBIGUOUS` (committed; run `verify`), or
  `AMBIGUOUS` (could not be resolved: the target stays closed, nothing else may be adopted or opened on this host
  until the owner investigates). The outcome is written once per generation; `status` reports it.
- S2 is consumed **before** any mutation (`consumed/<sha>/consumed.json`: the S1, S2, bundle, broker and plan
  digests, the target and the time; fsync; never removed) and the `prepared.json` nonce is retired at the same
  moment. A consumed or failed S2 is never retried: run `prepare-target` again (new nonce) and sign a new S2. Even
  with the marker deleted, a replay fails (nonce retired, target not empty).
- `verify`, `open-check` and `status` read only these generation records (strict shape, binding and time order),
  never the receipt log. A generation without an outcome (crash) blocks any further adoption on the host.
- The bundle is copied into a private 0700 work dir and every file is verified **on the copy**; later replacement
  of the source files has no effect (tested). The work dir is deleted at the end (best effort for plaintext).
- **Discard after a failed or doubtful adoption**: leave the target closed (HBA) and run `status`. A committed target
  that the owner decides not to use is dropped only by a separate, owner-authorised operation; the tool never drops.

## 7. Credential and bearer-token invalidation (forced re-authentication, enrolled factors kept)

| Kept verbatim (proven equal to the fenced source) | Invalidated by the fixed plan |
|---|---|
| accounts, password hashes, TOTP factors (`auth_two_factor`), A2 recovery-code bank and counters (`auth_mfa_state`), security epochs, e-mail verification replay ledger, rate limits, staff grants (incl. revocations), households, memberships, children, grants, enrolments, learning and observation history, all editorial history (packages, revisions, gates, decisions, attestations, publications), audit events, every mail row (finished jobs and ledger byte-equal), curriculum, migration journal | **deleted**: sessions, step-ups, session permits, MFA challenges (incl. A2 recovery challenges), pending factors, verification values (password reset); **expired** (native terminal state): pending household invitations; **finished, never sent** (native terminal state): outbox jobs active at the fence (below). Must already be empty or the transaction refuses: operator factor-replacement authorisations, the learning test clock |

Mail (`teka-recovery-reconcile/2` part of `/3`, `src/server/mail/outbox.ts` semantics, nothing is enqueued or sent):

- a **claimed** job may already have been handed to the provider: it becomes `abandoned_unknown`, `uncertain = true`,
  lease and claim cleared, `last_outcome = lease_expired` — the reaper's never-resend rule;
- a **pending** job becomes `abandoned_unknown` if already uncertain, else `abandoned_not_accepted`, with
  `last_outcome = window_expired` — the sweep's expiry rule. Its notice (token-free) is not delivered; the user
  re-authenticates anyway and later security notices are new jobs;
- the table's CHECK constraints (certainty, completion, lease pairing) are live during the step; the transaction
  proves that no job is left `pending` / `claimed`; `verify` checks the same and the row count;
- token-bearing mail never sits in the outbox (verification, reset and invitation are ledger-only, already final):
  reset values are deleted, pending invitations expired, and stateless e-mail verification links are covered by
  the 24 h TTL wait before opening (below).

- `cookieCache` is disabled, so an emptied `auth_session` signs every user out at the next request.
- Stateless e-mail verification JWTs are not stored: no secret is rotated (rotation could break TOTP decryption,
  G3). Instead `open-check` requires the 24 h token TTL to have elapsed since `T_dump`; none can be minted while the
  source is fenced (the web cannot read or write the database). This wait is **mandatory and not waivable**: an old
  verification bearer must never reach the adopted database, so no shorter window, owner decision or flag exists.
- The new cluster's role passwords are new; the old cluster's credentials only work against the old cluster, which
  stays fenced and is then retired.

## 7a. V2 databases (0024–0031; Phase 08.2, gate R61)

**Scope.** The data and content scope is `public`, `drizzle` and the reviewed V2 schemas `teka_v2`, `teka_v2_pilot`,
`teka_v2_release`, `teka_superadmin` (`DATA_SCHEMAS`). Only the reviewed V2 sets are accepted: none (a V1 database),
the three V2 schemas (0024–0029), or the three plus `teka_superadmin` (0030–0031), the same sets as
`scripts/db/production/production-db.ts`. Any other schema stays outside: its archive data entries are refused by the
native TOC filter (`archive_data_entry_refused`) and its objects make the source differ from the reference (HOLD).
V2 table data is part of the signed content manifest (fence records, S1 `manifest_digest`), restored by the same
binary `\copy` after the seal and proven equal before the plan, exactly like a V1 table.

**V1 archives are unchanged.** A V1 reference has no V2 table, so every V2 entry of an archive is refused
(`archive_table_data_not_in_reference`); the V2 plan part is a no-op without V2 schemas; the V1 part of the plan is
byte-identical to `teka-recovery-reconcile/2` (pinned by test).

**Classification (fail closed).** Every V2 table is listed in the broker: 30 kept, 3 switched off. `build-bundle`,
`adopt` and `verify` refuse a reference holding a V2 table outside the list (`v2_table_unclassified`) or another V2
schema set (`v2_schema_set_unreviewed`); the unit tests prove the list equals the `CREATE TABLE`s of 0024–0031.

| Kept verbatim (proven equal to the signed point) | Changed by the fixed plan |
|---|---|
| curriculum releases, sources, objectives, progression, calendar profiles and versions, media assets / versions / reviews, lessons and versions, daily assignments, enrolments, pilot editions, edition events, visible pointers, lesson attempts, attempt events, not-assessed records, edition approvals, the pilot household allow-list, the Superadmin media-review record | **every V2 switch off**: `teka_v2.runtime_toggle`, `teka_v2_pilot.runtime_toggle`, `teka_v2_release.runtime_toggle` (row kept, every boolean false). The owner re-enables V2 through the signed operator path (`off` needs no envelope, `on` does) |

Invariant `TR053` first proves that each switch table has exactly the reviewed columns (name and type,
`V2_TOGGLE_COLUMNS`), so a renamed, retyped, added or non-boolean switch is refused rather than guessed at; `TR052`
then proves that every boolean column is false after the plan. `verify` re-runs both live (`v2_switches_not_off`). An
unreviewed V2 schema set inside the transaction raises `TR031`.

**Plan ids, /2 → /3 transition.** Phase 08.2 retired `teka-recovery-reconcile/2` and `teka-recovery-lost-reset/1`
(`RETIRED_PLAN_IDS`); the current plans are `teka-recovery-reconcile/3` and `teka-recovery-lost-reset/2`, both pinned by
sha256 in the unit tests (the `/2` V1 part and the `/1` reset fragment are byte-identical inside them). No real
generation of a retired plan exists: the broker was never used on a real host (lab runs only, their state directories
are disposable); the evidence trees hold no `consumed.json`. Should one ever be found in a state directory, it is
refused as `generation_of_retired_plan` and, like any unreadable generation, blocks a new adoption on that host until
the owner reviews it; an S2 naming a retired plan is refused as `authorization_of_retired_plan` (it would also fail
`authorization_binds_other_broker`, because S2 binds the broker file's sha256).

**After `rollback-0031.sql`** (it drops the 0031 objects and deletes the 0031 journal row): the source journal ends at
0030, so the bundle must be built with the reviewed 0030 migration tree (`--migrations`); the current tree is refused
with `hold_release_journal_differs`. The lab rehearses both (`integration_recovery_docker.py --rollback-0031`).

## 7b. The `teka_preflight` role (TD-85, Phase 10-A)

**Why.** `teka_preflight` (AUTH-ROLE 2026-12-11 16:40Z, `deploy/ovh/db/provision-teka-preflight-role.sql`; widened by
AUTH-GRANT 2026-12-12 07:38Z, FIRST-RELEASE-PROCEDURE §9a) holds ACL entries on `drizzle`, `public` reference tables,
two purpose helpers and four V2 tables plus one column, the database `CONNECT` privilege and three per-database
settings. All of these are part of the source **catalog digest**, so every archive taken since AUTH-ROLE differed from a
reference built from the migrations alone and `build-bundle` / `build-lost-bundle` stopped with
`hold_catalog_differs_from_reference` (lab reproduction with the unchanged broker: `docs/v2-phase10a/TD-85.md`).

**What the broker does now.** After migrating its disposable reference, it tries three fixed overlays in order and keeps
the first whose catalog equals the signed point **exactly** (the gate itself is unchanged; no overlay matching = HOLD
as before): `absent` (archives before AUTH-ROLE), `base` (`PREFLIGHT_ROLE_SQL` + `PREFLIGHT_BASE_GRANT_SQL`, the
production file's statements), `base_v2` (+ `PREFLIGHT_V2_GRANT_SQL`, §9a verbatim). Unit tests pin each overlay to its
production source text. The overlay is recorded in `bundle.json` (`reference.preflight_overlay`, bound by the bundle
SHA-256 in S2) and printed with `"preflight_role": "absent" | "present"`. The object grants reach the target through the
reference's own ACL segment inside the adoption transaction (never from the archive). The fence and snapshot records
are unchanged (`GLOBALS_SECTIONS`, `FENCE_SQL`): the installed source-side broker and every signed record stay valid.

**Target.** The role, its `CONNECT` and its settings need a superuser, and the adoption runs as `teka_migrator`. For a
`present` bundle the owner runs `deploy/ovh/db/provision-teka-recovery-preflight-role.sql` on the target, after
`provision-teka-production.sql` and before `prepare-target` (§4, §12.3). It creates the role **NOLOGIN**, with **no
password** (role passwords are never in a `pg_dump` archive and the file sets none), NOSUPERUSER, NOBYPASSRLS,
NOCREATEDB, NOCREATEROLE, NOREPLICATION, CONNECTION LIMIT 2, member of `pg_read_all_stats` only, and the production
settings (`default_transaction_read_only = on`, `statement_timeout = 60s`, `idle_in_transaction_session_timeout = 30s`).
For an `absent` bundle the role must not exist on the target.

**Checks.** `prepare-target` reports `preflight_role` = `absent` | `reviewed` and refuses `unexpected` (any other
attribute, a password verifier, a validity date, another membership or member, other settings, another database
privilege, CREATE on any schema, any ownership). `adopt` refuses, **before consuming S2**, a target whose state is not
the one the bundle requires (`target_preflight_role_differs_from_bundle`); a refused adoption consumes nothing, so the
owner can run (or undo) the target file and retry with the same S2. Inside the transaction `TR040` proves the whole
catalog, these ACLs and settings included. `verify`, `open-check` and `open-check-lost` re-check live: the role state
(`preflight_role_differs`) and the role's live reach — the relations it can read must be exactly the reviewed set
(`PREFLIGHT_READABLE`: the reference tables, the drizzle journal and, for `base_v2`, the three switch tables, the
programme and the approval digest column) and no ACL may grant it (or PUBLIC) anything but SELECT on any relation
(`preflight_reach_differs`). No family, child, learning or auth table is in the set (unit test). A `bundle.json` built by an earlier broker has no
`preflight_overlay` and is refused (`bundle_shape`): rebuild the bundle with this broker (S2 binds the broker file
anyway, so an older S2 is refused as `authorization_binds_other_broker`).

**V2 stays disabled.** Production runs with V2 switches ON, so a restored archive carries ON switches; the fixed plan
turns every one off inside the transaction (§7a, `TR052`), `verify` / the open checks re-prove it live
(`v2_switches_not_off`), and the lab proves it with ON switches at the source. `teka_preflight` can read the switch
tables but cannot write them.

**After opening (owner, separate act).** Re-enabling the role for a new preflight session: `ALTER ROLE teka_preflight
LOGIN;`, `\password teka_preflight`, its `pg_hba` line (`local teka_production teka_preflight scram-sha-256`) and a new
`.pgpass`. Not part of the recovery; `verify` would then report `preflight_role_differs` (expected after opening).

## 8. Measured RPO / RTO (lab only, conditional)

- **RPO (FENCED lane) = 0 committed writes lost**, proven by digest equality `T_dump == archive == T_final == T_open`;
  the cost is the write outage from fence to open. **Unplanned loss: not adoptable** (HOLD); the only usable copy is the
  last nightly backup in quarantine, with an unknown loss window.
- Lab timings (synthetic dataset: 5 adults, 2 households, 3 children, 1 month of 44 accepted lessons, real curriculum;
  PostgreSQL 17.11 in Docker on the owner Mac; `TIMINGS` of the integration run): bundle (reference + quarantine +
  extraction) 11–17 s; adoption transaction 7–18 s and verify about 1–20 s, depending on host load. RTO in production additionally includes:
  fence, dump, transfer, the owner's two signatures, the **mandatory** 24 h token-TTL wait before opening (§7; it is
  a gate of `open-check`, not a default: there is no waiver, flag or owner override, and opening earlier is
  prohibited), and the web cutover. No production extrapolation is claimed.
- **Skip path for an unknown safety window**: if any fence record is missing or unequal, `assess` / `write-recovery-point`
  / `adopt` answer HOLD. The owner's options are then outside this tool: keep the service suspended, or take a
  separate, explicit decision about a quarantine-reviewed snapshot with a declared data-loss window.

## 9. Unplanned loss: HOLD in production; lab-proven target design (§9.2)

### 9.1 What exists today

**Superseded for a complete source loss by the LOST-SOURCE lane (§12, owner decision 2026-11-20).** The text below
stays true of the FENCED lane: there, every path to `OPEN_READY` needs a **reachable, still-fenced source** that signs the
generation-bound `T_open` after the adoption (§4). The tool does **not** rescue a permanently lost source: an
unplanned total loss, or a loss after `T_final` but before a valid `T_open`, stays HOLD with no override, and no
statement here claims a recovery point, data-loss bound or ready procedure for that case. There is likewise no
implemented alternative for a legitimate source decommission (e.g. a signed independent seal witness plus proven
permanent exclusion of the old source); any such path would itself be future design and stays HOLD while absent.

Explicitly **not** recommended, and not a default:

- **Cluster-level WAL archiving / PITR of the shared DB cluster.** The DB VPS cluster also hosts sister databases: its
  WAL and base backups would carry their data too, so it does not isolate Teka. It also does not close the unknown
  tail: segments not yet archived at the loss are gone, and `archive_timeout` is a switch interval, **not** a
  guarantee of what was durably archived. A replay up to an unverified tail cannot prove that nothing (including
  deletions or revocations) happened after it, so it would not satisfy the fenced-equal evidence this tool requires.

- **An S3 / object-store or outbox journal.** A PostgreSQL commit and an object PUT are two independent commits with
  no shared prepare/commit, so a crash between them leaves one without the other in either order. Conditional
  writes (`If-None-Match`) give create-once per key, not a gap-free total order. An outbox inside the transaction
  dies with the source. A safe version would be a hand-built two-phase coordinator plus a parallel redo log covering
  every app, auth, role and admin write path and every trigger side effect. That is not a small, existing-systems
  solution. The bucket's capability, immutability and IAM are unverified, and none was used.

### 9.2 Target design: Teka-only off-host synchronous standby as the independent journal (LAB ONLY)

**Status: design proven on disposable Docker clusters with synthetic data**
(`tests/integration_total_loss_docker.py`, §10).

- Nothing here is deployable, and no production control or command exists for it.
- The production topology does not exist. Building it is a separate owner decision and authorisation.
- **No production RPO / RTO is claimed.**

**Topology.**
- P is a dedicated Teka-only PostgreSQL 17 primary: only `teka_production` and the maintenance DB, no sister database.
- R is a dedicated hot standby in a **separate failure domain**.
- R is booted from an **age-encrypted `pg_basebackup` of P**:
  - an owner-signed enrolment record binds the ciphertext, `base.tar` and `backup_manifest` SHA-256, P's system
    identifier, timeline and start LSN, and the replica custodian's public-key pin;
  - R checks the signature, then the ciphertext SHA **before** decryption, then the tar SHA, then
    `pg_verifybackup` against the bound manifest;
  - P's TLS key lives outside PGDATA, so it is never in the backup.
- Replication:
  - `hostssl replication` for a dedicated `REPLICATION` role, `cert` auth (client CN = role, private CA, TLS 1.3);
  - physical slot;
  - `synchronous_standby_names = 'FIRST 1 (dr_r1)'`, `synchronous_commit = remote_apply`.

**Why the static settings are not enough.** These were verified in the lab against stock PostgreSQL 17.11 and match
the PostgreSQL 17 documentation and `syncrep.c` `SyncRepWaitForLSN`:
- **Cancel during the wait.** A cancel (`pg_cancel_backend`) returns `COMMIT` with `WARNING: canceling wait for
  synchronous replication … The transaction has already committed locally, but might not have been replicated`. psql
  exits 0, and the row is visible on P.
- **Termination during the wait.** The connection is lost after the local commit.
- **`statement_timeout` does not end the wait.**
- **Any role can weaken durability.** `synchronous_commit` is USERSET, so any role can `SET LOCAL
  synchronous_commit = local|off`, and such a commit returns at once without the standby.
- **The standby name is self-declared.** `application_name` is chosen by the client. In the lab, a client claiming
  `dr_r1` without the replica certificate is refused by P's HBA.
- **No fallback.** With the standby lost, commits wait in `SyncRep` indefinitely. No fallback may be configured.

**Operating contract (the actual trust basis): an independent durable witness.** The witness runs off both DB hosts
(lab: the "web host") and keeps a **transactional journal** (lab: one SQLite file, rollback journal,
`synchronous=FULL`; each event and the head row change in ONE transaction; genesis = the enrolment SHA-256; every
event bound to the enrolled sysid and timeline, hash-chained). For every controlled write attempt:
  1. `intent` is journalled **before** the write is dispatched to P;
  2. inside the transaction, after its statements, the writer reads the top-level xid and hands it to the witness,
     which journals `bound` **before** the writer sends `COMMIT` (lab: stdin handshake, `GO` only after the commit);
  3. after a `COMMIT` **without any WARNING** the writer reports `L = pg_current_wal_insert_lsn()` (≥ the commit end);
  4. the **witness itself** asks **R** over TLS `verify-full` (pinned CA, probe-role client certificate, database
     `postgres` only: no privilege in `teka_production`, catalog digests unchanged) and requires: TLS, in recovery,
     enrolled sysid and timeline, `pg_last_wal_replay_lsn() >= L`, `pg_xact_status(xid) = 'committed'`;
  5. only then is the terminal `applied` (`ack`, with R's observed replay LSN) journalled and success allowed.
- Every WARNING, error, lost connection, timeout, unreachable standby or mismatch journals `uncertain`, which is
  **not terminal**: no success response, never "rolled back". This does not depend on `synchronous_commit`.
- An open attempt can only be closed by the same witness-side standby proof later (`applied`, reason `resolved`).
  There is **no rollback disposition**: a rollback is never inferred from a crash, timeout or refusal.
- After each journal commit the witness signs (own key, namespace `teka-dr-witness-tip@v1`, principal
  `teka-dr-witness`, owner-pinned) an **expected tip** — role, key epoch, enrolment, count, last seq / prev / h and
  the digest of every event line — and publishes it atomically (tmp + sig fsynced → rename → fsync directory) into a
  **separately protected tip store**. A crash between the two leaves journal ≠ tip, which is HOLD.

**Guarantee and its limits.**
- Every **acknowledged** write is applied on R.
- An **unresolved** attempt blocks promotion (HOLD), even when its WAL did reach R later; it must be resolved by
  witness-side proof first. The lab resolves all four of its UNCERTAIN attempts that way before the loss.
- Progress stops while R is unreachable. That is a bounded-progress, not a wall-clock, guarantee.
- No hard RPO in seconds is claimed.

**Recovery after total loss of P (lab sequence).**
1. P, its data and its host directory (including the source custodian key) are removed. Nothing contacts P again.
2. R is stopped and restarted from its own data volume with **no network** (`--network none`).
3. **Gate, production-mode decision FIRST (HOLD on any failure; the lab aborts on HOLD before any promotion,
   generation, adoption or opening).** Conditions:
   - the candidate is isolated; enrolled sysid and timeline, still in recovery; only `postgres` and `teka_production`;
     candidate facts strictly typed;
   - the journal reads cleanly (read-only; no hot `-journal` / `-wal`; integrity check; contiguous seq; canonical,
     strictly typed events; prev chain and recomputed h from the enrolment genesis; head row = last event);
   - the expected tip verifies (pinned witness key, namespace, principal), is canonical and strictly shaped, has a
     supported role and exactly the pinned epoch, and equals the journal (count, seq, prev, h, line digest);
   - per attempt: one intent first, at most one bound, terminal only after bound with the same xid, nothing after
     terminal; **no unresolved attempt**;
   - replay LSN ≥ the witness high-water; every applied xid is `committed` on R;
   - an owner-signed old-primary exclusion statement for this sysid and enrolment exists;
   - the externally persisted, write-once generation is unused.

   HOLD cases tested, each also proving the generation marker was NOT created: on the **same live candidate**, a
   pending-intent journal (whose xids ARE committed on R), an unbound intent, a removed complete tail line with a
   rewritten head, a crash before tip publication, a stale validly signed tip, a tip from a non-pinned key, an
   unsupported epoch or role, a missing tip or journal, a missing or foreign exclusion; plus a stale standby and
   another cluster; and a replayed generation after promotion.
4. The generation is consumed **before** `pg_promote`: exclusive lock in the generation directory → pre-state
   (absent) → the full decision re-run → `O_EXCL` create → fsync(file) → fsync(directory). Then R is promoted under
   isolation (timeline 2).
5. The **unchanged** FENCED lane (§3–§7) runs with the promoted R as the source:
   - the **pre-enrolled replica custodian key** (generated on R, pinned in `SOURCE_SIGNERS`, never P's key) signs
     `T_dump`, `T_final` and `T_open`;
   - the broker adopts into a **newly initialised target with a distinct system identifier**;
   - the mandatory 24 h token-TTL wait still applies: `T_dump` is taken after the loss, so every pre-loss e-mail
     verification JWT has expired by `OPEN_READY`.

   **Limitation:** the promoted R itself shares P's system identifier. Only the new target is opened.

**Not covered (open, owner decisions required).**
- **App integration is not done.** The proof covers controlled writers only.
  - No production route passes through the witness. The lab writer calls the real `removeMember` / `setArchived`
    services under `withRequestContext`, and one bounded lab-operator deletion of a fictional unreferenced adult
    (superuser session, every guard live; no new application deletion power).
  - Password changes store Better Auth's own `hashPassword` verifier via the app's SQL as `teka_app`; after recovery
    the library's `verifyPassword` is run directly against the recovered verifiers. The HTTP sign-in / change-password
    routes are **not** exercised; lab sessions on the target are created only after a successful verifier check.
  - MFA changes use the app's exact SQL statements as `teka_app` (real triggers).
  - Wrapping every write path (including Better Auth internals, the mail worker and editorial definers) is a
    separate, reviewed code change.
- **Owner prerequisites.** None of these exist:
  - the dedicated P and R in separate failure domains;
  - a private CA, server and client certificates and keys;
  - the replica custodian key on R, pinned in advance;
  - the owner-signed enrolment;
  - a durable witness location off both DB hosts, its signing key, and a separately protected tip store;
  - authoritative external fencing of the old primary with a scoped owner confirmation (the lab only proves its own
    disposable primary destroyed; that is not production evidence);
  - the topology change itself.
- **Residuals:**
  - root on R can forge;
  - an attacker able to roll back the journal **and** the separately protected tip together (to an older, mutually
    consistent pair) is outside the model; the tip store must be inaccessible to the journal's writers by design;
  - an attempt that crashed before any xid was bound can never be resolved and keeps the gate at HOLD (by design);
  - a superuser on P can still write outside the barrier;
  - clocks are compared with 5 min skew;
  - the plaintext dump exists transiently, as in §11.

**HOLD remains the only production answer until the above exists and is separately authorised.**

## 10. Tests and evidence

| Suite | Command | Result |
|---|---|---|
| Recovery unit (offline; real `ssh-keygen`) | `python3 -I -W error::ResourceWarning tests/test_db_recovery_unit.py` (also in `tests/run_all.py`) | 48/48 OK (all offline suites 85/85, 0 leftovers), 2026-11-19 |
| Two-cluster recovery lab (Docker, offline, REAL age / zstd / Ed25519 owner + source-custodian keys, REAL migrator / curriculum / productionSeal / editorial definers) | `python3 -I tests/integration_recovery_docker.py --work <scratch> --node-modules <repo node_modules>` | 131/131 checks PASS, 2026-11-19 (local only; not yet in CI; the unit suite runs in CI via `run_all.py`, job `release-ops-tests`) |
| Total-loss witness + gate unit (offline; real `ssh-keygen`, SQLite journal `tests/total_loss_witness.py`) | `python3 -I -W error::ResourceWarning tests/test_total_loss_gate.py` (also in `tests/run_all.py`) | 21/21 OK (all offline suites 106/106, 0 leftovers), 2026-11-20 |
| Total-loss lab (§9.2; Docker internal network, then `--network none`; REAL TLS 1.3 lab CA, age / zstd, Ed25519 lab keys, Better Auth `hashPassword` / `verifyPassword`; the unchanged broker; independent witness; controlled writer `tests/recovery/total_loss_writer.ts` with the real `removeMember` / `setArchived` services) | `python3 -I tests/integration_total_loss_docker.py --work <scratch> --node-modules <repo node_modules>` | 110/110 checks PASS, 2026-11-20, 300 s total (local only; not in CI) |

Added by the 2026-11-19 correction: test-mode runner boundary (non-disposable, absent container, no fallback);
source-signed fences, owner-signed or edited fence refused, nightly-like dump never eligible; HBA `+group` / `all` /
`host` rules refused and the loaded-open / file-closed case closed by the reload; wall deadline with process-group
kill, no tagged backend left, every generation resolved; mail pending → `abandoned_not_accepted`, claimed →
`abandoned_unknown` (uncertain), history byte-equal; standalone `verify` bound to the committed generation (rolled-back
generation, foreign signature, substituted bundle refused); `open-check` HOLD without `T_open`, with a `T_open` bound
to another outcome, edited, stale, before the TTL, after a source write, after the HBA was opened; `OPEN_READY` only
with all gates and the printed binding equal to the signed S2.

The lab seed `tests/recovery/recovery_source_seed.ts` is bundled with the repository's own esbuild and run with the
real `drizzle-orm` / `pg` packages; the `--node-modules` directory must match `package-lock.json`. Before any write,
in each mode and on the very connections that write, the seed re-reads a per-run lab identity given by the harness:
a unique `cluster_name` fixed at server start, a per-run 64-hex sentinel in `postgres.public.teka_dbrec_lab_sentinel`
and the cluster's `system_identifier`, plus the loopback server address and the expected `teka_production` state
(fresh for `base`; sealed here with the synthetic marker household for `editorial`). Any mismatch or absence refuses
(exit 3) with nothing written (lab: wrong sentinel, wrong cluster_name, wrong sysid, missing token). The env boolean
alone is never sufficient; no production command references the seed or its variables.

The lab covers: the fenced happy path; post-dump revocation / deletion / archive / ACL change → HOLD; owner-attested
evidence → HOLD; the HOLD lane through the existing closed quarantine; wrong key, P3 namespace, pin, bytes, expiry,
host, cluster, nonce, statement, tampered bundle; replay (marker and marker-deleted); injected failure at every phase;
timeout with backend termination; hostile archives (extra data category, divergent content); RLS positive (owner of
one household with a fresh session) and denials (no context, old session, other household); old staff session and
step-up refused by the editorial definers; preserved editorial hashes, attestation and learning progress; an unrelated
sister database unchanged; `teka_app` unable to log in until the owner opens; privacy canaries absent from all
outputs and receipts.

## 11. Residual risks

- Fence records are signed by the source custodian machine key (separately pinned) and S1 / S2 by the owner key:
  forging fence evidence needs root on the SOURCE host (custodian key) — the owner signature alone is never enough,
  and the owner key cannot sign fences. A root compromise of the source host can still produce false fence records;
  that is outside what any record signed on that host can exclude. Superuser writes are not excluded by the fence.
- Source and target clocks are compared with a 5 min skew allowance; `T_open` ordering after the adoption does not
  rely on clocks (it carries the outcome's binding), only its 1 h freshness does.
- Test mode exists only for disposable labs: never as root, only under a private marker root, only with runners that
  are `docker exec` into an inspected offline `teka-dbrec-*` container labelled `teka.disposable`, no remote Docker.
  `TEKA_DBREC_TEST_NOW` re-stamps `captured_at` of lab fence records (test key, test receipts) so the 24 h wait and
  the 1 h freshness can both be exercised; every `TEKA_DBREC_TEST_*` variable is refused outside test mode.
- Split-brain if the source were re-opened after adoption: the fence must hold until the source is retired.
- The plaintext archive and bundle exist on the owner Mac and in the target's tmpfs during the operation.
- The broker's reference build re-implements drizzle's migrate loop; its fidelity is not assumed but **proven per
  run** (reference catalog digest must equal the source's, built by the real migrator; tested equal).
- TOTP ciphertext needs the unchanged web `teka_auth_secret`; if it is lost too, staff MFA cannot be decrypted and the
  all-factor-loss policy (privileged recovery disabled) applies.

## 12. LOST-SOURCE lane (DR option B, owner decision 2026-11-20)

**Status: PREPARED AND LAB-TESTED ON DISPOSABLE CLUSTERS ONLY; NOT INSTALLED.** The owner chose this lane for the first
production launch (about 50 users) over the dedicated standby of §9.2: no additional VPS, Teka-only off-host storage.
Installing it (§12.2) and every real restore (§12.3) are production operations that need the owner's explicit
authorisation for that operation.

### 12.1 Claim and limits

- **For a complete loss of the source DB host only.** A reachable source still uses the FENCED lane (§4), which loses
  nothing.
- **Data loss is real and bounded only by the backup cadence.** Every write after the recovery point's `captured_at`
  is lost. With the 15-minute timer healthy, that is at most about 15 min + the job's own duration + up to 60 s timer
  jitter; if jobs failed, it is the time since the last good set (the §12.2 heartbeat makes that visible). **Never zero.**
- **What a restore cannot know, it resets for everyone** (`teka-recovery-lost-reset/2`: `reconcile/3` + the unchanged `/1` reset fragment, fixed SQL, inside the single
  adoption transaction, before triggers/policies exist; invariant `TR051` and `verify` prove it):

  | Possibly stale after a restore | Fail-safe effect on the new cluster | Way back |
  |---|---|---|
  | Password changed after the snapshot (an old or stolen password would be valid again) | **Every** credential verifier cleared; `credential_version` +1, `security_epoch` +1 (the live trigger's effect). Better Auth 1.7.13 refuses a sign-in on a null password with the same timing as a wrong one | « Mot de passe oublié »: a fresh single-use e-mail reset writes a new verifier |
  | Staff grant revoked after the snapshot | **Every** active staff grant revoked (`revoked_by_operator = teka-db-recovery:lost-source`); final under the 0001 guard | The owner re-provisions each confirmed grant as a NEW row (reviewed operator CLI) |
  | Caregiver removed after the snapshot | **Every** active caregiver membership ended (`removed`); RLS needs an active membership for any child read/record | Household owners re-invite |
  | TOTP replaced after the snapshot | Factors and A2 banks **kept** (all-factor-loss recovery is disabled, so removing them could lock staff out for good). Without a password and a grant, a resurrected factor opens nothing | Staff who changed a factor re-enrol it; all staff regenerate A2 codes |
  | Deletion requested after the snapshot | The account is restored but has **no verifier** and so cannot be used; nothing is deleted by the tool | The owner re-applies the request from off-host evidence (§12.4) |
  | Sessions, step-ups, permits, challenges, reset values | Deleted (§7, unchanged) | Normal sign-in |
  | E-mail verification links minted before the loss (stateless) | Opening is refused until **24 h after the committed adoption** (`open-check-lost`): the source kept minting after the snapshot until it disappeared, so the snapshot time is not a safe bound | Wait |

- **Not covered:** root on the DB VPS can forge custodian signatures or alter data before a snapshot (§11); losing the
  OVH account loses servers and bucket together (an occasional offline copy of one `daily/` set, owner-held, recommended); losing the WEB VPS too also loses the
  TOTP key unless escrowed (§12.2 item 5).
- **RTO:** lab, synthetic data: owner Mac 16.2 s, adopt + verify 1.5 s. Production adds the target cluster (a Teka-only
  container on the WEB VPS or an on-demand VPS, each a separately approved operation with the network/TLS runbook),
  transfers, the owner's two signatures and **the mandatory 24 h wait before opening**. No production RTO is claimed.

### 12.2 Prerequisites: reuse of the existing OVH backup system (2026-11-20)

Per the OVHcloud backup handoff (`migration_ovhcloud/docs/handoffs/OVHCLOUD_BACKUP_AND_DISASTER_RECOVERY_HANDOFF_FOR_TEKA_EDU.md`),
nothing that exists is recreated:

| Reused as is | Teka-specific (new, Teka-only) |
|---|---|
| Bucket `ovh-vps-db-backups-2026` (`eu-west-par`, Paris; versioning on; Object Lock, default GOVERNANCE 30 d) | Prefix `postgresql/teka_production/{snap15,daily}/` |
| Profile `ovh-db-backup` (`/root/.aws`, DB VPS) | Unit `teka-db-snapshot.{service,timer}` at :07/:22/:37/:52 (+<= 60 s) |
| age recipient `/etc/db-backup/recipient.txt`; the owner's offline identity | Per-object COMPLIANCE retention 2 d (snap15) / 35 d (daily) |
| Heartbeat hook `/usr/local/sbin/ovh-heartbeat` + drop-in pattern | One new Better Stack heartbeat (15 min / grace 30 min), URL in `/etc/ovh-heartbeat/teka-db-snapshot.url` |

Deliberately **not** reused: `ovh-db-backup.sh` (Teka is not added to `POSTGRES_DATABASES`: that path dumps
`--no-owner --no-acl`, runs only nightly and is skipped by any MariaDB failure; the Teka job already writes the daily
set) and the shared lock `/run/lock/ovh-db-backup.lock` (the nightly job takes it with `flock -n` and would fail if a
Teka run held it; the Teka timer never runs in the 02:00 window instead). Restores never depend on dump ACLs: the
broker rebuilds schema, ownership and grants from the trusted migrations (§5) plus, since TD-85, one of the fixed
`teka_preflight` overlays (§7b); the dump's ACLs are compared through the catalog digest, never replayed.

Owner steps (each part of the bounded GO; production changes):
1. **Lifecycle (Teka prefixes only).** The bucket has NO lifecycle configuration today
   (`NoSuchLifecycleConfiguration`, handoff §12). Re-read it immediately before; if any rule exists, MERGE (a put replaces
   the whole configuration). Rules: `postgresql/teka_production/snap15/` expire 3 d; `postgresql/teka_production/daily/`
   expire 36 d; non-current versions of both after 1 d.
2. **Source-custodian key** on the DB VPS (root 0600; `/etc/teka-db-recovery/recovery.conf`); its public key pinned on
   the owner Mac (`SOURCE_SIGNERS` + SHA-256).
3. **Install** (DB VPS, root): broker → `/usr/local/lib/teka-edu-ops/backup/` (0644); job →
   `/usr/local/sbin/teka-db-snapshot-job` (0700); units + `teka-db-snapshot.service.d/heartbeat.conf` →
   `/etc/systemd/system/`; `/etc/teka-db-snapshot/snapshot.conf` (0600) with the reuse values of the job header.
   `systemd-analyze verify`, one manual start, HEAD of the three objects, then `enable --now` the timer.
4. **Heartbeat:** the owner creates the Better Stack heartbeat and installs its URL file (never printed).
5. **Escrow** of the WEB `teka_auth_secret` offline; a second offline copy of the age identity (handoff R, still open).
6. **After a complete DB-VPS loss** the shared S3 credentials are lost with it: download the newest complete set from
   the OVH Control Panel, or with S3 credentials newly created there, then §12.3.

Before a later release's migration: `systemctl start teka-db-snapshot.service` and record the object key in the release
receipt. Never deploy or migrate between 01:45 and 02:15 UTC.

### 12.3 Restore after a complete loss (each step authorised for the incident)

```sh
# 0. OWNER: declare the loss. Stop the Teka web container only (Teka-only rollback/stop procedure); the old DB endpoint
#    is unreachable and is never reconnected (its role passwords die with it). Record the time.
# OWNER MAC (read-only bucket key): the newest COMPLETE set = <stem>.dump.zst.age + <stem>.snap.json + <stem>.snap.json.sig
age -d -i <owner identity> <stem>.dump.zst.age | zstd -q -d -o teka.dump
python3 -I teka_db_recovery.py write-lost-recovery-point --t-snap=<stem>.snap.json --t-snap-sig=<stem>.snap.json.sig \
  --archive=teka.dump --ciphertext=<stem>.dump.zst.age --release-sha=<deployed sha> --declare-source-lost=yes \
  --object-key=<stem>.dump.zst.age --out=point.json
ssh-keygen -Y sign -f <owner recovery key> -n teka-db-recovery-point@v1 point.json
python3 -I teka_db_recovery.py build-lost-bundle --point=point.json --point-sig=point.json.sig --archive=teka.dump \
  --t-snap=<stem>.snap.json --t-snap-sig=<stem>.snap.json.sig --migrations=src/server/db/migrations --out=bundle
# TARGET (root): a NEW Teka-only PostgreSQL 17 cluster, provisioned with provision-teka-production.sql (NEW passwords),
#   HBA without a teka_app line; if build-lost-bundle printed "preflight_role": "present" (TD-85, §7b), also
#   provision-teka-recovery-preflight-role.sql (superuser, -d teka_production); then:
python3 -I teka_db_recovery.py prepare-target                                   # prints hostname, sysid, nonce, preflight_role
# OWNER MAC: S2 = the loss declaration, typed exactly (the tool refuses any other statement for this lane):
python3 -I teka_db_recovery.py write-target-authorization --point=point.json --bundle=bundle --target-hostname=<h> \
  --target-system-identifier=<sysid> --nonce=<nonce> --out=auth.json \
  --statement="I declare the source database host lost and authorise one adoption of this snapshot-bound recovery point into this empty target, accepting that every write after it is lost."
ssh-keygen -Y sign -f <owner recovery key> -n teka-db-recovery-target@v1 auth.json
# TARGET (root):
python3 -I teka_db_recovery.py adopt  --point=point.json --point-sig=point.json.sig --authorization=auth.json --authorization-sig=auth.json.sig --bundle=bundle
python3 -I teka_db_recovery.py open-check-lost --point=point.json --point-sig=point.json.sig --authorization=auth.json --authorization-sig=auth.json.sig --bundle=bundle
#   HOLD until "open_not_before" (committed outcome + 24 h); then OPEN_READY. Opening (teka_app HBA line, web secrets
#   with the new DATABASE_URL, web start) is the owner's separate act.
```

### 12.4 Owner checklist after opening

1. Reset your own password by e-mail (Resend must work), sign in with TOTP, regenerate your A2 codes.
2. Re-provision each confirmed staff grant through the reviewed operator path (`scripts/operator/provision-*.ts`, new
   rows); staff who changed a factor after `captured_at` re-enrol it.
3. Tell every adult (approved mail) that a reset is required; household owners re-invite caregivers.
4. Re-apply every deletion request, revocation or removal made after `captured_at` that you know of, from off-host
   evidence (support mailbox, the Resend log of security notices sent in that window).
5. Record the RPO actually incurred (loss time − `captured_at`) and the restore timings with the incident receipts.

### 12.5 Evidence

- `tests/integration_lost_source_docker.py`: **52/52** on disposable offline clusters, synthetic data, real code: the
  real 15-minute job twice (real age + zstd, a COMPLIANCE-lock bucket stand-in, one run racing a concurrent write),
  six post-snapshot security changes, destruction of the source cluster and its custodian private key, restore from the
  bucket objects alone, provenance and plan-binding refusals, and the security outcome on the new cluster (Better Auth
  `verifyPassword`, live triggers and guards, RLS as the caregiver / revoked staff / parent). Timings 45 s total.
- `tests/test_lost_source_unit.py`: 11 offline tests (run by `release-ops-tests` through `tests/run_all.py`), including
  the pinned FENCED plan hash `8684b43f…387a`, unchanged since `2c308db`.
