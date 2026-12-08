-- TEKA V2 Phase 07-B.1 forward migration 0028 (hand-written). PREPARED AND REHEARSED ON DISPOSABLE LOCAL DATABASES ONLY.
-- Production application needs a separate, explicit owner authorization. Design, rehearsal and rollback record:
-- docs/v2-phase07b1/enrollment/README.md (debts TD-3 and TD-6 of docs/v2-phase07b/ARCHITECTURE-AND-DEBT.md).
--
-- WHAT IT ADDS (nothing else changes):
--   1. teka_v2_pilot.edition_resumable(uuid) -> boolean  (TD-3)
--      The family view needs ONE fact it cannot read today: whether an in-progress run on an edition that is no longer
--      the visible one may still be resumed. The rule is exactly the 0025 attempt guard's (attempt_guard): resumable
--      when the edition is the visible edition of its route, or when its terminal event is 'withdrawn' / 'superseded'
--      with resume_policy 'resume_allowed'; otherwise not (a closed edition only accepts « end as-is »).
--      SECURITY DEFINER (owner teka_migrator) because edition_event is staff-only (0025 edition_event_staff_read). It
--      returns a single boolean and nothing else: no event row, no reason, no actor, no policy text, no date, no other
--      edition id. NULL when the family gate (teka_v2_pilot.family_open(false)) is closed, i.e. on any database class
--      or toggle state where no family read is open. An unknown id reads as false. teka_app may EXECUTE it; nobody
--      else (no PUBLIC, teka_editor or teka_authz). No family read of edition_event is added.
--      Residual exposure (recorded for review): an adult who knows an edition id learns whether that edition can still
--      be resumed. Edition ids are random UUIDs that a family only learns for editions it may already read (visible
--      editions of its children's routes and editions its children have runs on); an edition is editorial content,
--      not household data.
--   2. Policy lesson_edition_family_history ON teka_v2_pilot.lesson_edition (SELECT, teka_app)  (TD-6)
--      The fixture twin of the 0026 canonical policy lesson_edition_release_history: on a fictional_fixture database,
--      with the family read gate open, an edition one of the adult's readable children has an attempt on stays
--      readable after a class change (history). family_open(false) is true only on a fictional_fixture or canonical
--      database with the family gate open; NOT canonical_db() keeps it to fixture databases. (The policy calls these
--      functions, never public.teka_database_purpose_class() directly: a direct reference would make that helper
--      undroppable, which the purpose tests rely on.) The attempt subquery runs under lesson_attempt's own FORCE RLS
--      (teka_rls_can_read_child: owner or granted caregiver of an active household). Canonical databases keep exactly
--      the 0026 policies (this one is false there).
--
-- WHAT IT KEEPS: every table, column, constraint, trigger, grant and policy of 0024-0027; the readiness marker
-- ('0023_production_purpose'); the V1 schema (public.child_enrollment and its PS / GS check are NOT changed: the V2
-- class stays in the teka_v2.child_grade_enrollment sidecar, see the README § TD-1).
-- Rollback: forward only by policy (docs/v2-phase05c/PRODUCTION-RUNBOOK.md § 4). The emergency down script
-- docs/v2-phase07b1/enrollment/rollback-0028.sql drops the two objects above; it was rehearsed on a disposable clone.

-- 0. Preconditions ---------------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = current_user AND (rolsuper OR rolbypassrls)) THEN
    RAISE EXCEPTION 'migrations must run as the non-superuser, non-BYPASSRLS migrator role';
  END IF;
  IF pg_catalog.to_regprocedure('teka_v2.calendar_day_refusal(jsonb,date)') IS NULL
     OR pg_catalog.to_regclass('teka_v2_pilot.edition_event') IS NULL OR pg_catalog.to_regclass('teka_v2_pilot.lesson_attempt') IS NULL
     OR pg_catalog.to_regprocedure('teka_v2_pilot.family_open(boolean)') IS NULL
     OR pg_catalog.to_regprocedure('teka_v2_pilot.edition_resumable(uuid)') IS NOT NULL THEN
    RAISE EXCEPTION 'migration 0028 applies on top of 0027 exactly once';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_policies WHERE schemaname = 'teka_v2_pilot' AND tablename = 'lesson_edition' AND policyname = 'lesson_edition_family_history') THEN
    RAISE EXCEPTION 'migration 0028 applies on top of 0027 exactly once';
  END IF;
  IF public.teka_schema_release() IS DISTINCT FROM '0023_production_purpose' THEN
    RAISE EXCEPTION 'migration 0028 expects the 0023 readiness marker (unchanged by 0024-0027)';
  END IF;
END
$$;
--> statement-breakpoint

-- 1. The resumable flag (TD-3) ----------------------------------------------------------------------
CREATE FUNCTION teka_v2_pilot.edition_resumable(p_edition uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT CASE
    WHEN NOT teka_v2_pilot.family_open(false) THEN NULL
    WHEN p_edition IS NULL THEN false
    WHEN EXISTS (SELECT 1 FROM teka_v2_pilot.visible_edition v WHERE v.edition_id = p_edition) THEN true
    ELSE coalesce((SELECT x.kind IN ('withdrawn', 'superseded') AND x.resume_policy IS NOT DISTINCT FROM 'resume_allowed'
                     FROM teka_v2_pilot.edition_event x WHERE x.edition_id = p_edition ORDER BY x.seq DESC LIMIT 1), false)
  END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION teka_v2_pilot.edition_resumable(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION teka_v2_pilot.edition_resumable(uuid) TO teka_app;
--> statement-breakpoint
COMMENT ON FUNCTION teka_v2_pilot.edition_resumable(uuid) IS 'Whether an in-progress run on this edition may continue (visible, or terminal event with resume_policy resume_allowed); the 0025 attempt guard rule. One boolean; NULL while the family gate is closed (0028).';
--> statement-breakpoint

-- 2. History after a class change on fixture databases (TD-6) ---------------------------------------
CREATE POLICY lesson_edition_family_history ON teka_v2_pilot.lesson_edition FOR SELECT TO teka_app
  USING ((SELECT teka_v2_pilot.family_open(false)) AND NOT (SELECT teka_v2_release.canonical_db())
    AND EXISTS (SELECT 1 FROM teka_v2_pilot.lesson_attempt a WHERE a.edition_id = lesson_edition.id));
--> statement-breakpoint

-- 3. Self-check: the authority model is exactly as reviewed, or the whole migration fails. ----------
DO $$
DECLARE
  bad int;
BEGIN
  SELECT count(*) INTO bad
    FROM pg_catalog.pg_proc p
   WHERE p.oid = 'teka_v2_pilot.edition_resumable(uuid)'::pg_catalog.regprocedure
     AND (pg_catalog.pg_get_userbyid(p.proowner) <> current_user OR NOT p.prosecdef OR p.provolatile <> 's'
          OR p.proconfig IS NULL OR NOT ('search_path=pg_catalog, pg_temp' = ANY (p.proconfig))
          OR p.prorettype <> 'boolean'::pg_catalog.regtype
          OR pg_catalog.has_function_privilege('public', p.oid, 'EXECUTE')
          OR pg_catalog.has_function_privilege('teka_editor', p.oid, 'EXECUTE') OR pg_catalog.has_function_privilege('teka_authz', p.oid, 'EXECUTE')
          OR NOT pg_catalog.has_function_privilege('teka_app', p.oid, 'EXECUTE'));
  IF bad <> 0 THEN
    RAISE EXCEPTION 'migration 0028 function check failed';
  END IF;
  -- teka_v2_pilot now holds 15 functions (13 of 0025, edition_learning_day of 0027, this one) and 6 SECURITY DEFINER ones (4 trigger
  -- functions of 0025, edition_learning_day of 0027, edition_resumable). Table grants are untouched.
  IF (SELECT count(*) FROM pg_catalog.pg_proc p WHERE p.pronamespace = 'teka_v2_pilot'::pg_catalog.regnamespace) <> 15
     OR (SELECT count(*) FROM pg_catalog.pg_proc p WHERE p.pronamespace = 'teka_v2_pilot'::pg_catalog.regnamespace AND p.prosecdef) <> 6 THEN
    RAISE EXCEPTION 'migration 0028 teka_v2_pilot function inventory check failed';
  END IF;
  IF pg_catalog.has_any_column_privilege('teka_app', 'teka_v2_pilot.edition_event', 'UPDATE')
     OR (SELECT count(*) FROM pg_catalog.pg_policies WHERE schemaname = 'teka_v2_pilot' AND tablename = 'edition_event') <> 2 THEN
    RAISE EXCEPTION 'migration 0028 must not widen edition_event';
  END IF;
END
$$;
