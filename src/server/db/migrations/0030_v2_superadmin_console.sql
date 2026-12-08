-- TEKA V2 Phase 07-C forward migration 0030 (hand-written): the LOCAL Superadmin console's SQL surface.
-- PREPARED AND TESTED ON DISPOSABLE LOCAL DATABASES ONLY. Production application needs a separate, explicit owner
-- authorization (docs/v2-phase07c/superadmin/README.md). Number reserved for the superadmin stream (0029: security).
--
-- WHAT IT ADDS (nothing else changes):
--   1. Schema teka_superadmin (owner teka_migrator; USAGE for teka_app only).
--   2. Table teka_superadmin.media_review_event: an APPEND-ONLY record of media review / rights-evidence decisions
--      taken in the console. Its vocabulary has NO « rights cleared » / « approved for production » value (CHECK):
--      rights clearance is the owner's human gate G4 and is never recorded here. No grant to teka_app: written and
--      read only through the definers below. UPDATE / DELETE / TRUNCATE refused by triggers.
--   3. Reviewed SECURITY DEFINER functions (owner teka_migrator, search_path pinned, EXECUTE for teka_app only, no
--      PUBLIC), each with an explicit, minimal column list. Every one of them first re-derives the actor in SQL
--      (teka_superadmin.actor): the request context of THIS transaction (teka.session_id / teka.user_id /
--      teka.ctx_xact, as src/server/db/context.ts installs it), a live session of an active, verified adult, the
--      current credential version, an UNREVOKED 'superadmin' grant, a password_totp staff session (staff_absolute,
--      verified factor), the 8 h absolute / 30 min idle limits, and the database class 'fictional_fixture' (the
--      console is local / fixture only; any other class refuses as closed). The editorial roles are NOT accepted:
--      Superadmin and editorial capabilities stay separate (an editorial_owner or pedagogical_admin is refused).
--        session_ok()                 boolean probe for the page guard (never raises)
--        overview()                   counts only (jsonb with fixed keys)
--        households(after, limit)     keyset page (<= 50) of households: opaque id, status, member and child COUNTS;
--                                     no name, e-mail, child name, birth date or creation time
--        enrollment_summary()         counts per source / academic year / class
--        calendar_versions()          V2 calendar profile versions (reference data, no personal data)
--        lesson_inventory()           editions per class and month (counts)
--        edition_history(...)         keyset page (<= 100) of edition events; the actor is given by ROLE only
--        media_reviews()              latest console decision per media version (no user id; « by me » flag)
--        record_media_review(...)     the ONLY write: consumes a fresh password_totp step-up proof of THIS session
--                                     (10 min, single use), appends one media_review_event row AND one audit_event row
--                                     in the same transaction
--      Cross-household reads exist only inside these functions and return aggregates or opaque ids only.
--   4. The V1 household tables (public.household, household_membership, child_profile, child_enrollment) are read
--      ONLY through 4 aggregate helpers owned by teka_authz, the existing reviewed cross-household reader (its
--      SELECT USING (true) policies and column grants of 0004 / 0006 / 0012, unchanged). They return counts, or
--      child ids that never leave the console definers; EXECUTE for teka_migrator only (the definers' owner); each
--      refuses unless a console definer runs in this transaction (setting teka_superadmin.reading = current xact id).
--      The public catalog (tables, columns, grants, policies, functions) is NOT changed: that is a pinned invariant
--      of every migration after 0023 (tests/integration/v2-foundation-sql.test.ts, rls/roles.test.ts).
--   5. ONE SELECT policy TO teka_migrator on teka_v2.child_grade_enrollment (FORCE RLS; V2 enrollment counts),
--      true only while a console definer runs in this transaction (teka_superadmin.reading()). teka_app gains none.
--
-- WHAT IT KEEPS: every earlier table, column, constraint, trigger, grant and policy; the whole public catalog;
-- STAFF_FUNCTIONS_AVAILABLE (a TS constant) stays false; the readiness marker ('0023_production_purpose');
-- teka_editor is untouched; teka_authz gains only the ownership of the 4 helpers (no schema USAGE, no new grant).
-- Rollback: forward only by policy; docs/v2-phase07c/superadmin/rollback-0030.sql drops exactly the objects above.

-- 0. Preconditions ---------------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = current_user AND (rolsuper OR rolbypassrls)) THEN
    RAISE EXCEPTION 'migrations must run as the non-superuser, non-BYPASSRLS migrator role';
  END IF;
  IF pg_catalog.to_regnamespace('teka_superadmin') IS NOT NULL THEN
    RAISE EXCEPTION 'migration 0030 applies exactly once';
  END IF;
  IF pg_catalog.to_regclass('teka_v2.child_grade_enrollment') IS NULL OR pg_catalog.to_regclass('teka_v2_pilot.edition_event') IS NULL
     OR pg_catalog.to_regprocedure('teka_v2_pilot.edition_resumable(uuid)') IS NULL
     OR pg_catalog.to_regprocedure('public.teka_database_purpose_class()') IS NULL THEN
    RAISE EXCEPTION 'migration 0030 applies on top of 0028';
  END IF;
  IF public.teka_schema_release() IS DISTINCT FROM '0023_production_purpose' THEN
    RAISE EXCEPTION 'migration 0030 expects the 0023 readiness marker (unchanged by 0024-0028)';
  END IF;
END
$$;
--> statement-breakpoint

-- 1. Schema ----------------------------------------------------------------------------------------------
CREATE SCHEMA teka_superadmin;
--> statement-breakpoint
REVOKE ALL ON SCHEMA teka_superadmin FROM PUBLIC;
--> statement-breakpoint
GRANT USAGE ON SCHEMA teka_superadmin TO teka_app;
--> statement-breakpoint

-- 2. The append-only media review record --------------------------------------------------------------------
CREATE TABLE teka_superadmin.media_review_event (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  recorded_at timestamp with time zone NOT NULL,
  media_id text NOT NULL,
  media_version integer NOT NULL,
  sha256 text NOT NULL,
  review_decision text NOT NULL,
  rights_status text NOT NULL,
  note text,
  actor_user_id uuid NOT NULL,
  step_up_id uuid NOT NULL,
  request_id text,
  CONSTRAINT media_review_event_media_id_check CHECK (char_length(media_id) <= 48 AND media_id ~ '^MED2-[A-Z0-9]+(-[A-Z0-9]+)*$'),
  CONSTRAINT media_review_event_version_check CHECK (media_version BETWEEN 1 AND 100000),
  CONSTRAINT media_review_event_sha256_check CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  -- No value means « approved for release »: content review only.
  CONSTRAINT media_review_event_decision_check CHECK (review_decision IN ('in_review', 'changes_requested', 'rejected', 'content_review_passed')),
  -- No value means « rights cleared »: clearance is the owner's gate G4, outside this console.
  CONSTRAINT media_review_event_rights_check CHECK (rights_status IN ('unknown', 'evidence_requested', 'evidence_received_pending_owner', 'problem_reported')),
  CONSTRAINT media_review_event_note_check CHECK (note IS NULL OR (char_length(note) BETWEEN 1 AND 500 AND note = pg_catalog.btrim(note))),
  CONSTRAINT media_review_event_request_check CHECK (request_id IS NULL OR request_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  CONSTRAINT media_review_event_step_up_key UNIQUE (step_up_id)
);
--> statement-breakpoint
CREATE INDEX media_review_event_media_idx ON teka_superadmin.media_review_event USING btree (media_id, media_version, sha256, id);
--> statement-breakpoint
ALTER TABLE teka_superadmin.media_review_event ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON teka_superadmin.media_review_event FROM PUBLIC;
--> statement-breakpoint
CREATE FUNCTION teka_superadmin.refuse_change() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  RAISE EXCEPTION 'teka_superadmin.media_review_event is append-only' USING ERRCODE = '42501';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER media_review_event_append_only BEFORE UPDATE OR DELETE ON teka_superadmin.media_review_event
  FOR EACH ROW EXECUTE FUNCTION teka_superadmin.refuse_change();
--> statement-breakpoint
CREATE TRIGGER media_review_event_no_truncate BEFORE TRUNCATE ON teka_superadmin.media_review_event
  FOR EACH STATEMENT EXECUTE FUNCTION teka_superadmin.refuse_change();
--> statement-breakpoint

-- 3. Internal helpers (SECURITY INVOKER; not executable by teka_app) ------------------------------------------
CREATE FUNCTION teka_superadmin.refuse(code text) RETURNS void
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  -- One SQLSTATE for every console refusal; the reason is the constraint name (src/server/admin/errors.ts).
  RAISE EXCEPTION 'superadmin request refused (%)', code USING ERRCODE = 'TKS01', CONSTRAINT = code;
END;
$$;
--> statement-breakpoint
-- True only while a console definer runs in THIS transaction (the policies of section 5 key off it).
CREATE FUNCTION teka_superadmin.reading() RETURNS boolean
LANGUAGE sql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
  SELECT pg_catalog.current_setting('teka_superadmin.reading', true) IS NOT DISTINCT FROM pg_catalog.pg_current_xact_id_if_assigned()::text
     AND pg_catalog.pg_current_xact_id_if_assigned() IS NOT NULL
$$;
--> statement-breakpoint
CREATE FUNCTION teka_superadmin.begin_read() RETURNS void
LANGUAGE sql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
  SELECT pg_catalog.set_config('teka_superadmin.reading', pg_catalog.pg_current_xact_id()::text, true)
$$;
--> statement-breakpoint
CREATE FUNCTION teka_superadmin.end_read() RETURNS void
LANGUAGE sql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
  SELECT pg_catalog.set_config('teka_superadmin.reading', '', true)
$$;
--> statement-breakpoint
-- The actor's facts on the given clock: 'ok' or the refusal code (order of decideStaffArea: no superadmin grant ->
-- forbidden, then MFA, then the 8 h / 30 min lifetime). Editorial roles do NOT count.
CREATE FUNCTION teka_superadmin.session_status(p_user uuid, p_session uuid, p_now timestamptz) RETURNS text
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  s record;
BEGIN
  SELECT x.expires_at, x.teka_assurance, x.teka_lifetime, x.teka_authenticated_at, x.teka_last_activity_at, x.teka_credential_version,
         u.status, u.email_verified, st.credential_version AS cv,
         EXISTS (SELECT 1 FROM public.auth_two_factor f WHERE f.user_id = u.id AND f.verified) AS factor
    INTO s
    FROM public.auth_session x JOIN public.auth_user u ON u.id = x.user_id JOIN public.auth_security_state st ON st.user_id = u.id
   WHERE x.id = p_session AND x.user_id = p_user;
  IF NOT FOUND OR s.expires_at <= p_now OR s.teka_credential_version <> s.cv OR s.status <> 'active' OR NOT s.email_verified THEN
    RETURN 'superadmin_unauthenticated';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.staff_role_grant g WHERE g.user_id = p_user AND g.role = 'superadmin' AND g.revoked_at IS NULL) THEN
    RETURN 'superadmin_forbidden';
  END IF;
  IF s.teka_assurance <> 'password_totp' OR s.teka_lifetime <> 'staff_absolute' OR NOT s.factor THEN
    RETURN 'superadmin_mfa_required';
  END IF;
  IF p_now >= s.teka_authenticated_at + interval '8 hours' OR p_now - s.teka_last_activity_at > interval '30 minutes' THEN
    RETURN 'superadmin_session_expired';
  END IF;
  RETURN 'ok';
END;
$$;
--> statement-breakpoint
-- The request context of THIS transaction (as public.teka_editorial_context, migration 0018).
CREATE FUNCTION teka_superadmin.context(OUT o_user uuid, OUT o_session uuid)
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  sid text := pg_catalog.current_setting('teka.session_id', true);
  uid text := pg_catalog.current_setting('teka.user_id', true);
  xid text := pg_catalog.current_setting('teka.ctx_xact', true);
  cur text := pg_catalog.pg_current_xact_id_if_assigned()::text;
  uuid_re constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
BEGIN
  IF sid IS NULL OR uid IS NULL OR xid IS NULL OR cur IS NULL OR sid !~ uuid_re OR uid !~ uuid_re OR xid !~ '^[0-9]{1,20}$' OR xid <> cur THEN
    RETURN;
  END IF;
  o_user := uid::uuid;
  o_session := sid::uuid;
END;
$$;
--> statement-breakpoint
-- The actor, re-derived for every call. p_proof: lock the adult, then its session, then its unconsumed proofs (the
-- lock order of src/server/account/step-up.ts and 0018), then consume the newest valid password_totp proof of THIS
-- session on the post-wait clock (single winner).
CREATE FUNCTION teka_superadmin.actor(p_proof boolean, OUT a_user uuid, OUT a_session uuid, OUT a_step_up uuid)
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  c record;
  st text;
  ep bigint;
  now_ts timestamptz;
BEGIN
  IF public.teka_database_purpose_class() IS DISTINCT FROM 'fictional_fixture' THEN
    PERFORM teka_superadmin.refuse('superadmin_closed');
  END IF;
  SELECT * INTO c FROM teka_superadmin.context();
  IF c.o_user IS NULL THEN
    PERFORM teka_superadmin.refuse('superadmin_unauthenticated');
  END IF;
  a_user := c.o_user;
  a_session := c.o_session;
  IF p_proof THEN
    PERFORM 1 FROM public.auth_user u WHERE u.id = a_user FOR NO KEY UPDATE;
    PERFORM 1 FROM public.auth_session s WHERE s.id = a_session AND s.user_id = a_user FOR UPDATE;
    PERFORM 1 FROM public.auth_step_up p WHERE p.session_id = a_session AND p.user_id = a_user AND p.consumed_at IS NULL FOR UPDATE;
  END IF;
  now_ts := pg_catalog.clock_timestamp();
  st := teka_superadmin.session_status(a_user, a_session, now_ts);
  IF st <> 'ok' THEN
    PERFORM teka_superadmin.refuse(st);
  END IF;
  IF p_proof THEN
    SELECT x.security_epoch INTO ep FROM public.auth_security_state x WHERE x.user_id = a_user;
    UPDATE public.auth_step_up SET consumed_at = now_ts
     WHERE id = (SELECT p.id FROM public.auth_step_up p
                  WHERE p.session_id = a_session AND p.user_id = a_user AND p.consumed_at IS NULL AND p.security_epoch = ep
                    AND p.method = 'password_totp' AND p.verified_at <= now_ts AND p.verified_at >= now_ts - interval '600 seconds'
                  ORDER BY p.verified_at DESC LIMIT 1)
       AND consumed_at IS NULL
    RETURNING id INTO a_step_up;
    IF a_step_up IS NULL THEN
      PERFORM teka_superadmin.refuse('superadmin_step_up_required');
    END IF;
  END IF;
END;
$$;
--> statement-breakpoint

-- 4. The console's entry points (SECURITY DEFINER; EXECUTE for teka_app only) ------------------------------------
CREATE FUNCTION teka_superadmin.session_ok() RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  c record;
BEGIN
  IF public.teka_database_purpose_class() IS DISTINCT FROM 'fictional_fixture' THEN
    RETURN false;
  END IF;
  SELECT * INTO c FROM teka_superadmin.context();
  IF c.o_user IS NULL THEN
    RETURN false;
  END IF;
  RETURN teka_superadmin.session_status(c.o_user, c.o_session, pg_catalog.clock_timestamp()) = 'ok';
END;
$$;
--> statement-breakpoint
-- 3b. V1 household aggregates, owned by teka_authz (see header, point 4). Each refuses outside a console definer.
CREATE FUNCTION teka_superadmin.authz_counts() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  -- Gate (inlined: teka_authz has no USAGE on this schema): only inside a console definer of THIS transaction.
  IF pg_catalog.pg_current_xact_id_if_assigned() IS NULL
     OR pg_catalog.current_setting('teka_superadmin.reading', true) IS DISTINCT FROM pg_catalog.pg_current_xact_id_if_assigned()::text THEN
    RAISE EXCEPTION 'superadmin request refused (superadmin_closed)' USING ERRCODE = 'TKS01', CONSTRAINT = 'superadmin_closed';
  END IF;
  RETURN pg_catalog.jsonb_build_object(
    'householdsActive', (SELECT count(*) FROM public.household h WHERE h.status = 'active'),
    'householdsOther', (SELECT count(*) FROM public.household h WHERE h.status <> 'active'),
    'familyAdults', (SELECT count(DISTINCT m.user_id) FROM public.household_membership m WHERE m.status = 'active'),
    'childrenActive', (SELECT count(*) FROM public.child_profile c WHERE c.archived_at IS NULL),
    'childrenArchived', (SELECT count(*) FROM public.child_profile c WHERE c.archived_at IS NOT NULL),
    'v1EnrollmentsOpen', (SELECT count(*) FROM public.child_enrollment e WHERE e.closed_at IS NULL));
END;
$$;
--> statement-breakpoint
CREATE FUNCTION teka_superadmin.authz_households(p_after uuid, p_limit integer)
RETURNS TABLE (household_id uuid, status text, owners integer, caregivers integer, children_active integer, children_archived integer, v1_open integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  -- Gate (inlined: teka_authz has no USAGE on this schema): only inside a console definer of THIS transaction.
  IF pg_catalog.pg_current_xact_id_if_assigned() IS NULL
     OR pg_catalog.current_setting('teka_superadmin.reading', true) IS DISTINCT FROM pg_catalog.pg_current_xact_id_if_assigned()::text THEN
    RAISE EXCEPTION 'superadmin request refused (superadmin_closed)' USING ERRCODE = 'TKS01', CONSTRAINT = 'superadmin_closed';
  END IF;
  RETURN QUERY
    SELECT h.id, h.status,
           (SELECT count(*)::integer FROM public.household_membership m WHERE m.household_id = h.id AND m.status = 'active' AND m.role = 'owner'),
           (SELECT count(*)::integer FROM public.household_membership m WHERE m.household_id = h.id AND m.status = 'active' AND m.role = 'caregiver'),
           (SELECT count(*)::integer FROM public.child_profile c WHERE c.household_id = h.id AND c.archived_at IS NULL),
           (SELECT count(*)::integer FROM public.child_profile c WHERE c.household_id = h.id AND c.archived_at IS NOT NULL),
           (SELECT count(*)::integer FROM public.child_enrollment e WHERE e.household_id = h.id AND e.closed_at IS NULL)
      FROM public.household h
     WHERE p_after IS NULL OR h.id > p_after
     ORDER BY h.id
     LIMIT LEAST(GREATEST(COALESCE(p_limit, 25), 1), 50);
END;
$$;
--> statement-breakpoint
CREATE FUNCTION teka_superadmin.authz_v1_enrollments()
RETURNS TABLE (academic_year_id text, grade text, open_count integer, closed_count integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  -- Gate (inlined: teka_authz has no USAGE on this schema): only inside a console definer of THIS transaction.
  IF pg_catalog.pg_current_xact_id_if_assigned() IS NULL
     OR pg_catalog.current_setting('teka_superadmin.reading', true) IS DISTINCT FROM pg_catalog.pg_current_xact_id_if_assigned()::text THEN
    RAISE EXCEPTION 'superadmin request refused (superadmin_closed)' USING ERRCODE = 'TKS01', CONSTRAINT = 'superadmin_closed';
  END IF;
  RETURN QUERY
    SELECT e.academic_year_id, e.level, (count(*) FILTER (WHERE e.closed_at IS NULL))::integer, (count(*) FILTER (WHERE e.closed_at IS NOT NULL))::integer
      FROM public.child_enrollment e GROUP BY e.academic_year_id, e.level;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION teka_superadmin.authz_active_children_without_v1() RETURNS SETOF uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  -- Gate (inlined: teka_authz has no USAGE on this schema): only inside a console definer of THIS transaction.
  IF pg_catalog.pg_current_xact_id_if_assigned() IS NULL
     OR pg_catalog.current_setting('teka_superadmin.reading', true) IS DISTINCT FROM pg_catalog.pg_current_xact_id_if_assigned()::text THEN
    RAISE EXCEPTION 'superadmin request refused (superadmin_closed)' USING ERRCODE = 'TKS01', CONSTRAINT = 'superadmin_closed';
  END IF;
  RETURN QUERY
    SELECT c.id FROM public.child_profile c
     WHERE c.archived_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM public.child_enrollment e WHERE e.child_id = c.id AND e.closed_at IS NULL);
END;
$$;
--> statement-breakpoint
CREATE FUNCTION teka_superadmin.overview() RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  a record;
  out jsonb;
BEGIN
  SELECT * INTO a FROM teka_superadmin.actor(false);
  PERFORM teka_superadmin.begin_read();
  out := teka_superadmin.authz_counts() || pg_catalog.jsonb_build_object(
    'staffGrants', (SELECT pg_catalog.jsonb_build_object(
        'superadmin', count(*) FILTER (WHERE g.role = 'superadmin'),
        'pedagogical_admin', count(*) FILTER (WHERE g.role = 'pedagogical_admin'),
        'editorial_owner', count(*) FILTER (WHERE g.role = 'editorial_owner'))
      FROM public.staff_role_grant g WHERE g.revoked_at IS NULL),
    'staffGrantsRevoked', (SELECT count(*) FROM public.staff_role_grant g WHERE g.revoked_at IS NOT NULL),
    'v2EnrollmentsOpen', (SELECT count(*) FROM teka_v2.child_grade_enrollment e WHERE e.closed_at IS NULL),
    'editions', (SELECT count(*) FROM teka_v2_pilot.lesson_edition),
    'visibleEditions', (SELECT count(*) FROM teka_v2_pilot.visible_edition),
    'canonicalLessonVersions', (SELECT count(*) FROM teka_v2.lesson_version),
    'mediaReviewEvents', (SELECT count(*) FROM teka_superadmin.media_review_event),
    'databaseClass', public.teka_database_purpose_class());
  PERFORM teka_superadmin.end_read();
  RETURN out;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION teka_superadmin.households(p_after uuid, p_limit integer)
RETURNS TABLE (household_id uuid, status text, owners integer, caregivers integer,
               children_active integer, children_archived integer, v2_open integer, v1_open integer)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  a record;
  lim integer := LEAST(GREATEST(COALESCE(p_limit, 25), 1), 50);
BEGIN
  SELECT * INTO a FROM teka_superadmin.actor(false);
  PERFORM teka_superadmin.begin_read();
  RETURN QUERY
    SELECT h.household_id, h.status, h.owners, h.caregivers, h.children_active, h.children_archived,
           (SELECT count(*)::integer FROM teka_v2.child_grade_enrollment e WHERE e.household_id = h.household_id AND e.closed_at IS NULL),
           h.v1_open
      FROM teka_superadmin.authz_households(p_after, lim) h
     ORDER BY h.household_id;
  PERFORM teka_superadmin.end_read();
END;
$$;
--> statement-breakpoint
CREATE FUNCTION teka_superadmin.enrollment_summary()
RETURNS TABLE (source text, academic_year_id text, grade text, open_count integer, closed_count integer)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  a record;
BEGIN
  SELECT * INTO a FROM teka_superadmin.actor(false);
  PERFORM teka_superadmin.begin_read();
  RETURN QUERY
    SELECT 'v2'::text, e.academic_year_id, e.grade_code, (count(*) FILTER (WHERE e.closed_at IS NULL))::integer, (count(*) FILTER (WHERE e.closed_at IS NOT NULL))::integer
      FROM teka_v2.child_grade_enrollment e GROUP BY e.academic_year_id, e.grade_code
    UNION ALL
    SELECT 'v1'::text, v.academic_year_id, v.grade, v.open_count, v.closed_count
      FROM teka_superadmin.authz_v1_enrollments() v
    UNION ALL
    -- Active children with no open enrollment at all (neither V1 nor V2); the ids stay inside this function.
    SELECT 'none'::text, NULL::text, NULL::text, count(*)::integer, 0
      FROM teka_superadmin.authz_active_children_without_v1() c(child_id)
     WHERE NOT EXISTS (SELECT 1 FROM teka_v2.child_grade_enrollment e WHERE e.child_id = c.child_id AND e.closed_at IS NULL)
    ORDER BY 1, 2, 3;
  PERFORM teka_superadmin.end_read();
END;
$$;
--> statement-breakpoint
CREATE FUNCTION teka_superadmin.calendar_versions()
RETURNS TABLE (profile_id text, version_no integer, academic_year_id text, effective_from date, release_id text, release_status text, settings jsonb, settings_sha256 text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  a record;
BEGIN
  SELECT * INTO a FROM teka_superadmin.actor(false);
  RETURN QUERY
    SELECT v.profile_id, v.version_no, v.academic_year_id, v.effective_from, v.release_id, r.status, v.settings, v.settings_sha256
      FROM teka_v2.calendar_profile_version v JOIN teka_v2.curriculum_release r ON r.id = v.release_id
     ORDER BY v.academic_year_id, v.profile_id, v.version_no;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION teka_superadmin.lesson_inventory()
RETURNS TABLE (grade_code text, month text, editions integer, visible integer, visible_days integer, published integer, withdrawn integer, superseded integer, corrections integer)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  a record;
BEGIN
  SELECT * INTO a FROM teka_superadmin.actor(false);
  RETURN QUERY
    SELECT e.grade_code, pg_catalog.to_char(e.assignment_date, 'YYYY-MM'),
           count(*)::integer,
           (count(*) FILTER (WHERE EXISTS (SELECT 1 FROM teka_v2_pilot.visible_edition v WHERE v.edition_id = e.id)))::integer,
           (count(DISTINCT e.assignment_date) FILTER (WHERE EXISTS (SELECT 1 FROM teka_v2_pilot.visible_edition v WHERE v.edition_id = e.id)))::integer,
           (count(*) FILTER (WHERE EXISTS (SELECT 1 FROM teka_v2_pilot.edition_event x WHERE x.edition_id = e.id AND x.kind = 'published')))::integer,
           (count(*) FILTER (WHERE EXISTS (SELECT 1 FROM teka_v2_pilot.edition_event x WHERE x.edition_id = e.id AND x.kind = 'withdrawn')))::integer,
           (count(*) FILTER (WHERE EXISTS (SELECT 1 FROM teka_v2_pilot.edition_event x WHERE x.edition_id = e.id AND x.kind = 'superseded')))::integer,
           (count(*) FILTER (WHERE EXISTS (SELECT 1 FROM teka_v2_pilot.edition_event x WHERE x.edition_id = e.id AND x.kind = 'published' AND x.supersedes_edition_id IS NOT NULL)))::integer
      FROM teka_v2_pilot.lesson_edition e
     GROUP BY e.grade_code, pg_catalog.to_char(e.assignment_date, 'YYYY-MM')
     ORDER BY 2, 1;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION teka_superadmin.edition_history(p_before_at timestamptz, p_before_id uuid, p_limit integer)
RETURNS TABLE (event_id uuid, recorded_at timestamptz, kind text, lesson_key text, version_no integer, grade_code text, assignment_date date,
               slot smallint, correction boolean, resume_policy text, actor_role text, reason text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  a record;
  lim integer := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 100);
BEGIN
  SELECT * INTO a FROM teka_superadmin.actor(false);
  RETURN QUERY
    SELECT x.id, x.recorded_at, x.kind, e.lesson_key, e.version_no, e.grade_code, e.assignment_date, e.slot,
           (x.kind = 'published' AND x.supersedes_edition_id IS NOT NULL), x.resume_policy, x.actor_role, x.reason
      FROM teka_v2_pilot.edition_event x JOIN teka_v2_pilot.lesson_edition e ON e.id = x.edition_id
     WHERE p_before_at IS NULL OR (x.recorded_at, x.id) < (p_before_at, COALESCE(p_before_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid))
     ORDER BY x.recorded_at DESC, x.id DESC
     LIMIT lim;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION teka_superadmin.media_reviews()
RETURNS TABLE (media_id text, media_version integer, sha256 text, review_decision text, rights_status text, note text, recorded_at timestamptz,
               by_me boolean, event_count integer)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  a record;
BEGIN
  SELECT * INTO a FROM teka_superadmin.actor(false);
  RETURN QUERY
    SELECT DISTINCT ON (r.media_id, r.media_version, r.sha256)
           r.media_id, r.media_version, r.sha256, r.review_decision, r.rights_status, r.note, r.recorded_at, r.actor_user_id = a.a_user,
           (count(*) OVER (PARTITION BY r.media_id, r.media_version, r.sha256))::integer
      FROM teka_superadmin.media_review_event r
     ORDER BY r.media_id, r.media_version, r.sha256, r.id DESC;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION teka_superadmin.record_media_review(p_media_id text, p_version integer, p_sha256 text, p_decision text, p_rights text, p_note text, p_request_id text)
RETURNS bigint
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  a record;
  new_id bigint;
  v_note text := NULLIF(pg_catalog.btrim(COALESCE(p_note, '')), '');
BEGIN
  -- Inputs first (no lock taken for a malformed request), then the actor with its fresh proof.
  IF p_media_id IS NULL OR char_length(p_media_id) > 48 OR p_media_id !~ '^MED2-[A-Z0-9]+(-[A-Z0-9]+)*$'
     OR p_version IS NULL OR p_version NOT BETWEEN 1 AND 100000 OR p_sha256 IS NULL OR p_sha256 !~ '^[0-9a-f]{64}$'
     OR p_decision IS NULL OR p_decision NOT IN ('in_review', 'changes_requested', 'rejected', 'content_review_passed')
     OR p_rights IS NULL OR p_rights NOT IN ('unknown', 'evidence_requested', 'evidence_received_pending_owner', 'problem_reported')
     OR (v_note IS NOT NULL AND char_length(v_note) > 500)
     OR (p_request_id IS NOT NULL AND p_request_id !~ '^[A-Za-z0-9_-]{1,64}$') THEN
    PERFORM teka_superadmin.refuse('superadmin_invalid');
  END IF;
  SELECT * INTO a FROM teka_superadmin.actor(true);
  INSERT INTO teka_superadmin.media_review_event (recorded_at, media_id, media_version, sha256, review_decision, rights_status, note, actor_user_id, step_up_id, request_id)
  VALUES (pg_catalog.statement_timestamp(), p_media_id, p_version, p_sha256, p_decision, p_rights, v_note, a.a_user, a.a_step_up, p_request_id)
  RETURNING id INTO new_id;
  INSERT INTO public.audit_event (actor_type, actor_user_id, action, target_type, target_id, outcome, request_id, metadata)
  VALUES ('adult', a.a_user, 'superadmin.media_review.record', 'media_version', p_media_id || '@' || p_version::text, 'success', p_request_id,
          pg_catalog.jsonb_build_object('reviewEventId', new_id, 'sha256', p_sha256, 'decision', p_decision, 'rights', p_rights,
                                        'stepUp', a.a_step_up, 'note', v_note IS NOT NULL, 'rightsCleared', false));
  RETURN new_id;
END;
$$;
--> statement-breakpoint

-- 5. Policy: V2 enrollment counts read teka_v2.child_grade_enrollment only while a console definer runs ----------
CREATE POLICY child_grade_enrollment_superadmin_aggregate ON teka_v2.child_grade_enrollment FOR SELECT TO teka_migrator USING (teka_superadmin.reading());
--> statement-breakpoint

-- 6. Privileges ------------------------------------------------------------------------------------------------
REVOKE ALL ON FUNCTION teka_superadmin.refuse_change(), teka_superadmin.refuse(text), teka_superadmin.reading(), teka_superadmin.begin_read(),
  teka_superadmin.end_read(), teka_superadmin.session_status(uuid, uuid, timestamptz), teka_superadmin.context(), teka_superadmin.actor(boolean),
  teka_superadmin.session_ok(), teka_superadmin.overview(), teka_superadmin.households(uuid, integer), teka_superadmin.enrollment_summary(),
  teka_superadmin.calendar_versions(), teka_superadmin.lesson_inventory(), teka_superadmin.edition_history(timestamptz, uuid, integer),
  teka_superadmin.media_reviews(), teka_superadmin.record_media_review(text, integer, text, text, text, text, text),
  teka_superadmin.authz_counts(), teka_superadmin.authz_households(uuid, integer),
  teka_superadmin.authz_v1_enrollments(), teka_superadmin.authz_active_children_without_v1() FROM PUBLIC;
--> statement-breakpoint
-- The 4 aggregate helpers become teka_authz's, executable by the console definers' owner only. As in
-- 0004 / 0006 / 0012: USAGE + CREATE on the schema are granted for the ownership change only and revoked at once.
-- The EXECUTE grant to the migrator must come from the NEW owner (a self-grant of the old owner does not survive the
-- ownership change): the migrator SETs ROLE teka_authz (its SET-only membership of 0004) for that one statement.
GRANT USAGE, CREATE ON SCHEMA teka_superadmin TO teka_authz;
--> statement-breakpoint
ALTER FUNCTION teka_superadmin.authz_counts() OWNER TO teka_authz;
--> statement-breakpoint
ALTER FUNCTION teka_superadmin.authz_households(uuid, integer) OWNER TO teka_authz;
--> statement-breakpoint
ALTER FUNCTION teka_superadmin.authz_v1_enrollments() OWNER TO teka_authz;
--> statement-breakpoint
ALTER FUNCTION teka_superadmin.authz_active_children_without_v1() OWNER TO teka_authz;
--> statement-breakpoint
SET LOCAL ROLE teka_authz;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION teka_superadmin.authz_counts(), teka_superadmin.authz_households(uuid, integer),
  teka_superadmin.authz_v1_enrollments(), teka_superadmin.authz_active_children_without_v1() TO teka_migrator;
--> statement-breakpoint
RESET ROLE;
--> statement-breakpoint
REVOKE USAGE, CREATE ON SCHEMA teka_superadmin FROM teka_authz;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION teka_superadmin.session_ok(), teka_superadmin.overview(), teka_superadmin.households(uuid, integer),
  teka_superadmin.enrollment_summary(), teka_superadmin.calendar_versions(), teka_superadmin.lesson_inventory(),
  teka_superadmin.edition_history(timestamptz, uuid, integer), teka_superadmin.media_reviews(),
  teka_superadmin.record_media_review(text, integer, text, text, text, text, text) TO teka_app;
--> statement-breakpoint

-- 7. Self-check ----------------------------------------------------------------------------------------------------
DO $$
DECLARE
  bad int;
BEGIN
  -- Exactly 9 definers owned by the migrator, search_path pinned, executable by teka_app, never by PUBLIC,
  -- teka_editor or teka_authz; the 8 helpers are invokers nobody but the owner may execute.
  SELECT count(*) INTO bad FROM pg_catalog.pg_proc p
   WHERE p.pronamespace = 'teka_superadmin'::pg_catalog.regnamespace AND NOT p.proname LIKE 'authz\_%'
     AND (pg_catalog.pg_get_userbyid(p.proowner) <> current_user OR p.proconfig IS NULL OR NOT ('search_path=pg_catalog, pg_temp' = ANY (p.proconfig))
          OR pg_catalog.has_function_privilege('public', p.oid, 'EXECUTE')
          OR pg_catalog.has_function_privilege('teka_editor', p.oid, 'EXECUTE') OR pg_catalog.has_function_privilege('teka_authz', p.oid, 'EXECUTE')
          OR (p.prosecdef <> pg_catalog.has_function_privilege('teka_app', p.oid, 'EXECUTE')));
  IF bad <> 0 THEN
    RAISE EXCEPTION 'migration 0030 function check failed (% function(s))', bad;
  END IF;
  IF (SELECT count(*) FROM pg_catalog.pg_proc p WHERE p.pronamespace = 'teka_superadmin'::pg_catalog.regnamespace AND p.prosecdef AND NOT p.proname LIKE 'authz\_%') <> 9
     OR (SELECT count(*) FROM pg_catalog.pg_proc p WHERE p.pronamespace = 'teka_superadmin'::pg_catalog.regnamespace) <> 21 THEN
    RAISE EXCEPTION 'migration 0030 function inventory check failed';
  END IF;
  -- The 4 authz_* definers: owner teka_authz, pinned search_path, executable by the migrator ONLY (never PUBLIC,
  -- teka_app, teka_editor).
  SELECT count(*) INTO bad FROM pg_catalog.pg_proc p
   WHERE p.pronamespace = 'teka_superadmin'::pg_catalog.regnamespace AND p.proname LIKE 'authz\_%'
     AND (pg_catalog.pg_get_userbyid(p.proowner) <> 'teka_authz' OR p.proconfig IS NULL OR NOT ('search_path=pg_catalog, pg_temp' = ANY (p.proconfig))
          OR pg_catalog.has_function_privilege('public', p.oid, 'EXECUTE') OR pg_catalog.has_function_privilege('teka_app', p.oid, 'EXECUTE')
          OR pg_catalog.has_function_privilege('teka_editor', p.oid, 'EXECUTE')
          OR NOT p.prosecdef OR NOT pg_catalog.has_function_privilege(current_user, p.oid, 'EXECUTE'));
  IF bad <> 0 OR (SELECT count(*) FROM pg_catalog.pg_proc p WHERE p.pronamespace = 'teka_superadmin'::pg_catalog.regnamespace AND p.proname LIKE 'authz\_%') <> 4 THEN
    RAISE EXCEPTION 'migration 0030 authz helper check failed';
  END IF;
  -- teka_app reads nothing of the schema directly.
  IF pg_catalog.has_any_column_privilege('teka_app', 'teka_superadmin.media_review_event', 'SELECT')
     OR pg_catalog.has_any_column_privilege('teka_app', 'teka_superadmin.media_review_event', 'INSERT')
     OR pg_catalog.has_table_privilege('teka_app', 'teka_superadmin.media_review_event', 'DELETE')
     OR pg_catalog.has_schema_privilege('teka_app', 'teka_superadmin', 'CREATE')
     OR pg_catalog.has_schema_privilege('public', 'teka_superadmin', 'USAGE')
     OR pg_catalog.has_schema_privilege('teka_editor', 'teka_superadmin', 'USAGE') OR pg_catalog.has_schema_privilege('teka_authz', 'teka_superadmin', 'USAGE') THEN
    RAISE EXCEPTION 'migration 0030 privilege check failed';
  END IF;
  -- One policy for the migrator, on teka_v2.child_grade_enrollment, SELECT, keyed on reading(); none in public.
  IF (SELECT count(*) FROM pg_catalog.pg_policies WHERE 'teka_migrator' = ANY (roles)) <> 1
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_policies WHERE 'teka_migrator' = ANY (roles) AND schemaname = 'teka_v2' AND tablename = 'child_grade_enrollment')
     OR pg_catalog.has_schema_privilege('teka_authz', 'teka_superadmin', 'CREATE')
     OR EXISTS (SELECT 1 FROM pg_catalog.pg_policies WHERE 'teka_migrator' = ANY (roles) AND (cmd <> 'SELECT' OR qual <> 'teka_superadmin.reading()')) THEN
    RAISE EXCEPTION 'migration 0030 policy check failed';
  END IF;
  IF public.teka_schema_release() IS DISTINCT FROM '0023_production_purpose' THEN
    RAISE EXCEPTION 'migration 0030 must leave the readiness marker unchanged';
  END IF;
END
$$;
