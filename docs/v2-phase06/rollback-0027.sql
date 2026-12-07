-- EMERGENCY DOWN SCRIPT for migration 0027 (V2 Phase 06). NOT A MIGRATION; never in the journal folder.
-- The release policy is FORWARD ONLY (docs/v2-phase05c/PRODUCTION-RUNBOOK.md § 4): the normal answer to a 0027 defect is
-- a reviewed forward migration. This file exists so the rollback rehearsal of docs/v2-phase06/MIGRATION-0027.md is
-- reproducible, and as the reviewed starting point should the owner ever authorize a database rollback explicitly.
-- Rehearsed on disposable local clones only. Run as teka_migrator in ONE transaction:
--   psql -X -v ON_ERROR_STOP=1 -f docs/v2-phase06/rollback-0027.sql
-- The file opens and commits its own transaction (fresh-context review MINOR-2): a failure anywhere changes nothing.
-- Effect: exact 0026 catalog (objects, constraint, table comment, journal length 27). It REFUSES (and changes nothing)
-- when a fixture edition outside September exists: the 0026 CHECK it restores would not hold for it.
-- Identity (review R-13): 0027 is identified by its journal created_at AND its journal hash, which must equal the
-- SHA-256 of the reviewed src/server/db/migrations/0027_v2_calendar_learning_days.sql (literal below; a unit test keeps
-- it equal to the file). A database that applied another 0027 file is refused.
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = current_user AND (rolsuper OR rolbypassrls)) THEN
    RAISE EXCEPTION 'run as the non-superuser, non-BYPASSRLS migrator role';
  END IF;
  IF pg_catalog.to_regprocedure('teka_v2.calendar_day_refusal(jsonb,date)') IS NULL
     OR EXISTS (SELECT 1 FROM pg_catalog.pg_constraint WHERE conrelid = 'teka_v2_pilot.lesson_edition'::regclass AND conname = 'lesson_edition_pilot_window')
     OR (SELECT count(*) FROM drizzle.__drizzle_migrations WHERE created_at = 1797100000000) <> 1
     OR (SELECT max(created_at) FROM drizzle.__drizzle_migrations) <> 1797100000000 THEN
    RAISE EXCEPTION 'this database is not exactly at migration 0027';
  END IF;
  IF EXISTS (SELECT 1 FROM teka_v2_pilot.lesson_edition WHERE content_origin <> 'canonical' AND extract(month from assignment_date) <> 9) THEN
    RAISE EXCEPTION 'refused: fixture editions outside September exist; the 0026 CHECK could not be restored';
  END IF;
  IF (SELECT hash FROM drizzle.__drizzle_migrations WHERE created_at = 1797100000000)
     IS DISTINCT FROM '64ca9e8ff458393ca848a2b31dd2cb322782c655e47350e411cd4cab63f35eda' THEN
    RAISE EXCEPTION 'refused: the recorded 0027 is not the reviewed 0027 file (journal hash differs)';
  END IF;
END
$$;
DROP TRIGGER lesson_edition_learning_day ON teka_v2_pilot.lesson_edition;
DROP TRIGGER daily_assignment_learning_day ON teka_v2.daily_assignment;
DROP FUNCTION teka_v2_pilot.edition_learning_day();
DROP FUNCTION teka_v2.assignment_learning_day();
DROP FUNCTION teka_v2.calendar_day_refusal(jsonb, date);
-- The 0026 definition, validated against every stored row (fails on a non-September fixture edition).
ALTER TABLE teka_v2_pilot.lesson_edition ADD CONSTRAINT lesson_edition_pilot_window CHECK (content_origin = 'canonical' or extract(month from assignment_date) = 9);
COMMENT ON TABLE teka_v2_pilot.lesson_edition IS 'Immutable fixture lesson editorial versions; one route (calendar profile version, grade, September date, slot) per lesson_key.';
DELETE FROM drizzle.__drizzle_migrations WHERE created_at = 1797100000000;
COMMIT;
