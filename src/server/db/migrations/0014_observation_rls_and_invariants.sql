-- Phase 3C.3 reviewed migration 0014 (hand-written): invariants of the observation table
-- (migration 0013) that the Drizzle schema cannot express, row-level security and grants.
-- Applied by scripts/db/migrate.ts as teka_migrator inside the single migrator transaction.
--
-- - Append-only for EVERY role: no UPDATE, DELETE or TRUNCATE (triggers), and the runtime
--   role has no UPDATE/DELETE/TRUNCATE privilege. A correction is a new row.
-- - Server-stamped: recorded_at is the database clock (BEFORE trigger, row facts only); the
--   runtime role cannot name id (column INSERT privilege excludes it, so gen_random_uuid()
--   always issues it) nor recorded_at. recorded_by_user_id must be the context adult (policy).
-- - Cross-row and private checks run AFTER the row passed the policies, CHECKs and the
--   composite foreign keys (definer trigger as teka_authz, as in 0012), so their order can
--   never reveal another household's facts:
--     household active, child not archived (an archived profile receives no new record,
--     corrections included, until it is restored);
--     observed_on not in the future and at most 14 days back (STATS §1.6, inclusive). This is
--     NOT the session rule of 0012: no enrollment opened_at bound (a parent may record a
--     genuine observation of the window from before joining Teka), no 7-day spacing;
--     a NEW observation (no supersedes link) is for a competency of the level of the child's
--     OPEN enrollment, in the sealed curriculum revision of that enrollment's academic year;
--     a CORRECTION keeps its target's curriculum revision and competency (composite self-FK)
--     and is NOT checked against the current enrollment, so a PS observation can still be
--     corrected after the child moved to GS.
-- - No fork (0013 partial UNIQUE scoped to household, child, revision and competency), no
--   self link (CHECK), no cycle (server-issued ids, a target committed before the
--   transaction, immediate non-deferrable FK, no runtime UPDATE).
-- - C3-R41: the session and correction-target references are refused by the INSERT policy
--   (reviewed teka_rls_* reference helpers, exact scope of a child the caller may read)
--   BEFORE any unique key or foreign key can answer, so the error never depends on a hidden
--   row's state (sections 2b and 4).

-- 0. Preconditions: fail the whole migration if the role model is not as reviewed. ----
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

-- 1. Row-only guard (SECURITY INVOKER: NEW only). --------------------------------------------
CREATE FUNCTION public.teka_observation_stamp() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  -- The real database clock (UTC instant), never a client value.
  NEW.recorded_at := pg_catalog.statement_timestamp();
  RETURN NEW;
END;
$$;
--> statement-breakpoint

-- 2. Cross-row re-validation (definer as teka_authz, AFTER the policies/CHECKs/FKs). --------
CREATE FUNCTION public.teka_observation_after() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  today date := public.teka_learning_today();
  enr record;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.household h WHERE h.id = NEW.household_id AND h.status = 'active') THEN
    RAISE EXCEPTION 'observations need an active household' USING ERRCODE = '23514', CONSTRAINT = 'observation_household_active';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.child_profile c WHERE c.id = NEW.child_id AND c.household_id = NEW.household_id AND c.archived_at IS NULL) THEN
    RAISE EXCEPTION 'an archived child receives no new observation' USING ERRCODE = '23514', CONSTRAINT = 'observation_child_active';
  END IF;
  IF NEW.observed_on > today THEN
    RAISE EXCEPTION 'an observation is not dated in the future' USING ERRCODE = '23514', CONSTRAINT = 'observation_observed_on_future';
  END IF;
  IF NEW.observed_on < today - 14 THEN
    RAISE EXCEPTION 'an observation is recorded at most 14 days later' USING ERRCODE = '23514', CONSTRAINT = 'observation_observed_on_window';
  END IF;
  IF NEW.supersedes_observation_id IS NULL THEN
    SELECT x.level, x.academic_year_id INTO enr FROM public.child_enrollment x
     WHERE x.child_id = NEW.child_id AND x.household_id = NEW.household_id AND x.closed_at IS NULL;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'a new observation needs an open enrollment' USING ERRCODE = '23514', CONSTRAINT = 'observation_enrollment_open';
    END IF;
    IF enr.level IS DISTINCT FROM NEW.competency_level OR NOT EXISTS (
      SELECT 1 FROM public.curriculum_revision r WHERE r.id = NEW.curriculum_revision_id AND r.academic_year_id = enr.academic_year_id AND r.sealed
    ) THEN
      RAISE EXCEPTION 'a new observation is about a competency of the open enrollment level and year' USING ERRCODE = '23514', CONSTRAINT = 'observation_competency_level';
    END IF;
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint

CREATE TRIGGER observation_stamp BEFORE INSERT ON public.observation FOR EACH ROW EXECUTE FUNCTION public.teka_observation_stamp();
--> statement-breakpoint
CREATE TRIGGER observation_after AFTER INSERT ON public.observation FOR EACH ROW EXECUTE FUNCTION public.teka_observation_after();
--> statement-breakpoint
CREATE TRIGGER observation_append_only BEFORE UPDATE OR DELETE ON public.observation FOR EACH ROW EXECUTE FUNCTION public.teka_learning_append_only();
--> statement-breakpoint
CREATE TRIGGER observation_no_truncate BEFORE TRUNCATE ON public.observation FOR EACH STATEMENT EXECUTE FUNCTION public.teka_learning_append_only();
--> statement-breakpoint

-- 2b. Reference helpers of the INSERT policy (C3-R41). They answer only for a child the
-- CURRENT context adult may read (so a helper is never itself an oracle on another child),
-- and only for a row of EXACTLY the given household and child (and level / revision /
-- competency). Arguments are keys of the row being checked, never an adult.
CREATE FUNCTION public.teka_rls_observation_session_ref(sid uuid, hid uuid, cid uuid, lvl text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT public.teka_rls_can_read_child(hid, cid) AND EXISTS (
    SELECT 1 FROM public.learning_session s WHERE s.id = sid AND s.household_id = hid AND s.child_id = cid AND s.level = lvl)
$$;
--> statement-breakpoint
-- A correction target: same household, child, curriculum revision and competency, recorded
-- BEFORE this transaction began (committed history: a row of the same transaction is never a
-- target, so a chain only ever grows from earlier records).
CREATE FUNCTION public.teka_rls_observation_target_ref(obs uuid, hid uuid, cid uuid, crev text, comp text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT public.teka_rls_can_read_child(hid, cid) AND EXISTS (
    SELECT 1 FROM public.observation t
     WHERE t.id = obs AND t.household_id = hid AND t.child_id = cid AND t.curriculum_revision_id = crev AND t.competency_id = comp
       AND t.recorded_at < pg_catalog.transaction_timestamp())
$$;
--> statement-breakpoint

-- 3. Function ACLs and ownership --------------------------------------------------------------
REVOKE ALL ON FUNCTION public.teka_observation_stamp(), public.teka_observation_after(),
  public.teka_rls_observation_session_ref(uuid, uuid, uuid, text), public.teka_rls_observation_target_ref(uuid, uuid, uuid, text, text) FROM PUBLIC;
--> statement-breakpoint
-- Granted by the creator BEFORE the ownership transfer (as in 0012).
GRANT EXECUTE ON FUNCTION public.teka_rls_observation_session_ref(uuid, uuid, uuid, text), public.teka_rls_observation_target_ref(uuid, uuid, uuid, text, text) TO teka_app;
--> statement-breakpoint
ALTER FUNCTION public.teka_observation_after() OWNER TO teka_authz;
--> statement-breakpoint
ALTER FUNCTION public.teka_rls_observation_session_ref(uuid, uuid, uuid, text) OWNER TO teka_authz;
--> statement-breakpoint
ALTER FUNCTION public.teka_rls_observation_target_ref(uuid, uuid, uuid, text, text) OWNER TO teka_authz;
--> statement-breakpoint
-- Read-only keys of the target helper (never a dimension, a note or an adult).
GRANT SELECT (id, household_id, child_id, curriculum_revision_id, competency_id, recorded_at) ON public.observation TO teka_authz;
--> statement-breakpoint
-- Read-only column privileges of the helper owner for the new checks (level and year of the
-- open enrollment; never a name or a note).
GRANT SELECT (level, academic_year_id) ON public.child_enrollment TO teka_authz;
--> statement-breakpoint

-- 4. Row-level security -----------------------------------------------------------------------
ALTER TABLE public.observation ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.observation FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY observation_ctx_required ON public.observation AS RESTRICTIVE FOR ALL TO teka_app
  USING (public.teka_ctx_user() IS NOT NULL) WITH CHECK (public.teka_ctx_user() IS NOT NULL);
--> statement-breakpoint
-- Readers of the child read; recorders of the child write as themselves. No UPDATE or DELETE policy.
CREATE POLICY observation_read ON public.observation FOR SELECT TO teka_app
  USING (public.teka_rls_can_read_child(household_id, child_id));
--> statement-breakpoint
-- C3-R41: private references are checked BEFORE any constraint. PostgreSQL evaluates the
-- INSERT WITH CHECK policies before the CHECK constraints, the unique indexes and the
-- (AFTER-trigger) foreign keys, so a reference that is not a row of EXACTLY this row's
-- household and child (which the caller may read) is refused here (42501), whatever the
-- hidden row's state: the scoped unique key and the composite foreign keys stay as backstops
-- but can no longer answer first. The checks are reviewed teka_rls_* helpers (section 3b),
-- never a table read inside the policy (no recursion), and the one INSERT policy calls them.
CREATE POLICY observation_record_insert ON public.observation FOR INSERT TO teka_app
  WITH CHECK (public.teka_rls_can_record_child(household_id, child_id) AND recorded_by_user_id = public.teka_ctx_user()
    AND (session_id IS NULL OR public.teka_rls_observation_session_ref(session_id, household_id, child_id, competency_level))
    AND (supersedes_observation_id IS NULL
         OR public.teka_rls_observation_target_ref(supersedes_observation_id, household_id, child_id, curriculum_revision_id, competency_id)));
--> statement-breakpoint
-- Helper owner: plain SELECT visibility for the target helper (no function call, no recursion).
CREATE POLICY observation_authz_select ON public.observation FOR SELECT TO teka_authz USING (true);
--> statement-breakpoint

-- 5. Runtime privileges: read, and INSERT on every column EXCEPT id and recorded_at. ----------
GRANT SELECT ON public.observation TO teka_app;
--> statement-breakpoint
GRANT INSERT (household_id, child_id, curriculum_revision_id, competency_id, competency_level, language_guard, context_guard, kind, session_id,
  observed_on, concept, comprehension, production, help, evidence_scope, note, supersedes_observation_id, recorded_by_user_id) ON public.observation TO teka_app;
--> statement-breakpoint

-- 6. Close the temporary schema privilege and self-check. ---------------------------------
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
  IF pg_catalog.has_any_column_privilege('teka_app', 'public.observation', 'UPDATE')
     OR pg_catalog.has_table_privilege('teka_app', 'public.observation', 'DELETE')
     OR pg_catalog.has_table_privilege('teka_app', 'public.observation', 'TRUNCATE')
     OR pg_catalog.has_table_privilege('teka_app', 'public.observation', 'REFERENCES')
     OR pg_catalog.has_table_privilege('teka_app', 'public.observation', 'TRIGGER')
     OR pg_catalog.has_column_privilege('teka_app', 'public.observation', 'id', 'INSERT')
     OR pg_catalog.has_column_privilege('teka_app', 'public.observation', 'recorded_at', 'INSERT') THEN
    RAISE EXCEPTION 'observations are append-only with server-issued ids for the runtime role';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class c WHERE c.oid = 'public.observation'::regclass AND c.relrowsecurity AND c.relforcerowsecurity) THEN
    RAISE EXCEPTION 'observation must have ENABLE + FORCE row-level security';
  END IF;
END
$$;
