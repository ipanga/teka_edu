-- TEKA V2 Phase 09-A forward migration 0032 (hand-written; the CREATE TABLE is the drizzle-kit DDL of
-- src/server/db/schema/v2-release.ts v2ReleasePilotProgramme with IF NOT EXISTS). PREPARED AND TESTED ON DISPOSABLE LOCAL
-- DATABASES ONLY. Production application needs a separate, explicit owner authorization. Design, tests and rollback:
-- docs/v2-phase09a/PILOT-ACCESS.md (down script docs/v2-phase09a/rollback-0032.sql).
--
-- WHY: the first family pilot uses the lessons of 2026-09-01 … 2026-09-11 but starts in December. Until now an invited
-- household saw only the real calendar (today's lessons in the daily plan, earlier days in the library), so the pilot
-- lessons could not be followed, recorded or resumed as a programme.
--
-- WHAT IT ADDS (nothing else changes; additive; idempotent):
--   teka_v2_release.pilot_programme: ONE optional row (id 1): the window of lesson dates and the civil date on which
--   pilot day 1 starts. No row (the state after migrating) = exactly the previous behaviour. Written only by the
--   operator (migrator); teka_app gets SELECT only. It holds no household or child data (no RLS needed, like
--   runtime_toggle). Every existing gate is unchanged and still applies first: canonical database, release switches,
--   invitation not revoked (pilotClock / household_admitted), visible editions of the child's route, the exact
--   edition_approval required by the 0026 publication guard, RLS. The application (src/server/v2/release/programme.ts)
--   maps a household's pilot day to the N-th eligible lesson date of the window; nothing outside the window and nothing
--   after that date is offered.
CREATE TABLE IF NOT EXISTS "teka_v2_release"."pilot_programme" (
	"id" smallint PRIMARY KEY DEFAULT 1 NOT NULL,
	"first_lesson_date" date NOT NULL,
	"last_lesson_date" date NOT NULL,
	"starts_on" date NOT NULL,
	"recorded_by" text NOT NULL,
	"reference" text NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pilot_programme_singleton" CHECK ("teka_v2_release"."pilot_programme"."id" = 1),
	CONSTRAINT "pilot_programme_window_check" CHECK ("teka_v2_release"."pilot_programme"."first_lesson_date" <= "teka_v2_release"."pilot_programme"."last_lesson_date" and "teka_v2_release"."pilot_programme"."last_lesson_date" - "teka_v2_release"."pilot_programme"."first_lesson_date" <= 62),
	CONSTRAINT "pilot_programme_by_check" CHECK (char_length(btrim("teka_v2_release"."pilot_programme"."recorded_by")) between 1 and 120),
	CONSTRAINT "pilot_programme_reference_check" CHECK (char_length(btrim("teka_v2_release"."pilot_programme"."reference")) between 1 and 300)
);
--> statement-breakpoint
-- IF NOT EXISTS never accepts a different pre-existing table: the exact reviewed shape is required.
DO $$
BEGIN
  IF (SELECT pg_catalog.string_agg(a.attname::text || ':' || pg_catalog.format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text, ',' ORDER BY a.attnum)
        FROM pg_catalog.pg_attribute a
       WHERE a.attrelid = 'teka_v2_release.pilot_programme'::regclass AND a.attnum > 0 AND NOT a.attisdropped)
     IS DISTINCT FROM 'id:smallint:true,first_lesson_date:date:true,last_lesson_date:date:true,starts_on:date:true,recorded_by:text:true,reference:text:true,recorded_at:timestamp with time zone:true'
     OR (SELECT count(*) FROM pg_catalog.pg_constraint c WHERE c.conrelid = 'teka_v2_release.pilot_programme'::regclass
          AND c.conname IN ('pilot_programme_singleton', 'pilot_programme_window_check', 'pilot_programme_by_check', 'pilot_programme_reference_check')) <> 4 THEN
    RAISE EXCEPTION 'teka_v2_release.pilot_programme exists with an unreviewed shape';
  END IF;
END
$$;
--> statement-breakpoint
REVOKE ALL ON teka_v2_release.pilot_programme FROM PUBLIC;
--> statement-breakpoint
GRANT SELECT ON teka_v2_release.pilot_programme TO teka_app;
