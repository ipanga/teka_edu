-- Phase 3B.1 reviewed migration 0004 (hand-written): academic-year seed, child-zone
-- invariants, the validated request context, row-level security and least-privilege
-- grants. Applied by scripts/db/migrate.ts as teka_migrator inside the single migrator
-- transaction (all statements commit together or not at all).
--
-- Roles (created/realigned by scripts/db/roles.ts as the local admin, never here):
--   teka_migrator  LOGIN, owner of every table, NOBYPASSRLS. Member of teka_authz
--                  WITH INHERIT FALSE, SET TRUE (only so it can hand helper functions to
--                  teka_authz below). Under FORCE ROW LEVEL SECURITY it sees NO
--                  household-zone row: it has no policy (intended separation).
--   teka_app       LOGIN runtime role, NOSUPERUSER NOBYPASSRLS NOINHERIT, owns nothing.
--   teka_authz     NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION
--                  NOBYPASSRLS. Owns ONLY the reviewed SECURITY DEFINER helpers; holds
--                  column-level SELECT on the identity/household columns they read and
--                  a SELECT-only "USING (true)" policy on the RLS tables they read. It
--                  can write nothing and nobody can log in as it; teka_app is not a
--                  member of it (cannot SET ROLE to it).
--
-- Trust boundary (docs/phase3b/SECURITY.md): the context is set only by trusted server
-- code (src/server/db/context.ts) from a library-validated session, transaction-locally.
-- RLS is defence in depth behind the application checks; it does not protect against a
-- process that can run arbitrary SQL as teka_app (that process can read live session
-- ids and set a fresh context).

-- 0. Preconditions: fail the whole migration if the role model is not as reviewed. ----
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_roles
    WHERE rolname = 'teka_authz' AND NOT rolcanlogin AND NOT rolsuper AND NOT rolbypassrls
      AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolreplication AND NOT rolinherit
  ) THEN
    RAISE EXCEPTION 'role teka_authz is missing or has unexpected attributes (run npm run db:bootstrap)';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_roles
    WHERE rolname = 'teka_app' AND rolcanlogin AND NOT rolsuper AND NOT rolbypassrls
      AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolreplication
  ) THEN
    RAISE EXCEPTION 'role teka_app has unexpected attributes';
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

-- Temporary: teka_authz needs CREATE on the schema to receive function ownership. It is
-- revoked again at the end of this migration (section 9).
GRANT USAGE, CREATE ON SCHEMA public TO teka_authz;
--> statement-breakpoint

-- 1. Academic year (global reference data, no tenant) --------------------------------
-- Bounds verified against the accepted calendar docs/pedagogy/calendar_2026_2027.csv:
-- 305 dates, 2026-09-01 .. 2027-07-02, 213 eligible teaching dates. While an enrollment
-- references a year, its bounds cannot change (composite FK ON UPDATE RESTRICT).
INSERT INTO public.academic_year (id, start_date, end_date) VALUES ('2026-2027', DATE '2026-09-01', DATE '2027-07-02')
ON CONFLICT (id) DO NOTHING;
--> statement-breakpoint

-- 2. Row invariants (SECURITY INVOKER: they compare OLD/NEW only and read no table) ---
CREATE FUNCTION public.teka_child_profile_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.version <> 1 OR NEW.archived_at IS NOT NULL THEN
      RAISE EXCEPTION 'a child profile starts at version 1 and not archived' USING ERRCODE = '23514';
    END IF;
    NEW.created_at := pg_catalog.now();
    NEW.updated_at := pg_catalog.now();
    RETURN NEW;
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.household_id IS DISTINCT FROM OLD.household_id
     OR NEW.created_by_user_id IS DISTINCT FROM OLD.created_by_user_id OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'child_profile keys are immutable' USING ERRCODE = '23514';
  END IF;
  IF NEW.version IS DISTINCT FROM OLD.version + 1 THEN
    RAISE EXCEPTION 'every child profile change increments its version by exactly one' USING ERRCODE = '23514';
  END IF;
  IF OLD.archived_at IS NOT NULL AND NEW.archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'an archived child profile is read-only (restore it first)' USING ERRCODE = '23514';
  END IF;
  IF (OLD.archived_at IS NULL) <> (NEW.archived_at IS NULL)
     AND (NEW.preferred_name IS DISTINCT FROM OLD.preferred_name OR NEW.english_support_step IS DISTINCT FROM OLD.english_support_step) THEN
    RAISE EXCEPTION 'archiving or restoring changes nothing else' USING ERRCODE = '23514';
  END IF;
  NEW.updated_at := pg_catalog.now();
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER child_profile_guard
  BEFORE INSERT OR UPDATE ON public.child_profile
  FOR EACH ROW EXECUTE FUNCTION public.teka_child_profile_guard();
--> statement-breakpoint

CREATE FUNCTION public.teka_child_enrollment_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.closed_at IS NOT NULL OR NEW.close_reason IS NOT NULL THEN
      RAISE EXCEPTION 'an enrollment is created open' USING ERRCODE = '23514';
    END IF;
    NEW.opened_at := pg_catalog.now();
    RETURN NEW;
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.household_id IS DISTINCT FROM OLD.household_id OR NEW.child_id IS DISTINCT FROM OLD.child_id
     OR NEW.academic_year_id IS DISTINCT FROM OLD.academic_year_id OR NEW.year_start IS DISTINCT FROM OLD.year_start
     OR NEW.year_end IS DISTINCT FROM OLD.year_end OR NEW.level IS DISTINCT FROM OLD.level
     OR NEW.opened_at IS DISTINCT FROM OLD.opened_at OR NEW.created_by_user_id IS DISTINCT FROM OLD.created_by_user_id THEN
    RAISE EXCEPTION 'child_enrollment keys, level and year are immutable' USING ERRCODE = '23514';
  END IF;
  IF OLD.closed_at IS NOT NULL THEN
    RAISE EXCEPTION 'a closed enrollment is immutable history' USING ERRCODE = '23514';
  END IF;
  IF NEW.closed_at IS NOT NULL AND NEW.start_date IS DISTINCT FROM OLD.start_date THEN
    RAISE EXCEPTION 'closing an enrollment changes nothing else' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER child_enrollment_guard
  BEFORE INSERT OR UPDATE ON public.child_enrollment
  FOR EACH ROW EXECUTE FUNCTION public.teka_child_enrollment_guard();
--> statement-breakpoint

CREATE FUNCTION public.teka_child_grant_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.revoked_at IS NOT NULL OR NEW.revoked_by_user_id IS NOT NULL THEN
      RAISE EXCEPTION 'a grant is created unrevoked' USING ERRCODE = '23514';
    END IF;
    NEW.granted_at := pg_catalog.now();
    RETURN NEW;
  END IF;
  IF OLD.revoked_at IS NOT NULL THEN
    RAISE EXCEPTION 'a revoked child grant is final' USING ERRCODE = '23514';
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.household_id IS DISTINCT FROM OLD.household_id OR NEW.membership_id IS DISTINCT FROM OLD.membership_id
     OR NEW.membership_role IS DISTINCT FROM OLD.membership_role OR NEW.child_id IS DISTINCT FROM OLD.child_id
     OR NEW.permission IS DISTINCT FROM OLD.permission OR NEW.granted_at IS DISTINCT FROM OLD.granted_at
     OR NEW.granted_by_user_id IS DISTINCT FROM OLD.granted_by_user_id THEN
    RAISE EXCEPTION 'only the revocation columns of a child grant may change' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER child_grant_guard
  BEFORE INSERT OR UPDATE ON public.child_grant
  FOR EACH ROW EXECUTE FUNCTION public.teka_child_grant_guard();
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.teka_child_profile_guard(), public.teka_child_enrollment_guard(), public.teka_child_grant_guard() FROM PUBLIC;
--> statement-breakpoint

-- 3. Validated request context ---------------------------------------------------------
-- Returns the adult of the CURRENT, still-valid context, or NULL. Fails closed (NULL,
-- never an error) when any of these is not true at the time of the calling statement:
--   a. teka.session_id, teka.user_id and teka.ctx_xact are set and well-formed;
--   b. teka.ctx_xact equals the current top-level transaction id: a value left by a
--      session-level SET, a role/database default or an earlier transaction is stale;
--   c. a live auth_session row has that id AND that user, and has not expired at
--      statement_timestamp() (not the transaction start time: a long transaction cannot
--      freeze the clock);
--   d. the adult is active and e-mail-verified;
--   e. the adult holds no unrevoked staff grant (staff MFA assurance arrives in 3B.3;
--      until then staff never get a family context, matching the Phase 3A actor gate).
-- STABLE: evaluated against the calling statement's snapshot, so a session deleted or
-- an adult suspended by a committed transaction is refused from the next statement on.
CREATE FUNCTION public.teka_ctx_user() RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  sid text := pg_catalog.current_setting('teka.session_id', true);
  uid text := pg_catalog.current_setting('teka.user_id', true);
  xid text := pg_catalog.current_setting('teka.ctx_xact', true);
  uuid_re constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  cur text := pg_catalog.pg_current_xact_id_if_assigned()::text;
BEGIN
  IF sid IS NULL OR uid IS NULL OR xid IS NULL OR cur IS NULL THEN
    RETURN NULL;
  END IF;
  IF sid !~ uuid_re OR uid !~ uuid_re OR xid !~ '^[0-9]{1,20}$' OR xid <> cur THEN
    RETURN NULL;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.auth_session s
    WHERE s.id = sid::uuid AND s.user_id = uid::uuid AND s.expires_at > pg_catalog.statement_timestamp()
  ) THEN
    RETURN NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auth_user u WHERE u.id = uid::uuid AND u.status = 'active' AND u.email_verified) THEN
    RETURN NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM public.staff_role_grant g WHERE g.user_id = uid::uuid AND g.revoked_at IS NULL) THEN
    RETURN NULL;
  END IF;
  RETURN uid::uuid;
END;
$$;
--> statement-breakpoint

-- 4. Narrow read-only predicates for policies ------------------------------------------
-- Each answers a boolean about the CURRENT validated context only (it calls
-- teka_ctx_user() itself; no function takes a user id). They read as teka_authz, whose
-- only policies are the SELECT "USING (true)" ones below and which calls no function
-- from those policies: no policy recursion.
CREATE FUNCTION public.teka_rls_is_active_member(hid uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.household_membership m
    JOIN public.household h ON h.id = m.household_id
    WHERE m.household_id = hid AND m.user_id = public.teka_ctx_user() AND m.status = 'active' AND h.status = 'active'
  );
$$;
--> statement-breakpoint
CREATE FUNCTION public.teka_rls_is_owner(hid uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.household_membership m
    JOIN public.household h ON h.id = m.household_id
    WHERE m.household_id = hid AND m.user_id = public.teka_ctx_user() AND m.role = 'owner' AND m.status = 'active' AND h.status = 'active'
  );
$$;
--> statement-breakpoint
-- Caregiver path: an ACTIVE caregiver membership of an ACTIVE household holding an
-- unrevoked grant on exactly that child. Household membership alone grants nothing.
CREATE FUNCTION public.teka_rls_can_read_child(hid uuid, cid uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT public.teka_rls_is_owner(hid) OR EXISTS (
    SELECT 1 FROM public.child_grant g
    JOIN public.household_membership m ON m.id = g.membership_id AND m.household_id = g.household_id
    JOIN public.household h ON h.id = g.household_id
    WHERE g.household_id = hid AND g.child_id = cid AND g.revoked_at IS NULL
      AND m.user_id = public.teka_ctx_user() AND m.role = 'caregiver' AND m.status = 'active' AND h.status = 'active'
  );
$$;
--> statement-breakpoint
-- For the learning-record tables of Phase 3C (no such table exists in Phase 3B).
CREATE FUNCTION public.teka_rls_can_record_child(hid uuid, cid uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT public.teka_rls_is_owner(hid) OR EXISTS (
    SELECT 1 FROM public.child_grant g
    JOIN public.household_membership m ON m.id = g.membership_id AND m.household_id = g.household_id
    JOIN public.household h ON h.id = g.household_id
    WHERE g.household_id = hid AND g.child_id = cid AND g.revoked_at IS NULL AND g.permission = 'record'
      AND m.user_id = public.teka_ctx_user() AND m.role = 'caregiver' AND m.status = 'active' AND h.status = 'active'
  );
$$;
--> statement-breakpoint
CREATE FUNCTION public.teka_rls_is_my_active_membership(mid uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.household_membership m
    JOIN public.household h ON h.id = m.household_id
    WHERE m.id = mid AND m.user_id = public.teka_ctx_user() AND m.status = 'active' AND h.status = 'active'
  );
$$;
--> statement-breakpoint
-- Initial-household bootstrap only: a household created by the context adult that has
-- no membership at all yet. Not a generic owner-privilege function.
CREATE FUNCTION public.teka_rls_household_is_bootstrappable(hid uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.household h
    WHERE h.id = hid AND h.created_by_user_id = public.teka_ctx_user() AND h.status = 'active'
      AND NOT EXISTS (SELECT 1 FROM public.household_membership m WHERE m.household_id = hid)
  );
$$;
--> statement-breakpoint

-- 5. Invariant triggers that must see every row whatever the caller's RLS visibility --
-- The 0001 function of the same name was SECURITY INVOKER: under RLS a caller that sees
-- no row of the household (e.g. a household inserted without any membership) would
-- make the "at least one active owner" check pass vacuously. Same rule, now SECURITY
-- DEFINER as teka_authz (read-only), schema-qualified, pinned search_path. The 0001
-- file is unchanged; the existing triggers keep calling this function.
CREATE OR REPLACE FUNCTION public.teka_household_requires_owner() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  hid uuid;
BEGIN
  IF TG_TABLE_NAME = 'household' THEN
    hid := NEW.id;
  ELSIF TG_OP = 'INSERT' THEN
    hid := NEW.household_id;
  ELSE
    hid := OLD.household_id;
  END IF;
  IF EXISTS (SELECT 1 FROM public.household h WHERE h.id = hid)
     AND NOT EXISTS (
       SELECT 1 FROM public.household_membership m
       WHERE m.household_id = hid AND m.role = 'owner' AND m.status = 'active'
     ) THEN
    RAISE EXCEPTION 'household must keep exactly one active owner'
      USING ERRCODE = '23514', CONSTRAINT = 'household_requires_active_owner';
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
-- An archived child has read-only history: no enrollment may be opened, edited or closed
-- for it. Reads the child row as teka_authz (VOLATILE: sees rows written earlier in the
-- same transaction), whatever the caller's RLS visibility.
-- AFTER ROW on purpose: BEFORE ROW triggers run before the RLS WITH CHECK, so a refusal
-- here could answer differently for another household's (invisible) child depending on
-- its archive state. As an AFTER trigger it only ever sees rows that already passed the
-- policies, the CHECKs and the composite foreign keys (RI_* triggers fire first by name).
CREATE FUNCTION public.teka_enrollment_requires_active_child() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.child_profile c
    WHERE c.id = NEW.child_id AND c.household_id = NEW.household_id AND c.archived_at IS NULL
  ) THEN
    RAISE EXCEPTION 'the enrollments of an archived child are read-only' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER child_enrollment_requires_active_child
  AFTER INSERT OR UPDATE ON public.child_enrollment
  FOR EACH ROW EXECUTE FUNCTION public.teka_enrollment_requires_active_child();
--> statement-breakpoint

-- 6. Function ACLs and ownership ------------------------------------------------------
-- EXECUTE is revoked from PUBLIC before anyone else can see the functions (same
-- transaction), granted to the runtime role for the policy predicates only, then the
-- owner becomes teka_authz (ACL entries are carried over to the new owner).
REVOKE ALL ON FUNCTION public.teka_ctx_user(), public.teka_rls_is_active_member(uuid), public.teka_rls_is_owner(uuid),
  public.teka_rls_can_read_child(uuid, uuid), public.teka_rls_can_record_child(uuid, uuid), public.teka_rls_is_my_active_membership(uuid),
  public.teka_rls_household_is_bootstrappable(uuid), public.teka_household_requires_owner(), public.teka_enrollment_requires_active_child() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.teka_ctx_user(), public.teka_rls_is_active_member(uuid), public.teka_rls_is_owner(uuid),
  public.teka_rls_can_read_child(uuid, uuid), public.teka_rls_can_record_child(uuid, uuid), public.teka_rls_is_my_active_membership(uuid),
  public.teka_rls_household_is_bootstrappable(uuid) TO teka_app;
--> statement-breakpoint
ALTER FUNCTION public.teka_ctx_user() OWNER TO teka_authz;
--> statement-breakpoint
ALTER FUNCTION public.teka_rls_is_active_member(uuid) OWNER TO teka_authz;
--> statement-breakpoint
ALTER FUNCTION public.teka_rls_is_owner(uuid) OWNER TO teka_authz;
--> statement-breakpoint
ALTER FUNCTION public.teka_rls_can_read_child(uuid, uuid) OWNER TO teka_authz;
--> statement-breakpoint
ALTER FUNCTION public.teka_rls_can_record_child(uuid, uuid) OWNER TO teka_authz;
--> statement-breakpoint
ALTER FUNCTION public.teka_rls_is_my_active_membership(uuid) OWNER TO teka_authz;
--> statement-breakpoint
ALTER FUNCTION public.teka_rls_household_is_bootstrappable(uuid) OWNER TO teka_authz;
--> statement-breakpoint
ALTER FUNCTION public.teka_household_requires_owner() OWNER TO teka_authz;
--> statement-breakpoint
ALTER FUNCTION public.teka_enrollment_requires_active_child() OWNER TO teka_authz;
--> statement-breakpoint

-- Read-only column privileges of the helper owner (never a session token, password,
-- e-mail address, name or audit row).
GRANT SELECT (id, user_id, expires_at) ON public.auth_session TO teka_authz;
--> statement-breakpoint
GRANT SELECT (id, status, email_verified) ON public.auth_user TO teka_authz;
--> statement-breakpoint
GRANT SELECT (user_id, revoked_at) ON public.staff_role_grant TO teka_authz;
--> statement-breakpoint
GRANT SELECT (id, created_by_user_id, status) ON public.household TO teka_authz;
--> statement-breakpoint
GRANT SELECT (id, household_id, user_id, role, status) ON public.household_membership TO teka_authz;
--> statement-breakpoint
GRANT SELECT (id, household_id, archived_at) ON public.child_profile TO teka_authz;
--> statement-breakpoint
GRANT SELECT (household_id, membership_id, child_id, permission, revoked_at) ON public.child_grant TO teka_authz;
--> statement-breakpoint

-- 7. Row-level security -----------------------------------------------------------------
-- ENABLE + FORCE on every household-zone table (FORCE: the owner teka_migrator is
-- subject to the policies too, and has none). Default deny: anything not allowed by a
-- permissive policy below is refused. One RESTRICTIVE policy per table requires a valid
-- context for every command, whatever the permissive policies say.
ALTER TABLE public.household ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.household FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.household_membership ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.household_membership FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.child_profile ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.child_profile FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.child_enrollment ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.child_enrollment FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.child_grant ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.child_grant FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.idempotency_record ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.idempotency_record FORCE ROW LEVEL SECURITY;
--> statement-breakpoint

-- 7a. Context required (restrictive), runtime role.
CREATE POLICY household_ctx_required ON public.household AS RESTRICTIVE FOR ALL TO teka_app
  USING (public.teka_ctx_user() IS NOT NULL) WITH CHECK (public.teka_ctx_user() IS NOT NULL);
--> statement-breakpoint
CREATE POLICY household_membership_ctx_required ON public.household_membership AS RESTRICTIVE FOR ALL TO teka_app
  USING (public.teka_ctx_user() IS NOT NULL) WITH CHECK (public.teka_ctx_user() IS NOT NULL);
--> statement-breakpoint
CREATE POLICY child_profile_ctx_required ON public.child_profile AS RESTRICTIVE FOR ALL TO teka_app
  USING (public.teka_ctx_user() IS NOT NULL) WITH CHECK (public.teka_ctx_user() IS NOT NULL);
--> statement-breakpoint
CREATE POLICY child_enrollment_ctx_required ON public.child_enrollment AS RESTRICTIVE FOR ALL TO teka_app
  USING (public.teka_ctx_user() IS NOT NULL) WITH CHECK (public.teka_ctx_user() IS NOT NULL);
--> statement-breakpoint
CREATE POLICY child_grant_ctx_required ON public.child_grant AS RESTRICTIVE FOR ALL TO teka_app
  USING (public.teka_ctx_user() IS NOT NULL) WITH CHECK (public.teka_ctx_user() IS NOT NULL);
--> statement-breakpoint
CREATE POLICY idempotency_record_ctx_required ON public.idempotency_record AS RESTRICTIVE FOR ALL TO teka_app
  USING (public.teka_ctx_user() IS NOT NULL) WITH CHECK (public.teka_ctx_user() IS NOT NULL);
--> statement-breakpoint

-- 7b. household: members read; the context adult may create a household it creates.
CREATE POLICY household_member_select ON public.household FOR SELECT TO teka_app
  USING (public.teka_rls_is_active_member(id));
--> statement-breakpoint
CREATE POLICY household_creator_insert ON public.household FOR INSERT TO teka_app
  WITH CHECK (created_by_user_id = public.teka_ctx_user() AND status = 'active');
--> statement-breakpoint

-- 7c. household_membership: own rows, or rows of a household one is an active member of;
-- insert only the bootstrap owner row of an empty household created by the context
-- adult (Phase 3B.2 adds the invitation path).
CREATE POLICY household_membership_member_select ON public.household_membership FOR SELECT TO teka_app
  USING (user_id = public.teka_ctx_user() OR public.teka_rls_is_active_member(household_id));
--> statement-breakpoint
CREATE POLICY household_membership_bootstrap_insert ON public.household_membership FOR INSERT TO teka_app
  WITH CHECK (user_id = public.teka_ctx_user() AND role = 'owner' AND status = 'active'
    AND public.teka_rls_household_is_bootstrappable(household_id));
--> statement-breakpoint

-- 7d. child_profile: readable by the owner and by granted caregivers; written by the owner.
CREATE POLICY child_profile_read ON public.child_profile FOR SELECT TO teka_app
  USING (public.teka_rls_can_read_child(household_id, id));
--> statement-breakpoint
CREATE POLICY child_profile_owner_insert ON public.child_profile FOR INSERT TO teka_app
  WITH CHECK (public.teka_rls_is_owner(household_id) AND created_by_user_id = public.teka_ctx_user());
--> statement-breakpoint
CREATE POLICY child_profile_owner_update ON public.child_profile FOR UPDATE TO teka_app
  USING (public.teka_rls_is_owner(household_id)) WITH CHECK (public.teka_rls_is_owner(household_id));
--> statement-breakpoint

-- 7e. child_enrollment: same readers as the child; written by the owner.
CREATE POLICY child_enrollment_read ON public.child_enrollment FOR SELECT TO teka_app
  USING (public.teka_rls_can_read_child(household_id, child_id));
--> statement-breakpoint
CREATE POLICY child_enrollment_owner_insert ON public.child_enrollment FOR INSERT TO teka_app
  WITH CHECK (public.teka_rls_is_owner(household_id) AND created_by_user_id = public.teka_ctx_user());
--> statement-breakpoint
CREATE POLICY child_enrollment_owner_update ON public.child_enrollment FOR UPDATE TO teka_app
  USING (public.teka_rls_is_owner(household_id)) WITH CHECK (public.teka_rls_is_owner(household_id));
--> statement-breakpoint

-- 7f. child_grant: the owner sees the household's grants; a caregiver sees the grants of
-- their own active membership. No runtime write in Phase 3B.1 (no INSERT/UPDATE
-- privilege; the owner management paths and their policies arrive in Phase 3B.2).
CREATE POLICY child_grant_read ON public.child_grant FOR SELECT TO teka_app
  USING (public.teka_rls_is_owner(household_id) OR public.teka_rls_is_my_active_membership(membership_id));
--> statement-breakpoint

-- 7g. idempotency_record: private to the context adult.
CREATE POLICY idempotency_record_own_select ON public.idempotency_record FOR SELECT TO teka_app
  USING (actor_user_id = public.teka_ctx_user());
--> statement-breakpoint
CREATE POLICY idempotency_record_own_insert ON public.idempotency_record FOR INSERT TO teka_app
  WITH CHECK (actor_user_id = public.teka_ctx_user());
--> statement-breakpoint
CREATE POLICY idempotency_record_own_delete ON public.idempotency_record FOR DELETE TO teka_app
  USING (actor_user_id = public.teka_ctx_user());
--> statement-breakpoint

-- 7h. Helper owner: plain SELECT visibility on the RLS tables its functions read. These
-- expressions call no function (no recursion) and give no write path.
CREATE POLICY household_authz_select ON public.household FOR SELECT TO teka_authz USING (true);
--> statement-breakpoint
CREATE POLICY household_membership_authz_select ON public.household_membership FOR SELECT TO teka_authz USING (true);
--> statement-breakpoint
CREATE POLICY child_profile_authz_select ON public.child_profile FOR SELECT TO teka_authz USING (true);
--> statement-breakpoint
CREATE POLICY child_grant_authz_select ON public.child_grant FOR SELECT TO teka_authz USING (true);
--> statement-breakpoint

-- 8. Runtime privileges (in addition to 0001/0002; never TRUNCATE, REFERENCES, TRIGGER or
-- DELETE on the child zone). Column-level UPDATE limits what an update may touch; the
-- guard triggers above limit how.
GRANT SELECT ON public.academic_year TO teka_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON public.child_profile TO teka_app;
--> statement-breakpoint
GRANT UPDATE (preferred_name, english_support_step, archived_at, updated_at, version) ON public.child_profile TO teka_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON public.child_enrollment TO teka_app;
--> statement-breakpoint
GRANT UPDATE (start_date, closed_at, close_reason) ON public.child_enrollment TO teka_app;
--> statement-breakpoint
GRANT SELECT ON public.child_grant TO teka_app;
--> statement-breakpoint

-- 9. Close the temporary schema privilege and self-check the definer inventory. ---------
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
END
$$;
