-- EMERGENCY DOWN SCRIPT for migration 0029 (V2 Phase 07-C security stream). NOT A MIGRATION; never in the journal folder.
-- The release policy is FORWARD ONLY (docs/v2-phase05c/PRODUCTION-RUNBOOK.md § 4): the normal answer to a 0029 defect is
-- a reviewed forward migration. This file makes the rollback rehearsal of docs/v2-phase07c/security/README.md
-- reproducible, and is the reviewed starting point should the owner ever authorize a database rollback explicitly.
-- Rehearsed on disposable local databases only. Run as teka_migrator in ONE transaction:
--   psql -X -v ON_ERROR_STOP=1 -f docs/v2-phase07c/security/rollback-0029.sql
-- Effect: exact 0028 catalog: the migrator's EXECUTE on public.teka_ctx_user() is revoked again, the step-up trigger and its function, the four teka_admin_* functions are dropped,
-- teka_v2_pilot.edition_resumable gets its 0028 body back (same owner and ACL), journal length 29. Rows are kept:
-- audit_event rows written by the 0029 functions stay (append-only by design), revoked grants stay revoked (a revoked
-- grant is final, 0001), consumed step-up proofs stay consumed. After it, the application refuses the Superadmin
-- security API (500 on the missing functions behind the local gate) and pilot publications no longer require a
-- step-up in SQL (the application still locks and audits). Roll back 0029 before 0028 (rollback-0028.sql refuses
-- while 0029 is recorded).
-- Identity: 0029 is identified by its journal created_at AND its journal hash, which must equal the SHA-256 of the
-- reviewed src/server/db/migrations/0029_v2_security_admin.sql (literal below; a unit test keeps it equal).
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = current_user AND (rolsuper OR rolbypassrls)) THEN
    RAISE EXCEPTION 'run as the non-superuser, non-BYPASSRLS migrator role';
  END IF;
  IF pg_catalog.to_regprocedure('teka_v2_pilot.edition_event_step_up()') IS NULL
     OR pg_catalog.to_regprocedure('public.teka_admin_revoke_staff_grant(uuid,text,text)') IS NULL
     OR (SELECT count(*) FROM drizzle.__drizzle_migrations WHERE created_at = 1797300000000) <> 1
     OR (SELECT max(created_at) FROM drizzle.__drizzle_migrations) <> 1797300000000 THEN
    RAISE EXCEPTION 'this database is not exactly at migration 0029';
  END IF;
  IF (SELECT hash FROM drizzle.__drizzle_migrations WHERE created_at = 1797300000000)
     IS DISTINCT FROM 'eeb2033f18c792af13c73aa0763eee45c90019b63c0095e5fb4386896602deb9' THEN
    RAISE EXCEPTION 'refused: the recorded 0029 is not the reviewed 0029 file (journal hash differs)';
  END IF;
END
$$;
DROP TRIGGER edition_event_step_up ON teka_v2_pilot.edition_event;
DROP FUNCTION teka_v2_pilot.edition_event_step_up();
DROP FUNCTION public.teka_admin_audit_page(bigint, integer, text, text, timestamptz, timestamptz, text);
DROP FUNCTION public.teka_admin_revoke_staff_grant(uuid, text, text);
DROP FUNCTION public.teka_admin_staff_grants(boolean);
DROP FUNCTION public.teka_admin_actor();
CREATE OR REPLACE FUNCTION teka_v2_pilot.edition_resumable(p_edition uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT CASE
    WHEN NOT teka_v2_pilot.family_open(false) THEN NULL
    WHEN p_edition IS NULL THEN false
    WHEN EXISTS (SELECT 1 FROM teka_v2_pilot.visible_edition v WHERE v.edition_id = p_edition) THEN true
    ELSE coalesce((SELECT x.kind IN ('withdrawn', 'superseded') AND x.resume_policy IS NOT DISTINCT FROM 'resume_allowed'
                     FROM teka_v2_pilot.edition_event x WHERE x.edition_id = p_edition ORDER BY x.seq DESC LIMIT 1), false)
  END
$fn$;
COMMENT ON FUNCTION teka_v2_pilot.edition_resumable(uuid) IS 'Whether an in-progress run on this edition may continue (visible, or terminal event with resume_policy resume_allowed); the 0025 attempt guard rule. One boolean; NULL while the family gate is closed (0028).';
SET ROLE teka_authz;
REVOKE EXECUTE ON FUNCTION public.teka_ctx_user() FROM teka_migrator;
RESET ROLE;
DELETE FROM drizzle.__drizzle_migrations WHERE created_at = 1797300000000;
COMMIT;
