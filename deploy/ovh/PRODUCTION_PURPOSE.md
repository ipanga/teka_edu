# Production purpose, first roles and editorial mode (S3, migration 0023) — PREPARED, NOT AUTHORISED

Status: technical preparation only. Nothing here has been run against production. Every step is an owner operation
under a separate authorisation. Migration 0023 was reviewed by Codex at SHA-256 `d4d6c3db…` for disposable lab use only.

## 1. What 0023 adds
- A third database purpose, `canonical_production`, sealed ONLY on the database named exactly `teka_production`, ONLY
  by the session and current role `teka_migrator`, ONLY on a fresh database (accepted curriculum imported, no account,
  session, grant, content, decision, mail or audit row). The seal derives the database name and the cluster system
  identifier itself; a supplied binding is refused.
- `teka_database_purpose_class()` answers `canonical_production` only while that row still matches THIS database name
  and THIS cluster. Renamed, copied or restored elsewhere → `closed`.
- Production content follows the genuine-content rules of `canonical_local` (no `[FICTIF]` / `[ESSAI SYNTHÉTIQUE]`,
  a stated attribution for declarations and findings, decision kind `owner_acceptance`). Scope matching stays exact:
  a local, rehearsal or fixture manifest or decision never counts in production (different scope, different class).
- Month order comes from the sealed accepted calendar: September 2026 has no prerequisite; October and November need
  a PRODUCTION acceptance of the previous month. There is no "earliest imported package" exception.
- Each production acceptance is attested by the editorial owner with a consumed `password_totp` step-up (new
  attestation scope guard). Family availability adds one exact production branch.
- `public.teka_schema_release()` (EXECUTE for `teka_app` only) lets readiness prove the schema level.

## 2. Owner sequence (first production start)
1. `run.ts migrate --fresh --expect-final-tag <tag>`, `run.ts curriculum` (RUNBOOK §6).
2. `run.ts seal` (dry run) → `eligibleNow: true`, `blockers: []`. Then `run.ts seal --execute` with
   `TEKA_EXPECTED_SYSTEM_IDENTIFIER` set to the value the owner recorded from the DB VPS. The command checks, in the same
   transaction, that the stored seal names `teka_production`, that identifier and `teka_migrator`; otherwise nothing
   is kept.
3. Deploy the Web release. `/api/health/ready` is 200 only now (sealed class, exact schema level, `teka_app`,
   unprivileged). Liveness `/api/health` stays cheap and does not touch the database.
4. The owner registers with their own address on `https://edu.tootiye.com` and verifies it (needs the authorised
   Resend configuration; without mail no account can be verified).
5. First role, with the owner present (`teka-dbops.sh --root <root> migrator <release sha> --confirm=db-<12 hex> -- provision-role
   --role editorial_owner --reason "<why>" --operator "<who>"`, dry run first, then `--execute`). The address is typed
   masked at the terminal (never an argument), re-typed, and the participation statement typed verbatim. The grant
   starts unusable: every session of that account is revoked and its security epoch bumped. Nothing creates or resets a
   password or factor.
6. The owner signs in, enrols their own authenticator (TOTP), keeps the recovery codes, and signs in again with
   password + TOTP. A `pedagogical_admin` grant (for the person who imports and declares QA) follows the same step 5.
7. Enable the editorial area deliberately: `TEKA_EDITORIAL_FEATURE=canonical_production` AND
   `TEKA_EDITORIAL_CANONICAL_CONFIRM=production-canonical-teka_production` in the Web environment (both or neither;
   any other value refuses to start). Every request still re-reads the SQL class. **Since 2026-11-21 (owner decision,
   option B) the reviewed `compose.production.yaml` sets exactly this pair**, so the first release starts with the area
   available; access still needs the step 5 grant, MFA and step-up.
8. In `/pedagogie`: create September, import the released browser file, declare the QA gates with an explicit
   attribution, mark ready, present, step up, decide. Local decisions are cited as provenance text only; they are never
   copied and never count. Then October, then November, in that order.

## 3. Bounded Superadmin
`provision-role --role superadmin` grants the role through the same audited procedure. While
`STAFF_FUNCTIONS_AVAILABLE` stays `false` (src/server/authz/policy.ts), an MFA-qualified Superadmin only reaches the
reserved `/admin` answer: no household, child or editorial capability (Superadmin never implies editorial powers). Any
real admin function is a separate owner decision and review.

## 4. Restore and recovery (fail-closed by design)
- A dump restored under another database name or onto another cluster reads `closed`: no editorial work, no family
  availability, readiness 503. Nothing re-seals, repairs or re-binds it. Tested in the S3 lab (rename, template copy).
- Verification restores go into a new database (`teka_restore_check_<date>`) and stay closed.
- Recovery onto a NEW cluster (DB VPS loss) is a fresh start, not a copy: `migrate --fresh --expect-final-tag <tag>`, `curriculum`, `seal`,
  owner re-registration and re-acceptance in production. No automatic copy of the legacy seal, accounts, grants or
  decisions. Bringing old data back is a separate reviewed owner decision (out of scope here).
- **Superseding pointer (2026-11-19):** the one prepared way to bring old data onto a NEW cluster is the FENCED lane
  of [`backup/RECOVERY_RUNBOOK.md`](backup/RECOVERY_RUNBOOK.md) (lab-tested only, not authorised; that file governs
  where it differs from the bullet above). The source seal row is still never copied: the unchanged 0023 guard derives
  a fresh seal on the new cluster. It needs a **reachable**, still-fenced source to sign the generation-bound
  `T_open`, and the mandatory 24 h token TTL wait; an unplanned total loss, or a source that can no longer sign
  `T_open`, stays **HOLD** (no rescue, no override): the options remain the fresh start above or keeping the service suspended.
- Promotion of a restored database back to the name `teka_production` on the SAME cluster (identifier unchanged) is a
  separate reviewed owner operation, never automatic.

## 5. Evidence (lab only, not production)
Dedicated disposable PostgreSQL 17.11 cluster (`cluster_name=teka_s3_lab`, tmpfs, internal Docker network, no published
port): `tests/integration/production-purpose.test.ts` (runs only with `TEKA_PRODUCTION_PURPOSE_LAB=1` on that
cluster). Not exercised: a restore onto a different cluster (a second lab cluster), the Web routes in
`TEKA_ENV=production` (needs the pinned endpoint).
