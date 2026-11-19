# Teka Edu — cross-cluster PostgreSQL recovery runbook (FENCED lane + HOLD)

**Status: PREPARED AND LAB-TESTED ON DISPOSABLE CLUSTERS ONLY.** Nothing here has been run against production. Every
real use needs the owner's separate authorisation for that incident, naming the source, the target and the steps.
Tool: `deploy/ovh/backup/teka_db_recovery.py` (Python stdlib, `python3 -I`). Tests: §10.

## 1. What this does and does not claim

| Situation | Verdict | What happens |
|---|---|---|
| **FENCED**: the source is write-excluded (§3) and machine-attested at `T_dump` and `T_final` with **equal** catalog, globals, journal and content digests, and a custom-format dump was taken between them | **ADOPTABLE** | A new, empty `teka_production` on another PostgreSQL 17 cluster receives the exact content, a fresh seal derived by the unchanged 0023 guard, and every bearer credential invalidated (§7), in ONE transaction |
| Fence evidence missing, unfenced, unequal, owner-attested only, or the source changed after the dump | **HOLD** | No adoption. The backup is used only in the existing closed quarantine rehearsal (`teka_restore_rehearsal.py`, class `closed`, container removed) |
| **Unplanned total loss** (source unreadable, no `T_final`) | **HOLD** | **Not solved.** No off-cluster continuous evidence (WAL archive or ledger) exists, so the interval between the last backup and the loss is unknown. §9 records the scoped design that would be needed; nothing here pretends a stale snapshot is a complete recovery |

An owner signature is **never** interval evidence: the S1 record's `interval_evidence` is derived by the tool from two
machine-produced fence records and refused unless it is `fenced_equal` (test: owner-signed `owner_attested` → HOLD).
Timestamps and transaction counters are recorded only as supplementary facts; the decision rests on digest equality
and the fence state.

## 2. Roles, keys and files (operator-held prerequisites for a real incident)

| Item | Where | Notes |
|---|---|---|
| Owner recovery key `teka_db_recovery_ed25519` (passphrase) | Owner Mac only | Separate from the P3 release key. Principal `teka-db-recovery-owner`, namespaces `teka-db-recovery-point@v1` (S1) and `teka-db-recovery-target@v1` (S2). The P3 key / namespace is refused, and vice versa |
| `allowed_signers` (one line, both namespaces) | Target host `/etc/teka-db-recovery/`, root, not group/world-writable | Pinned by `ALLOWED_SIGNERS_SHA256` in `recovery.conf` |
| `recovery.conf` (`ALLOWED_SIGNERS`, `ALLOWED_SIGNERS_SHA256`, `MIGRATOR_PASSFILE`, `TARGET_SOCKET_DIR`, `WORK_PARENT`) | Target host `/etc/teka-db-recovery/recovery.conf`, root 0600 | `WORK_PARENT` = a root 0700 tmpfs (private bundle copy) |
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
# SOURCE (root): T_dump, then the backup system's custom-format dump (pg_dump -Fc) of the fenced database, then T_final.
python3 -I teka_db_recovery.py fence-identity --phase=t_dump  --out=t_dump.json
#   ... dump (existing ovh-db-backup custom format, encrypted with age) ...
python3 -I teka_db_recovery.py fence-identity --phase=t_final --out=t_final.json
# Copy both JSON files off the source (they hold digests, counts and settings only).

# OWNER MAC: plaintext archive (age -d | zstd -d), then the unsigned S1, then sign it.
python3 -I teka_db_recovery.py assess --t-dump=t_dump.json --t-final=t_final.json          # ADOPTABLE or HOLD (+ reasons)
python3 -I teka_db_recovery.py write-recovery-point --t-dump=t_dump.json --t-final=t_final.json \
    --archive=teka_production.dump --ciphertext=<object>.dump.zst.age --release-sha=<40 hex> --out=point.json
ssh-keygen -Y sign -f ~/.ssh/teka_db_recovery_ed25519 -n teka-db-recovery-point@v1 point.json
python3 -I teka_db_recovery.py decrypt --point=point.json --point-sig=point.json.sig \
    --encrypted=<object>.dump.zst.age --identity=<age identity> --out=verified.dump        # SHA-bound re-decryption
python3 -I teka_db_recovery.py build-bundle --point=point.json --point-sig=point.json.sig --archive=verified.dump \
    --t-dump=t_dump.json --t-final=t_final.json --migrations=<release checkout>/src/server/db/migrations --out=bundle/

# TARGET (root): new cluster provisioned with deploy/ovh/db/provision-teka-production.sql (NEW passwords), HBA with
# NO teka_app line, only `local teka_production teka_migrator scram-sha-256` (+ postgres peer); psql >= 17.6.
python3 -I teka_db_recovery.py prepare-target          # prints hostname, system_identifier, nonce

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
#   -> COMMITTED + RECOVERY_VERIFY=PASS, or ROLLED_BACK / REFUSED (target untouched; §6)

# SOURCE (root), still fenced, after verify: T_open. TARGET (root): readiness.
python3 -I teka_db_recovery.py fence-identity --phase=t_open --out=t_open.json
python3 -I teka_db_recovery.py open-check --point=point.json --t-final=t_final.json --t-open=t_open.json
```

`open-check` prints `OPEN_READY` only when: the last adopt is `COMMITTED`, the last verify is `PASS`, the target
reads `canonical_production`, `T_open` is fenced and equal to `T_final` (no write since), 24 h (the e-mail
verification token TTL, `auth.ts`) have elapsed since `T_dump`, and the HBA is still closed for `teka_app`.
**Opening is the owner's separate act** (not automated): add the `teka_app` HBA line, put the new database URL /
passwords in the web's secrets through the separately authorised cutover, keep the web's `teka_auth_secret` unchanged
(TOTP ciphertext depends on it), switch the web, and power the source off (or remove its `teka_app` HBA line).

## 5. What the adoption transaction does (one `psql` session as `teka_migrator`, explicit BEGIN … COMMIT)

1. Advisory lock; then, under it: session and current user `teka_migrator` (not superuser, not BYPASSRLS), database
   `teka_production`, the S2 system identifier, no user relation / function / extra schema, no other client backend.
2. Temporary `GRANT USAGE, CREATE ON SCHEMA public TO teka_authz, teka_editor` (0019–0023 precedent).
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
7. Reconciliation `teka-recovery-reconcile/1` (fixed, parameter-free, hash-bound in S2; §7).
8. Trusted post-data (constraints validated, indexes, triggers, ENABLE RLS, policies), then the trusted ACL entries
   (replayed last so the non-superuser owner can create triggers on definer-owned functions first), then
   `REVOKE CREATE` from the two definer owners.
9. Final proof: catalog digest (16 sections: schemas, relations incl. RLS flags and ACLs, columns, sequences,
   constraints, indexes, triggers incl. `tgenabled`, policies, functions incl. owner / ACL / `SECURITY DEFINER` /
   config / body hash, types, views, rules, other objects incl. extensions / event triggers / publications / large
   objects, default ACLs, comments, database ACL and per-role settings) and globals digest (Teka role attributes and
   memberships) == the reference; schema release; all triggers `O`; no CREATE on `public` for `teka_authz`,
   `teka_editor`, `teka_app`; `teka_app` not superuser / BYPASSRLS / member of anything; post-reconcile invariants.
10. COMMIT. Then `verify` (read-only, separate session): the same digests, content except reconciled tables, seal
    binding, and the RLS probe as `teka_app` without context (0 rows).

No trigger is disabled, no RLS is toggled, no replication role, no superuser session, no new role or function, no
catalog edit, no migration, and nothing of the suspect archive's SQL runs against the target.

## 6. Failure, timeout, replay and discard

- Every failure before COMMIT leaves the target **empty** (tested at every phase). Receipts hold the SQLSTATE /
  `TRxxx` code and the last phase only; never stderr text, SQL or values.
- `--max-seconds`: the tool kills psql, terminates the recovery backend by its `application_name`, waits until it is
  gone, then resolves the state read-only (`ROLLED_BACK` or `COMMITTED_AFTER_TIMEOUT`). `status` gives the same answer.
- S2 is consumed **before** any mutation (atomic `mkdir consumed/<sha>` + receipt + fsync; never removed) and the
  `prepared.json` nonce is retired at the same moment. A consumed or failed S2 is never retried: run
  `prepare-target` again (new nonce) and sign a new S2. Even with the marker deleted, a replay fails (nonce retired,
  target not empty).
- The bundle is copied into a private 0700 work dir and every file is verified **on the copy**; later replacement
  of the source files has no effect (tested). The work dir is deleted at the end (best effort for plaintext).
- **Discard after a failed or doubtful adoption**: leave the target closed (HBA) and run `status`. A committed target
  that the owner decides not to use is dropped only by a separate, owner-authorised operation; the tool never drops.

## 7. Credential and bearer-token invalidation (forced re-authentication, enrolled factors kept)

| Kept verbatim (proven equal to the fenced source) | Invalidated by the fixed plan |
|---|---|
| accounts, password hashes, TOTP factors (`auth_two_factor`), A2 recovery-code bank and counters (`auth_mfa_state`), security epochs, e-mail verification replay ledger, rate limits, staff grants (incl. revocations), households, memberships, children, grants, enrolments, learning and observation history, all editorial history (packages, revisions, gates, decisions, attestations, publications), audit events, mail outbox, curriculum, migration journal | **deleted**: sessions, step-ups, session permits, MFA challenges (incl. A2 recovery challenges), pending factors, verification values (password reset); **expired** (native terminal state): pending household invitations. Must already be empty or the transaction refuses: operator factor-replacement authorisations, the learning test clock |

- `cookieCache` is disabled, so an emptied `auth_session` signs every user out at the next request.
- Stateless e-mail verification JWTs are not stored: no secret is rotated (rotation could break TOTP decryption,
  G3). Instead `open-check` requires the 24 h token TTL to have elapsed since `T_dump`; none can be minted while the
  source is fenced (the web cannot read or write the database).
- The new cluster's role passwords are new; the old cluster's credentials only work against the old cluster, which
  stays fenced and is then retired.

## 8. Measured RPO / RTO (lab only, conditional)

- **RPO (FENCED lane) = 0 committed writes lost**, proven by digest equality `T_dump == archive == T_final == T_open`;
  the cost is the write outage from fence to open. **Unplanned loss: not adoptable** (HOLD); the only usable copy is the
  last nightly backup in quarantine, with an unknown loss window.
- Lab timings (synthetic dataset: 5 adults, 2 households, 3 children, 1 month of 44 accepted lessons, real curriculum;
  PostgreSQL 17.11 in Docker on the owner Mac; `TIMINGS` of the integration run): bundle (reference + quarantine +
  extraction) 11–17 s; adoption transaction 7–18 s and verify about 1–20 s, depending on host load. RTO in production additionally includes:
  fence, dump, transfer, the owner's two signatures, the 24 h token-TTL wait before opening (unless the owner
  separately decides otherwise), and the web cutover. No production extrapolation is claimed.
- **Skip path for an unknown safety window**: if any fence record is missing or unequal, `assess` / `write-recovery-point`
  / `adopt` answer HOLD. The owner's options are then outside this tool: keep the service suspended, or take a
  separate, explicit decision about a quarantine-reviewed snapshot with a declared data-loss window.

## 9. Scoped design (NOT implemented): interval evidence for unplanned loss

What would close the unplanned case with existing building blocks, and why it is not done in this session:

1. Continuous WAL archiving from the source cluster to the existing OVH object storage (`archive_mode = on`,
   `archive_command` writing age-encrypted, SHA-256-evidenced segments, plus a periodic signed base backup). This is a
   **production infrastructure change** (DB VPS configuration, storage, retention, monitoring) and is out of scope.
2. Recovery would then be PITR into a disposable cluster up to the last archived segment, followed by this tool's
   fenced-equal checks **against the recovered cluster** (it is, by construction, fenced), and an explicit statement
   of the residual window (the unarchived tail since the last segment, bounded by `archive_timeout`).
3. Without (1), the window between the last nightly dump and an unplanned loss is unknowable, so HOLD stays correct.

## 10. Tests and evidence

| Suite | Command | Result |
|---|---|---|
| Recovery unit (offline; real `ssh-keygen`) | `python3 -I tests/test_db_recovery_unit.py` (also in `tests/run_all.py`) | 31/31 OK (all offline suites 68/68), 2026-11-19 |
| Two-cluster recovery lab (Docker, offline, REAL age / zstd / Ed25519, REAL migrator / curriculum / productionSeal / editorial definers) | `python3 -I tests/integration_recovery_docker.py --work <scratch> --node-modules <repo node_modules>` | 106/106 checks PASS, 2026-11-19 (local only; not yet in CI) |

The lab seed `tests/recovery/recovery_source_seed.ts` is bundled with the repository's own esbuild and run with the
real `drizzle-orm` / `pg` packages; the `--node-modules` directory must match `package-lock.json`.

The lab covers: the fenced happy path; post-dump revocation / deletion / archive / ACL change → HOLD; owner-attested
evidence → HOLD; the HOLD lane through the existing closed quarantine; wrong key, P3 namespace, pin, bytes, expiry,
host, cluster, nonce, statement, tampered bundle; replay (marker and marker-deleted); injected failure at every phase;
timeout with backend termination; hostile archives (extra data category, divergent content); RLS positive (owner of
one household with a fresh session) and denials (no context, old session, other household); old staff session and
step-up refused by the editorial definers; preserved editorial hashes, attestation and learning progress; an unrelated
sister database unchanged; `teka_app` unable to log in until the owner opens; privacy canaries absent from all
outputs and receipts.

## 11. Residual risks

- The fence and its records rely on the source operator's root chain; a forged fence record would need the owner to
  sign it. Superuser writes are not excluded by the fence.
- Split-brain if the source were re-opened after adoption: the fence must hold until the source is retired.
- The plaintext archive and bundle exist on the owner Mac and in the target's tmpfs during the operation.
- The broker's reference build re-implements drizzle's migrate loop; its fidelity is not assumed but **proven per
  run** (reference catalog digest must equal the source's, built by the real migrator; tested equal).
- TOTP ciphertext needs the unchanged web `teka_auth_secret`; if it is lost too, staff MFA cannot be decrypted and the
  all-factor-loss policy (privileged recovery disabled) applies.
