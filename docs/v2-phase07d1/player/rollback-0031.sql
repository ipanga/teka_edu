-- TEKA V2 Phase 07-D.1: emergency down script for migration 0031 (not-assessed side table, rollback preflight counter).
-- Disposable / local databases only; production never received 0031. Run as teka_migrator, AFTER the application no
-- longer runs 07-D.1 code (07-D.1 needs the table). Removes exactly what 0031 added, and its journal row.
-- Guards: non-superuser migrator; database EXACTLY at 0031 and the recorded 0031 is the reviewed file (journal hash
-- literal = SHA-256 of 0031, kept equal by tests/unit/v2-p07d1-assessment.test.ts); and NO not-assessed record exists
-- (counted through 0031's own function: the migrator cannot read the household zone directly). It never discards a
-- learning record: with records present it refuses, and the side table simply stays (the 07-C code ignores it; the
-- production DB tools accept a database at 0031).
BEGIN;
-- 07-D.1 review M4: no side row may be committed between the count below and the DROP (a still-running 07-D.1 app
-- waits on this lock, then fails; nothing is dropped silently).
DO $$
BEGIN
  IF pg_catalog.to_regclass('teka_v2_pilot.attempt_not_assessed') IS NOT NULL THEN
    LOCK TABLE teka_v2_pilot.attempt_not_assessed, teka_v2_pilot.lesson_attempt IN ACCESS EXCLUSIVE MODE;
  END IF;
END
$$;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = current_user AND (rolsuper OR rolbypassrls)) THEN
    RAISE EXCEPTION 'run as the non-superuser, non-BYPASSRLS migrator role';
  END IF;
  IF pg_catalog.to_regclass('teka_v2_pilot.attempt_not_assessed') IS NULL
     OR (SELECT count(*) FROM drizzle.__drizzle_migrations WHERE created_at = 1797500000000) <> 1
     OR (SELECT max(created_at) FROM drizzle.__drizzle_migrations) <> 1797500000000 THEN
    RAISE EXCEPTION 'this database is not exactly at migration 0031';
  END IF;
  IF (SELECT hash FROM drizzle.__drizzle_migrations WHERE created_at = 1797500000000)
     IS DISTINCT FROM 'd436cf7c8a191477db9af71436e95079370920cd4de88ad662c57f4abe86034d' THEN
    RAISE EXCEPTION 'refused: the recorded 0031 is not the reviewed 0031 file (journal hash differs)';
  END IF;
  IF (teka_v2_pilot.rollback_compat_counts()->>'notAssessedRecords')::int <> 0 THEN
    RAISE EXCEPTION 'refused: not-assessed learning records exist; they are never discarded (keep 0031)';
  END IF;
  -- Nothing but 0031's own objects may depend on them: the table's own indexes, constraints, policies and triggers, and
  -- the compat policy on lesson_attempt (dropped explicitly below). Anything else (a view, a foreign key from another
  -- table, another policy or function using them) refuses.
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_depend d
     WHERE d.deptype IN ('n', 'a')
       AND ((d.refclassid = 'pg_catalog.pg_class'::regclass AND d.refobjid = 'teka_v2_pilot.attempt_not_assessed'::regclass)
            OR (d.refclassid = 'pg_catalog.pg_proc'::regclass
                AND d.refobjid IN ('teka_v2_pilot.not_assessed_guard()'::regprocedure, 'teka_v2_pilot.compat_reading()'::regprocedure,
                                   'teka_v2_pilot.rollback_compat_counts()'::regprocedure)))
       AND NOT coalesce(CASE d.classid
             WHEN 'pg_catalog.pg_attrdef'::regclass THEN (SELECT a.adrelid FROM pg_catalog.pg_attrdef a WHERE a.oid = d.objid) = 'teka_v2_pilot.attempt_not_assessed'::regclass
             WHEN 'pg_catalog.pg_class'::regclass THEN (SELECT i.indrelid FROM pg_catalog.pg_index i WHERE i.indexrelid = d.objid) = 'teka_v2_pilot.attempt_not_assessed'::regclass
             WHEN 'pg_catalog.pg_constraint'::regclass THEN (SELECT c.conrelid FROM pg_catalog.pg_constraint c WHERE c.oid = d.objid) = 'teka_v2_pilot.attempt_not_assessed'::regclass
             WHEN 'pg_catalog.pg_trigger'::regclass THEN (SELECT t.tgrelid FROM pg_catalog.pg_trigger t WHERE t.oid = d.objid) = 'teka_v2_pilot.attempt_not_assessed'::regclass
             WHEN 'pg_catalog.pg_policy'::regclass THEN (SELECT p.polrelid = 'teka_v2_pilot.attempt_not_assessed'::regclass
                                                               OR (p.polrelid = 'teka_v2_pilot.lesson_attempt'::regclass AND p.polname = 'lesson_attempt_compat_aggregate')
                                                          FROM pg_catalog.pg_policy p WHERE p.oid = d.objid)
           END, false)) THEN
    RAISE EXCEPTION 'refused: an object outside 0031 depends on it';
  END IF;
END
$$;
DROP POLICY lesson_attempt_compat_aggregate ON teka_v2_pilot.lesson_attempt;
DROP TABLE teka_v2_pilot.attempt_not_assessed;
DROP FUNCTION teka_v2_pilot.rollback_compat_counts();
DROP FUNCTION teka_v2_pilot.compat_reading();
DROP FUNCTION teka_v2_pilot.not_assessed_guard();
DELETE FROM drizzle.__drizzle_migrations WHERE created_at = 1797500000000;
COMMIT;
