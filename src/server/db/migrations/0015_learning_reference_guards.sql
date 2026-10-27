-- Phase 3C.3 reviewed migration 0015 (hand-written, FORWARD ONLY; migrations 0011/0012 are
-- applied and frozen): C3-R41-PRIVATE-CONSTRAINT-ORDER for the learning tables of 3C.2.
-- Applied by scripts/db/migrate.ts as teka_migrator inside the single migrator transaction.
--
-- Finding (Root, actual restricted SQL as teka_app): an adult who may record child A but has
-- no grant on child B inserted an activity_event for A naming B's session. The row passed
-- the INSERT policy (it is A's row), then the partial UNIQUE (session_id, activity_index)
-- answered 23505 when B's slot was already done and the composite foreign key answered
-- 23503 otherwise: a metadata oracle on a hidden child (no row was ever written; the HTTP
-- API already answered 404).
--
-- PostgreSQL evaluates an INSERT in this order: column privileges, BEFORE triggers, the
-- WITH CHECK policies, CHECK constraints, unique indexes, then the AFTER triggers (foreign
-- keys, definer re-validation). The fix moves every PRIVATE reference check in front of the
-- keys: the existing INSERT policy of each table (same name, same record predicate) now also
-- requires its reference to be a row of EXACTLY this row's scope:
--   - learning_session -> its enrollment (household, child, level, academic year);
--   - session_day_binding -> its session (household, child);
--   - activity_event -> its session (household, child, pinned lesson revision).
-- Any other reference is refused 42501, whatever the hidden row's state. The checks are
-- reviewed teka_rls_* helpers (as the 3B invitation "matches" helpers): definer, owned by
-- teka_authz, answering only for a child the CURRENT context adult may read, so a helper is
-- never an oracle itself; the policies still read no table directly (no recursion). The
-- composite foreign keys and unique keys are unchanged and remain the backstops (proved with
-- privileged fixture DML).
--
-- Selectable private ids: the runtime role could name the primary key of a new session or
-- event, and a primary-key collision is decided after the policies. Its INSERT privilege now
-- excludes "id" (gen_random_uuid() always issues it; the service reads it back with
-- RETURNING), as for observations (0014). Existing rows are untouched.

-- 0. Preconditions --------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_roles
    WHERE rolname = 'teka_authz' AND NOT rolcanlogin AND NOT rolsuper AND NOT rolbypassrls
      AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolreplication AND NOT rolinherit
  ) THEN
    RAISE EXCEPTION 'role teka_authz is missing or has unexpected attributes';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = current_user AND (rolsuper OR rolbypassrls)) THEN
    RAISE EXCEPTION 'migrations must run as the non-superuser, non-BYPASSRLS migrator role';
  END IF;
  IF pg_catalog.pg_has_role('teka_app', 'teka_authz', 'MEMBER') OR pg_catalog.pg_has_role('teka_app', 'teka_migrator', 'MEMBER') THEN
    RAISE EXCEPTION 'teka_app must not be a member of teka_authz or teka_migrator';
  END IF;
END
$$;
--> statement-breakpoint

-- Temporary: teka_authz needs CREATE on the schema to receive function ownership. Revoked
-- again at the end of this migration.
GRANT USAGE, CREATE ON SCHEMA public TO teka_authz;
--> statement-breakpoint

-- 1. Reference helpers ----------------------------------------------------------------------
CREATE FUNCTION public.teka_rls_learning_enrollment_ref(eid uuid, hid uuid, cid uuid, lvl text, yr text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT public.teka_rls_can_read_child(hid, cid) AND EXISTS (
    SELECT 1 FROM public.child_enrollment e
     WHERE e.id = eid AND e.household_id = hid AND e.child_id = cid AND e.level = lvl AND e.academic_year_id = yr)
$$;
--> statement-breakpoint
-- rev NULL: any revision (a day binding names no revision); otherwise the session's pinned one.
CREATE FUNCTION public.teka_rls_learning_session_ref(sid uuid, hid uuid, cid uuid, rev uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT public.teka_rls_can_read_child(hid, cid) AND EXISTS (
    SELECT 1 FROM public.learning_session s
     WHERE s.id = sid AND s.household_id = hid AND s.child_id = cid AND (rev IS NULL OR s.planned_lesson_revision_id = rev))
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.teka_rls_learning_enrollment_ref(uuid, uuid, uuid, text, text), public.teka_rls_learning_session_ref(uuid, uuid, uuid, uuid) FROM PUBLIC;
--> statement-breakpoint
-- Granted by the creator BEFORE the ownership transfer (as in 0012).
GRANT EXECUTE ON FUNCTION public.teka_rls_learning_enrollment_ref(uuid, uuid, uuid, text, text), public.teka_rls_learning_session_ref(uuid, uuid, uuid, uuid) TO teka_app;
--> statement-breakpoint
ALTER FUNCTION public.teka_rls_learning_enrollment_ref(uuid, uuid, uuid, text, text) OWNER TO teka_authz;
--> statement-breakpoint
ALTER FUNCTION public.teka_rls_learning_session_ref(uuid, uuid, uuid, uuid) OWNER TO teka_authz;
--> statement-breakpoint

-- 2. The existing INSERT policies, extended (forward ALTER; same names, same predicates) ----
ALTER POLICY learning_session_record_insert ON public.learning_session
  WITH CHECK (public.teka_rls_can_record_child(household_id, child_id) AND created_by_user_id = public.teka_ctx_user()
    AND public.teka_rls_learning_enrollment_ref(enrollment_id, household_id, child_id, level, academic_year_id));
--> statement-breakpoint
ALTER POLICY session_day_binding_record_insert ON public.session_day_binding
  WITH CHECK (public.teka_rls_can_record_child(household_id, child_id)
    AND public.teka_rls_learning_session_ref(session_id, household_id, child_id, NULL));
--> statement-breakpoint
ALTER POLICY activity_event_record_insert ON public.activity_event
  WITH CHECK (public.teka_rls_can_record_child(household_id, child_id) AND recorded_by_user_id = public.teka_ctx_user()
    AND public.teka_rls_learning_session_ref(session_id, household_id, child_id, planned_lesson_revision_id));
--> statement-breakpoint

-- 3. Server-issued ids: INSERT on every column EXCEPT id ------------------------------------
REVOKE INSERT ON public.learning_session FROM teka_app;
--> statement-breakpoint
GRANT INSERT (household_id, child_id, enrollment_id, level, academic_year_id, planned_lesson_revision_id, planned_date, content_origin, started_on,
  used_instead_of_date, status, version, activity_count, closed_local_date, self_reported_minutes, created_by_user_id, created_at, updated_at)
  ON public.learning_session TO teka_app;
--> statement-breakpoint
REVOKE INSERT ON public.activity_event FROM teka_app;
--> statement-breakpoint
GRANT INSERT (household_id, child_id, session_id, planned_lesson_revision_id, kind, activity_index, source_lesson_revision_id, source_activity_index,
  actual_local_date, ingested_at, recorded_by_user_id, idempotency_key)
  ON public.activity_event TO teka_app;
--> statement-breakpoint

-- 4. Close the temporary schema privilege and self-check ------------------------------------
REVOKE CREATE ON SCHEMA public FROM teka_authz;
--> statement-breakpoint
DO $$
DECLARE
  bad int;
BEGIN
  SELECT count(*) INTO bad
  FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.prosecdef
    AND (pg_catalog.pg_get_userbyid(p.proowner) <> 'teka_authz'
         OR p.proconfig IS NULL OR NOT ('search_path=pg_catalog, pg_temp' = ANY (p.proconfig))
         OR pg_catalog.has_function_privilege('public', p.oid, 'EXECUTE'));
  IF bad <> 0 THEN
    RAISE EXCEPTION 'SECURITY DEFINER inventory check failed (% function(s))', bad;
  END IF;
  IF pg_catalog.has_schema_privilege('teka_authz', 'public', 'CREATE') THEN
    RAISE EXCEPTION 'teka_authz must not keep CREATE on schema public';
  END IF;
  -- Every INSERT policy of the four private learning tables calls its reference helper.
  SELECT count(*) INTO bad FROM pg_catalog.pg_policies
   WHERE schemaname = 'public' AND cmd = 'INSERT' AND roles = '{teka_app}'
     AND tablename IN ('learning_session', 'session_day_binding', 'activity_event', 'observation')
     AND with_check !~ 'teka_rls_(learning_enrollment|learning_session|observation_session)_ref';
  IF bad <> 0 THEN
    RAISE EXCEPTION 'a learning INSERT policy lacks its reference check (% policy(ies))', bad;
  END IF;
  IF pg_catalog.has_column_privilege('teka_app', 'public.learning_session', 'id', 'INSERT')
     OR pg_catalog.has_column_privilege('teka_app', 'public.activity_event', 'id', 'INSERT')
     OR pg_catalog.has_column_privilege('teka_app', 'public.observation', 'id', 'INSERT') THEN
    RAISE EXCEPTION 'the runtime role must not name a private record id';
  END IF;
  IF NOT pg_catalog.has_column_privilege('teka_app', 'public.learning_session', 'child_id', 'INSERT')
     OR NOT pg_catalog.has_column_privilege('teka_app', 'public.activity_event', 'session_id', 'INSERT')
     OR NOT pg_catalog.has_table_privilege('teka_app', 'public.session_day_binding', 'INSERT') THEN
    RAISE EXCEPTION 'the runtime role keeps its learning INSERT privileges';
  END IF;
  IF pg_catalog.has_any_column_privilege('teka_app', 'public.session_day_binding', 'UPDATE')
     OR pg_catalog.has_any_column_privilege('teka_app', 'public.activity_event', 'UPDATE')
     OR pg_catalog.has_table_privilege('teka_app', 'public.activity_event', 'DELETE')
     OR pg_catalog.has_table_privilege('teka_app', 'public.session_day_binding', 'DELETE')
     OR pg_catalog.has_table_privilege('teka_app', 'public.learning_session', 'DELETE') THEN
    RAISE EXCEPTION 'learning bindings and events are append-only for the runtime role';
  END IF;
END
$$;
