-- EMERGENCY DOWN SCRIPT for migration 0028 (V2 Phase 07-B.1). NOT A MIGRATION; never in the journal folder.
-- The release policy is FORWARD ONLY (docs/v2-phase05c/PRODUCTION-RUNBOOK.md § 4): the normal answer to a 0028 defect is
-- a reviewed forward migration. This file makes the rollback rehearsal of docs/v2-phase07b1/enrollment/README.md
-- reproducible, and is the reviewed starting point should the owner ever authorize a database rollback explicitly.
-- Rehearsed on disposable local clones only. Run as teka_migrator in ONE transaction:
--   psql -X -v ON_ERROR_STOP=1 -f docs/v2-phase07b1/enrollment/rollback-0028.sql
-- Effect: exact 0027 catalog (the function and the policy of 0028 are dropped, journal length 28). No data row is
-- touched: 0028 created no table and wrote no row. The application keeps working after it: it asks the catalog for
-- teka_v2_pilot.edition_resumable before calling it and falls back to the 07-B behaviour (the attempt guard decides on
-- the next write); fixture history titles become unreadable again (the progress history shows dated entries only).
-- Identity: 0028 is identified by its journal created_at AND its journal hash, which must equal the SHA-256 of the
-- reviewed src/server/db/migrations/0028_v2_resume_and_history.sql (literal below; a unit test keeps it equal).
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = current_user AND (rolsuper OR rolbypassrls)) THEN
    RAISE EXCEPTION 'run as the non-superuser, non-BYPASSRLS migrator role';
  END IF;
  IF pg_catalog.to_regprocedure('teka_v2_pilot.edition_resumable(uuid)') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_policies WHERE schemaname = 'teka_v2_pilot' AND tablename = 'lesson_edition' AND policyname = 'lesson_edition_family_history')
     OR (SELECT count(*) FROM drizzle.__drizzle_migrations WHERE created_at = 1797200000000) <> 1
     OR (SELECT max(created_at) FROM drizzle.__drizzle_migrations) <> 1797200000000 THEN
    RAISE EXCEPTION 'this database is not exactly at migration 0028';
  END IF;
  IF (SELECT hash FROM drizzle.__drizzle_migrations WHERE created_at = 1797200000000)
     IS DISTINCT FROM '3d778a768ba19e01b9bbee36a555dc1165b8ed26b22bb922d16b80c820bd44e9' THEN
    RAISE EXCEPTION 'refused: the recorded 0028 is not the reviewed 0028 file (journal hash differs)';
  END IF;
END
$$;
DROP POLICY lesson_edition_family_history ON teka_v2_pilot.lesson_edition;
DROP FUNCTION teka_v2_pilot.edition_resumable(uuid);
DELETE FROM drizzle.__drizzle_migrations WHERE created_at = 1797200000000;
COMMIT;
