-- TEKA V2 Phase 10-A forward migration 0033 (hand-written; the two ALTER statements are the drizzle-kit DDL of
-- src/server/db/schema/v2-release.ts v2ReleasePilotProgramme, with IF EXISTS). PREPARED AND TESTED ON DISPOSABLE LOCAL
-- DATABASES ONLY. Production application needs a separate, explicit owner authorization. Design, tests and rollback:
-- docs/v2-phase10a/PROGRAMME-EXTENSION.md (down script docs/v2-phase10a/rollback-0033.sql).
--
-- WHY: 0032 bounded the pilot programme window to 62 days (the first pilot used 2026-09-01 … 2026-09-11). The household
-- must keep learning as the monthly packages (rest of September, then October … the end of the school year) are
-- published, without a new release for each package. The window must therefore be able to cover the whole 2026-2027
-- school year (2026-09-01 … 2027-07-02 = 304 days).
--
-- WHAT IT CHANGES (nothing else; no row is written; idempotent):
--   teka_v2_release.pilot_programme.pilot_programme_window_check: same name, same first <= last rule, bound 62 -> 366
--   days. Only a relaxation: every row valid under 0032 is valid under 0033 (checked below before the swap). Grants,
--   the singleton rule, the other checks and every household, enrollment, attempt and history row are unchanged.
--   The lock (ACCESS EXCLUSIVE on this one-row table) lasts the few statements of the migration transaction; lock_timeout
--   makes a busy table fail the migration cleanly (whole transaction rolled back) instead of queuing family reads.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM teka_v2_release.pilot_programme
              WHERE NOT (first_lesson_date <= last_lesson_date AND last_lesson_date - first_lesson_date <= 366)) THEN
    RAISE EXCEPTION 'teka_v2_release.pilot_programme holds a row outside the reviewed window rule';
  END IF;
END
$$;
--> statement-breakpoint
ALTER TABLE "teka_v2_release"."pilot_programme" DROP CONSTRAINT IF EXISTS "pilot_programme_window_check";
--> statement-breakpoint
ALTER TABLE "teka_v2_release"."pilot_programme" ADD CONSTRAINT "pilot_programme_window_check" CHECK ("teka_v2_release"."pilot_programme"."first_lesson_date" <= "teka_v2_release"."pilot_programme"."last_lesson_date" and "teka_v2_release"."pilot_programme"."last_lesson_date" - "teka_v2_release"."pilot_programme"."first_lesson_date" <= 366);
--> statement-breakpoint
-- The exact reviewed result: the 0032 columns and constraint names unchanged, and the window rule bounded at 366 days.
DO $$
BEGIN
  IF (SELECT pg_catalog.string_agg(a.attname::text || ':' || pg_catalog.format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text, ',' ORDER BY a.attnum)
        FROM pg_catalog.pg_attribute a
       WHERE a.attrelid = 'teka_v2_release.pilot_programme'::regclass AND a.attnum > 0 AND NOT a.attisdropped)
     IS DISTINCT FROM 'id:smallint:true,first_lesson_date:date:true,last_lesson_date:date:true,starts_on:date:true,recorded_by:text:true,reference:text:true,recorded_at:timestamp with time zone:true'
     OR (SELECT count(*) FROM pg_catalog.pg_constraint c WHERE c.conrelid = 'teka_v2_release.pilot_programme'::regclass AND c.contype = 'c'
          AND c.conname IN ('pilot_programme_singleton', 'pilot_programme_window_check', 'pilot_programme_by_check', 'pilot_programme_reference_check')) <> 4
     OR (SELECT pg_catalog.pg_get_constraintdef(c.oid) FROM pg_catalog.pg_constraint c
          WHERE c.conrelid = 'teka_v2_release.pilot_programme'::regclass AND c.conname = 'pilot_programme_window_check')
        IS DISTINCT FROM 'CHECK (((first_lesson_date <= last_lesson_date) AND ((last_lesson_date - first_lesson_date) <= 366)))' THEN
    RAISE EXCEPTION 'teka_v2_release.pilot_programme does not have the reviewed 0033 shape';
  END IF;
END
$$;
--> statement-breakpoint
-- Review 10-A finding 8: the lock timeout of this migration does not carry over to later statements of the same batch.
SET LOCAL lock_timeout = DEFAULT;
