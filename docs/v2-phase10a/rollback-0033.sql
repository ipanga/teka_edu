-- TEKA V2 Phase 10-A: down script for migration 0033 (pilot programme window up to one school year). Run as teka_migrator.
-- Restores exactly the 0032 window rule (62 days) and removes the 0033 journal row. No row is written or deleted.
-- An application build of 09-A (91922b75) or 10-A runs on 0032 and 0033 alike, so this can run before or after an
-- application rollback.
-- Guards: non-superuser, non-BYPASSRLS migrator; database EXACTLY at 0033 and the recorded 0033 is the reviewed file
-- (journal hash literal = SHA-256 of 0033, kept equal by tests/unit/production-db.test.ts V2_PROGRAMME_SCHOOL_YEAR_MIGRATION);
-- the programme row (if any) satisfies the 0032 rule. A recorded window longer than 62 days is never cut silently: it is
-- refused; the operator first records a window the 0032 rule accepts (pilot-programme record, switches off) or removes
-- the row, deliberately.
BEGIN;
SET LOCAL lock_timeout = '5s';
LOCK TABLE teka_v2_release.pilot_programme IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = current_user AND (rolsuper OR rolbypassrls)) THEN
    RAISE EXCEPTION 'run as the non-superuser, non-BYPASSRLS migrator role';
  END IF;
  IF (SELECT count(*) FROM drizzle.__drizzle_migrations WHERE created_at = 1797700000000) <> 1
     OR (SELECT max(created_at) FROM drizzle.__drizzle_migrations) <> 1797700000000 THEN
    RAISE EXCEPTION 'this database is not exactly at migration 0033';
  END IF;
  IF (SELECT hash FROM drizzle.__drizzle_migrations WHERE created_at = 1797700000000)
     IS DISTINCT FROM '6f4d7da2488aac57a91ac080c7732a6466baa4d049e8f8349c5f00ef47f73f63' THEN
    RAISE EXCEPTION 'refused: the recorded 0033 is not the reviewed 0033 file (journal hash differs)';
  END IF;
  IF EXISTS (SELECT 1 FROM teka_v2_release.pilot_programme WHERE last_lesson_date - first_lesson_date > 62) THEN
    RAISE EXCEPTION 'refused: the programme window is longer than 62 days; record a shorter window or remove the row deliberately first';
  END IF;
END
$$;
ALTER TABLE "teka_v2_release"."pilot_programme" DROP CONSTRAINT "pilot_programme_window_check";
ALTER TABLE "teka_v2_release"."pilot_programme" ADD CONSTRAINT "pilot_programme_window_check" CHECK ("teka_v2_release"."pilot_programme"."first_lesson_date" <= "teka_v2_release"."pilot_programme"."last_lesson_date" and "teka_v2_release"."pilot_programme"."last_lesson_date" - "teka_v2_release"."pilot_programme"."first_lesson_date" <= 62);
DELETE FROM drizzle.__drizzle_migrations WHERE created_at = 1797700000000;
COMMIT;
