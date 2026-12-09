-- TEKA V2 Phase 07-D.1 forward migration 0031 (hand-written; section 1 is the drizzle-kit DDL of
-- src/server/db/schema/v2-pilot.ts v2PilotAttemptNotAssessed, verbatim). PREPARED AND TESTED ON DISPOSABLE LOCAL DATABASES
-- ONLY. Production application needs a separate, explicit owner authorization. Design, rehearsal and rollback record:
-- docs/v2-phase07d1/player/README.md and ROLLBACK.md (debt TD-32 of docs/v2-phase07d/DEBT-REGISTER.md).
--
-- WHY: Phase 07-D stored « Passer sans évaluer » (an activity passed WITHOUT a result because its instruction sound could
-- not be heard) inside lesson_attempt.progress (progress.notAssessed, snapshot.transition 'skip'). The 07-C reader parses
-- progress strictly, so after an application rollback every such run answered HTTP 500. From 07-D.1 on, progress keeps
-- EXACTLY the 07-C shape (a skip is written as the stage move it causes, transition 'advance', no extra key) and the
-- not-assessed fact lives in this side table, which the 07-C code never reads.
--
-- WHAT IT ADDS (nothing else changes):
--   1. Table teka_v2_pilot.attempt_not_assessed (household zone, ENABLE + FORCE RLS): one row per activity passed
--      without a result: (attempt, activity index, activity key, the run sequence and attempt revision of the skip,
--      reason 'audio_unavailable', recording adult). Insert-only (UPDATE and TRUNCATE refused by triggers; no DELETE
--      grant, no DELETE policy; rows go only with their attempt, through the child-deletion cascade).
--   2. Guard teka_v2_pilot.not_assessed_guard() (SECURITY INVOKER trigger: it reads the attempt and its edition under the
--      inserting adult's own row-level security): a row is accepted only for the attempt's CURRENT revision written by
--      the same adult, i.e. the attempt's progress says it has just moved past that activity (cursor = index + 1,
--      snapshot.sequence = sequence, transition 'advance', lastResult null, no 07-D key), the attempt is not ended, and
--      the activity at that index of the attempt's edition has that key and is a JUDGED kind (never guided_practice).
--      A not-assessed row can therefore never be forged for another run, revision or activity.
--   3. Policies on the new table, the attempt_event model (0025 + 0026): context required and pilot gate (restrictive),
--      canonical household admission (restrictive), readers of the child read, recorders of the child insert as
--      themselves. Column INSERT and SELECT for teka_app; nothing for teka_editor / teka_authz / PUBLIC.
--   4. Rollback preflight aggregate teka_v2_pilot.rollback_compat_counts() (SECURITY DEFINER, owner teka_migrator,
--      EXECUTE for nobody else): COUNTS ONLY (no id, no household, no content) of the runs the 07-C application could not
--      read (progress not exactly the 07-C strict shape), of runs with not-assessed side rows, and of completed runs in
--      which nothing was assessed. It reads the household zone through two SELECT policies TO teka_migrator that are
--      true only while this function runs in the current transaction (teka_v2_pilot.compat_reading(), the 0030
--      teka_superadmin.reading() pattern). teka_app gains no read. Used by scripts/v2/rollback-preflight.ts.
--
-- WHAT IT KEEPS: every table, column, constraint, trigger, grant and policy of 0024-0030 (lesson_attempt and
-- attempt_event are not altered; no stored run is read by a migration step, rewritten or deleted); the readiness marker
-- ('0023_production_purpose'); the schema set (no new schema: the production DB tools' reviewed set is unchanged).
-- Rollback: forward only by policy; the guarded emergency down script docs/v2-phase07d1/player/rollback-0031.sql drops
-- exactly the objects above and REFUSES while any not-assessed row exists (it never discards a learning record).

-- 0. Preconditions ---------------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = current_user AND (rolsuper OR rolbypassrls)) THEN
    RAISE EXCEPTION 'migrations must run as the non-superuser, non-BYPASSRLS migrator role';
  END IF;
  IF pg_catalog.to_regclass('teka_v2_pilot.attempt_not_assessed') IS NOT NULL
     OR pg_catalog.to_regprocedure('teka_v2_pilot.rollback_compat_counts()') IS NOT NULL THEN
    RAISE EXCEPTION 'migration 0031 applies exactly once';
  END IF;
  IF pg_catalog.to_regnamespace('teka_superadmin') IS NULL OR pg_catalog.to_regclass('teka_v2_pilot.lesson_attempt') IS NULL
     OR pg_catalog.to_regprocedure('teka_v2_release.canonical_db()') IS NULL
     OR pg_catalog.to_regprocedure('teka_v2_release.household_admitted(uuid)') IS NULL THEN
    RAISE EXCEPTION 'migration 0031 applies on top of 0030';
  END IF;
  IF public.teka_schema_release() IS DISTINCT FROM '0023_production_purpose' THEN
    RAISE EXCEPTION 'migration 0031 expects the 0023 readiness marker (unchanged by 0024-0030)';
  END IF;
END
$$;
--> statement-breakpoint

-- 1. The side table (drizzle-kit DDL) ---------------------------------------------------------------
CREATE TABLE "teka_v2_pilot"."attempt_not_assessed" (
	"attempt_id" uuid NOT NULL,
	"household_id" uuid NOT NULL,
	"child_id" uuid NOT NULL,
	"activity_index" smallint NOT NULL,
	"activity_key" text NOT NULL,
	"sequence" integer NOT NULL,
	"revision" integer NOT NULL,
	"reason" text NOT NULL,
	"recorded_by_user_id" uuid NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "attempt_not_assessed_pkey" PRIMARY KEY("attempt_id","activity_index"),
	CONSTRAINT "attempt_not_assessed_revision_key" UNIQUE("attempt_id","revision"),
	CONSTRAINT "attempt_not_assessed_index_check" CHECK ("teka_v2_pilot"."attempt_not_assessed"."activity_index" between 0 and 31),
	CONSTRAINT "attempt_not_assessed_key_format" CHECK ("teka_v2_pilot"."attempt_not_assessed"."activity_key" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length("teka_v2_pilot"."attempt_not_assessed"."activity_key") <= 32),
	CONSTRAINT "attempt_not_assessed_sequence_check" CHECK ("teka_v2_pilot"."attempt_not_assessed"."sequence" between 1 and 100000),
	CONSTRAINT "attempt_not_assessed_revision_check" CHECK ("teka_v2_pilot"."attempt_not_assessed"."revision" between 2 and 100000),
	CONSTRAINT "attempt_not_assessed_reason_check" CHECK ("teka_v2_pilot"."attempt_not_assessed"."reason" in ('audio_unavailable'))
);
--> statement-breakpoint
ALTER TABLE "teka_v2_pilot"."attempt_not_assessed" ADD CONSTRAINT "attempt_not_assessed_attempt_fk" FOREIGN KEY ("attempt_id","household_id","child_id") REFERENCES "teka_v2_pilot"."lesson_attempt"("id","household_id","child_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "attempt_not_assessed_household_child_idx" ON "teka_v2_pilot"."attempt_not_assessed" USING btree ("household_id","child_id");
--> statement-breakpoint
COMMENT ON TABLE teka_v2_pilot.attempt_not_assessed IS 'Household zone (FORCE RLS): activities of a run passed without a result (instruction sound unavailable), one insert-only row per activity, bound to the attempt revision that recorded it (0031, TD-32).';
--> statement-breakpoint

-- 2. Guard (SECURITY INVOKER: reads the attempt and its edition under the inserting adult's own policies) ---------
CREATE FUNCTION teka_v2_pilot.not_assessed_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  r record;
  act jsonb;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'teka_v2_pilot.attempt_not_assessed rows are immutable (%)', TG_OP USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_pilot_immutable_row';
  END IF;
  SELECT a.revision, a.cursor, a.state, a.progress, a.last_updated_by_user_id, e.content
    INTO r
    FROM teka_v2_pilot.lesson_attempt a
    JOIN teka_v2_pilot.lesson_edition e ON e.id = a.edition_id
   WHERE a.id = NEW.attempt_id AND a.household_id = NEW.household_id AND a.child_id = NEW.child_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'a not-assessed row needs its readable attempt and edition' USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_pilot_not_assessed_mismatch';
  END IF;
  act := r.content->'activities'->(NEW.activity_index::int);
  IF r.revision IS DISTINCT FROM NEW.revision OR r.cursor IS DISTINCT FROM NEW.activity_index + 1 OR r.state = 'ended'
     OR r.last_updated_by_user_id IS DISTINCT FROM NEW.recorded_by_user_id
     OR r.progress->'snapshot'->'sequence' IS DISTINCT FROM pg_catalog.to_jsonb(NEW.sequence)
     OR r.progress->'snapshot'->'transition' IS DISTINCT FROM '"advance"'::jsonb
     OR r.progress->'snapshot'->'lastResult' IS DISTINCT FROM 'null'::jsonb
     OR r.progress ? 'notAssessed'
     OR act IS NULL OR act->>'key' IS DISTINCT FROM NEW.activity_key OR act->>'kind' IS NULL OR act->>'kind' = 'guided_practice' THEN
    RAISE EXCEPTION 'a not-assessed row records the activity the attempt''s current revision just passed' USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_pilot_not_assessed_mismatch';
  END IF;
  NEW.recorded_at := pg_catalog.clock_timestamp();
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER attempt_not_assessed_guard BEFORE INSERT OR UPDATE ON teka_v2_pilot.attempt_not_assessed FOR EACH ROW EXECUTE FUNCTION teka_v2_pilot.not_assessed_guard();
--> statement-breakpoint
CREATE TRIGGER attempt_not_assessed_no_truncate BEFORE TRUNCATE ON teka_v2_pilot.attempt_not_assessed FOR EACH STATEMENT EXECUTE FUNCTION teka_v2_pilot.refuse_change();
--> statement-breakpoint

-- 3. Row-level security and runtime privileges (the attempt_event model) ----------------------------------------
ALTER TABLE teka_v2_pilot.attempt_not_assessed ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE teka_v2_pilot.attempt_not_assessed FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY attempt_not_assessed_ctx_required ON teka_v2_pilot.attempt_not_assessed AS RESTRICTIVE FOR ALL TO teka_app
  USING (public.teka_ctx_user() IS NOT NULL) WITH CHECK (public.teka_ctx_user() IS NOT NULL);
--> statement-breakpoint
CREATE POLICY attempt_not_assessed_pilot_gate ON teka_v2_pilot.attempt_not_assessed AS RESTRICTIVE FOR ALL TO teka_app
  USING ((SELECT teka_v2_pilot.family_open(false))) WITH CHECK ((SELECT teka_v2_pilot.family_open(true)));
--> statement-breakpoint
CREATE POLICY attempt_not_assessed_release_household ON teka_v2_pilot.attempt_not_assessed AS RESTRICTIVE FOR ALL TO teka_app
  USING (NOT teka_v2_release.canonical_db() OR teka_v2_release.household_admitted(household_id))
  WITH CHECK (NOT teka_v2_release.canonical_db() OR teka_v2_release.household_admitted(household_id));
--> statement-breakpoint
CREATE POLICY attempt_not_assessed_read ON teka_v2_pilot.attempt_not_assessed FOR SELECT TO teka_app
  USING (public.teka_rls_can_read_child(household_id, child_id));
--> statement-breakpoint
CREATE POLICY attempt_not_assessed_record_insert ON teka_v2_pilot.attempt_not_assessed FOR INSERT TO teka_app
  WITH CHECK (public.teka_rls_can_record_child(household_id, child_id) AND recorded_by_user_id = public.teka_ctx_user());
--> statement-breakpoint
GRANT SELECT ON teka_v2_pilot.attempt_not_assessed TO teka_app;
--> statement-breakpoint
GRANT INSERT (attempt_id, household_id, child_id, activity_index, activity_key, sequence, revision, reason, recorded_by_user_id)
  ON teka_v2_pilot.attempt_not_assessed TO teka_app;
--> statement-breakpoint

-- 4. Rollback preflight aggregate (counts only) -------------------------------------------------------------------
-- True only while rollback_compat_counts() runs in THIS transaction (the two policies below key off it).
CREATE FUNCTION teka_v2_pilot.compat_reading() RETURNS boolean
LANGUAGE sql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
  SELECT pg_catalog.current_setting('teka_v2_pilot.compat_reading', true) IS NOT DISTINCT FROM pg_catalog.pg_current_xact_id_if_assigned()::text
     AND pg_catalog.pg_current_xact_id_if_assigned() IS NOT NULL
$$;
--> statement-breakpoint
-- The 07-C reader (src/server/v2/pilot/family.ts at v2-phase07c-candidate) accepts a progress document only when it is
-- EXACTLY { schema, run, snapshot { sequence, activityIndex, stage, lastResult, transition } } with transition in
-- (start, answer, advance) or null: anything else is « unreadable by 07-C » here (fail-closed: a shape this check does
-- not recognise counts as unreadable).
CREATE FUNCTION teka_v2_pilot.rollback_compat_counts() RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  out jsonb;
BEGIN
  PERFORM pg_catalog.set_config('teka_v2_pilot.compat_reading', pg_catalog.pg_current_xact_id()::text, true);
  WITH runs AS (
    SELECT a.id, a.state, a.summary,
           NOT coalesce(
             (SELECT pg_catalog.array_agg(k ORDER BY k) FROM pg_catalog.jsonb_object_keys(a.progress) k) IS NOT DISTINCT FROM ARRAY['run', 'schema', 'snapshot']
             AND pg_catalog.jsonb_typeof(a.progress->'snapshot') = 'object'
             AND (SELECT pg_catalog.array_agg(k ORDER BY k)
                    FROM pg_catalog.jsonb_object_keys(CASE WHEN pg_catalog.jsonb_typeof(a.progress->'snapshot') = 'object' THEN a.progress->'snapshot' ELSE '{}'::jsonb END) k)
                 IS NOT DISTINCT FROM ARRAY['activityIndex', 'lastResult', 'sequence', 'stage', 'transition']
             AND coalesce(a.progress->'snapshot'->>'transition', 'null') IN ('start', 'answer', 'advance', 'null')
             AND a.progress->'snapshot'->>'stage' IN ('intro', 'practice', 'solved', 'complete')
             AND coalesce(a.progress->'snapshot'->>'lastResult', 'null') IN ('correct', 'retry', 'invalid', 'null'), false) AS unreadable,
           EXISTS (SELECT 1 FROM teka_v2_pilot.attempt_not_assessed n WHERE n.attempt_id = a.id) AS side
      FROM teka_v2_pilot.lesson_attempt a)
  SELECT pg_catalog.jsonb_build_object(
           'schema', 'teka-v2-rollback-compat/1',
           'runs', count(*),
           'unreadableBy07c', pg_catalog.jsonb_build_object(
             'in_progress', count(*) FILTER (WHERE unreadable AND state = 'in_progress'),
             'completed', count(*) FILTER (WHERE unreadable AND state = 'completed'),
             'ended', count(*) FILTER (WHERE unreadable AND state = 'ended')),
           'runsWithNotAssessedRecords', count(*) FILTER (WHERE side),
           'notAssessedRecords', (SELECT count(*) FROM teka_v2_pilot.attempt_not_assessed),
           'completedNothingAssessed', count(*) FILTER (WHERE state = 'completed'
             AND coalesce((summary->>'activitiesNotAssessed')::int, 0) > 0 AND coalesce((summary->>'activitiesAssessed')::int, 1) = 0))
    INTO out
    FROM runs;
  PERFORM pg_catalog.set_config('teka_v2_pilot.compat_reading', '', true);
  RETURN out;
END;
$$;
--> statement-breakpoint
CREATE POLICY lesson_attempt_compat_aggregate ON teka_v2_pilot.lesson_attempt FOR SELECT TO teka_migrator USING (teka_v2_pilot.compat_reading());
--> statement-breakpoint
CREATE POLICY attempt_not_assessed_compat_aggregate ON teka_v2_pilot.attempt_not_assessed FOR SELECT TO teka_migrator USING (teka_v2_pilot.compat_reading());
--> statement-breakpoint
REVOKE ALL ON FUNCTION teka_v2_pilot.not_assessed_guard(), teka_v2_pilot.compat_reading(), teka_v2_pilot.rollback_compat_counts() FROM PUBLIC;
--> statement-breakpoint
COMMENT ON FUNCTION teka_v2_pilot.rollback_compat_counts() IS 'Counts only: runs the 07-C application could not read, runs with not-assessed records, completed runs with nothing assessed. Migrator only (rollback preflight, 0031).';
--> statement-breakpoint

-- 5. Self-check -------------------------------------------------------------------------------------------------
DO $$
BEGIN
  IF (SELECT count(*) FROM pg_catalog.pg_class c WHERE c.relnamespace = 'teka_v2_pilot'::pg_catalog.regnamespace AND c.relkind = 'r') <> 7
     OR NOT (SELECT c.relrowsecurity AND c.relforcerowsecurity FROM pg_catalog.pg_class c WHERE c.oid = 'teka_v2_pilot.attempt_not_assessed'::pg_catalog.regclass)
     OR pg_catalog.has_table_privilege('teka_app', 'teka_v2_pilot.attempt_not_assessed', 'UPDATE')
     OR pg_catalog.has_any_column_privilege('teka_app', 'teka_v2_pilot.attempt_not_assessed', 'UPDATE')
     OR pg_catalog.has_table_privilege('teka_app', 'teka_v2_pilot.attempt_not_assessed', 'DELETE')
     OR pg_catalog.has_table_privilege('teka_app', 'teka_v2_pilot.attempt_not_assessed', 'TRUNCATE')
     OR pg_catalog.has_any_column_privilege('teka_editor', 'teka_v2_pilot.attempt_not_assessed', 'SELECT')
     OR pg_catalog.has_any_column_privilege('teka_authz', 'teka_v2_pilot.attempt_not_assessed', 'SELECT')
     OR pg_catalog.has_any_column_privilege('public', 'teka_v2_pilot.attempt_not_assessed', 'SELECT') THEN
    RAISE EXCEPTION 'teka_v2_pilot.attempt_not_assessed privilege check failed';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_proc p
              WHERE p.oid IN ('teka_v2_pilot.not_assessed_guard()'::pg_catalog.regprocedure, 'teka_v2_pilot.compat_reading()'::pg_catalog.regprocedure,
                              'teka_v2_pilot.rollback_compat_counts()'::pg_catalog.regprocedure)
                AND (pg_catalog.pg_get_userbyid(p.proowner) <> current_user OR p.proconfig IS NULL OR NOT ('search_path=pg_catalog, pg_temp' = ANY (p.proconfig))
                     OR pg_catalog.has_function_privilege('public', p.oid, 'EXECUTE') OR pg_catalog.has_function_privilege('teka_app', p.oid, 'EXECUTE')
                     OR pg_catalog.has_function_privilege('teka_editor', p.oid, 'EXECUTE') OR pg_catalog.has_function_privilege('teka_authz', p.oid, 'EXECUTE')
                     OR p.prosecdef IS DISTINCT FROM (p.proname = 'rollback_compat_counts'))) THEN
    RAISE EXCEPTION 'teka_v2_pilot 0031 function check failed';
  END IF;
  IF (SELECT count(*) FROM pg_catalog.pg_proc p WHERE p.pronamespace = 'teka_v2_pilot'::pg_catalog.regnamespace) <> 19
     OR public.teka_schema_release() IS DISTINCT FROM '0023_production_purpose' THEN
    RAISE EXCEPTION 'migration 0031 must add exactly its three functions and keep the readiness marker';
  END IF;
END
$$;
