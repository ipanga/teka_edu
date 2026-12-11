-- TEKA V2 Phase 09-A: down script for migration 0032 (pilot programme table). Disposable / local databases only;
-- production never received 0032. Run as teka_migrator. Removes exactly what 0032 added, and its journal row.
-- An application build that reads the programme treats a missing table as "no programme" (real calendar), so the
-- table can be removed before or after an application rollback.
-- Guards: non-superuser, non-BYPASSRLS migrator; database EXACTLY at 0032 and the recorded 0032 is the reviewed file
-- (journal hash literal = SHA-256 of 0032, kept equal by tests/unit/production-db.test.ts V2_PILOT_PROGRAMME_MIGRATION);
-- NO programme row exists (an operator decision is never discarded silently: delete the row first, deliberately, which
-- returns every admitted household to the real calendar; no learner row is touched either way); nothing outside 0032
-- depends on the table.
BEGIN;
DO $$
BEGIN
  IF pg_catalog.to_regclass('teka_v2_release.pilot_programme') IS NOT NULL THEN
    LOCK TABLE teka_v2_release.pilot_programme IN ACCESS EXCLUSIVE MODE;
  END IF;
END
$$;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = current_user AND (rolsuper OR rolbypassrls)) THEN
    RAISE EXCEPTION 'run as the non-superuser, non-BYPASSRLS migrator role';
  END IF;
  IF pg_catalog.to_regclass('teka_v2_release.pilot_programme') IS NULL
     OR (SELECT count(*) FROM drizzle.__drizzle_migrations WHERE created_at = 1797600000000) <> 1
     OR (SELECT max(created_at) FROM drizzle.__drizzle_migrations) <> 1797600000000 THEN
    RAISE EXCEPTION 'this database is not exactly at migration 0032';
  END IF;
  IF (SELECT hash FROM drizzle.__drizzle_migrations WHERE created_at = 1797600000000)
     IS DISTINCT FROM '7bc5d0cc4d2469d596ef3171c87c6361ebc7d85b3af412fc18f3febba1931c23' THEN
    RAISE EXCEPTION 'refused: the recorded 0032 is not the reviewed 0032 file (journal hash differs)';
  END IF;
  IF EXISTS (SELECT 1 FROM teka_v2_release.pilot_programme) THEN
    RAISE EXCEPTION 'refused: a pilot programme row exists; delete it deliberately first';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_depend d
     WHERE d.deptype IN ('n', 'a') AND d.refclassid = 'pg_catalog.pg_class'::regclass
       AND d.refobjid = 'teka_v2_release.pilot_programme'::regclass
       AND NOT coalesce(CASE d.classid
             WHEN 'pg_catalog.pg_attrdef'::regclass THEN (SELECT a.adrelid FROM pg_catalog.pg_attrdef a WHERE a.oid = d.objid) = 'teka_v2_release.pilot_programme'::regclass
             WHEN 'pg_catalog.pg_class'::regclass THEN (SELECT i.indrelid FROM pg_catalog.pg_index i WHERE i.indexrelid = d.objid) = 'teka_v2_release.pilot_programme'::regclass
             WHEN 'pg_catalog.pg_constraint'::regclass THEN (SELECT c.conrelid FROM pg_catalog.pg_constraint c WHERE c.oid = d.objid) = 'teka_v2_release.pilot_programme'::regclass
           END, false)) THEN
    RAISE EXCEPTION 'refused: an object outside 0032 depends on it';
  END IF;
END
$$;
DROP TABLE teka_v2_release.pilot_programme;
DELETE FROM drizzle.__drizzle_migrations WHERE created_at = 1797600000000;
COMMIT;
