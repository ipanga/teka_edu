-- TEKA V2 Phase 03 (task B) forward migration 0025 (hand-written; the DDL of section 1 mirrors
-- src/server/db/schema/v2-pilot.ts name for name). Applied by scripts/db/migrate.ts (local) as
-- teka_migrator inside the single migrator transaction.
-- AUTHORED, NOT APPLIED: Codex reviews this exact SQL before it is executed anywhere. Production is
-- NOT approved, and the pilot is structurally ineligible there (see AUTHORITY).
--
-- WHAT IT ADDS: one dedicated schema, teka_v2_pilot, owned by teka_migrator, isolating the V2 pilot's
-- editorial publication and family progress from the Phase 02 foundations (teka_v2 is NOT revised):
--   * runtime_toggle   - three pilot switches, all default false (deny);
--   * lesson_edition   - immutable, validated lesson editorial versions (fictional fixture content only)
--                        routed to ONE (calendar profile version, grade, September date, slot), based on a
--                        published Phase 02 lesson version and/or objective version of a published release;
--   * edition_event    - append-only audit of publication, withdrawal and supersession;
--   * visible_edition  - the separate visible pointer: at most one live edition per route;
--   * lesson_attempt   - private, enrollment-linked attempts (FORCE RLS): idempotent keyed start
--                        (UNIQUE enrollment + start key), at most one in-progress attempt per route, any
--                        number of finished attempts per edition (replays are new rows; finished rows are
--                        immutable), monotonic revision (compare-and-set), cursor, bounded state, summary;
--   * attempt_event    - append-only attempt history, one row per revision (FORCE RLS).
-- docs/v2-phase03/STORAGE.md is the interface reference.
--
-- WHAT IT DOES NOT CHANGE: no object of schema public or teka_v2 is created, replaced, altered,
-- re-granted or re-owned; public.teka_schema_release() keeps answering '0023_production_purpose';
-- teka_editor keeps exactly its 13 definers; teka_authz gains nothing. The only catalog side effects
-- outside teka_v2_pilot are the INTERNAL referential-integrity triggers PostgreSQL attaches to the
-- referenced teka_v2 tables (grade, curriculum_release, calendar_profile_version, lesson_version,
-- objective_version, child_grade_enrollment) for the pilot's foreign keys. Rollback compatibility:
-- DROP SCHEMA teka_v2_pilot CASCADE restores the exact 0024 catalog.
--
-- AUTHORITY.
--   * Editorial writes are made by teka_app under RLS, column INSERT only: a verified MFA editorial
--     staff actor (the EXISTING public.teka_editorial_roles() probe: validated request context bound to
--     the transaction, live password_totp staff_absolute session, 8 h / 30 min, credential version,
--     unrevoked grant) AND the pilot toggle staff_editorial AND a database whose EXISTING purpose class
--     public.teka_database_purpose_class() is exactly 'fictional_fixture' (a disposable test database).
--     canonical_local / canonical_rehearsal / canonical_production are never eligible. Every edition
--     row is CHECKed content_origin = 'fictional_fixture'.
--   * Publication needs editorial_owner; withdrawal pedagogical_admin or editorial_owner.
--   * The ONLY SECURITY DEFINER functions are four TRIGGER functions owned by teka_migrator (a trigger
--     function cannot be called directly; nobody holds EXECUTE on them). They validate rows against
--     teka_v2 / pilot facts the caller may not see and maintain the visible pointer. They read no
--     FORCE-RLS table and call only public.teka_jsonb_sha256 (owned by teka_migrator).
--   * Family reads and writes go through the EXISTING V1 helpers as teka_app: public.teka_ctx_user()
--     (restated as a RESTRICTIVE policy), public.teka_rls_can_read_child / teka_rls_can_record_child
--     (owner, or caregiver with an unrevoked grant, of an active membership of an active household),
--     plus the teka_v2.child_grade_enrollment sidecar's own row-level security (open enrollment,
--     non-archived child, matching grade and calendar profile version).

-- 0. Preconditions ---------------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'teka_app' AND rolcanlogin AND NOT rolsuper AND NOT rolbypassrls)
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'teka_editor' AND NOT rolcanlogin AND NOT rolsuper AND NOT rolbypassrls AND NOT rolinherit)
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'teka_authz' AND NOT rolcanlogin AND NOT rolsuper AND NOT rolbypassrls AND NOT rolinherit) THEN
    RAISE EXCEPTION 'roles teka_app / teka_editor / teka_authz are missing or have unexpected attributes';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = current_user AND (rolsuper OR rolbypassrls)) THEN
    RAISE EXCEPTION 'migrations must run as the non-superuser, non-BYPASSRLS migrator role';
  END IF;
  IF pg_catalog.pg_has_role('teka_app', 'teka_authz', 'MEMBER') OR pg_catalog.pg_has_role('teka_app', 'teka_migrator', 'MEMBER')
     OR pg_catalog.pg_has_role('teka_app', 'teka_editor', 'MEMBER') THEN
    RAISE EXCEPTION 'teka_app must not be a member of teka_authz, teka_editor or teka_migrator';
  END IF;
  IF pg_catalog.to_regnamespace('teka_v2_pilot') IS NOT NULL OR pg_catalog.to_regnamespace('teka_v2') IS NULL
     OR pg_catalog.to_regclass('teka_v2.child_grade_enrollment') IS NULL OR pg_catalog.to_regclass('teka_v2.lesson_version') IS NULL
     OR pg_catalog.to_regclass('teka_v2.objective_version') IS NULL OR pg_catalog.to_regclass('teka_v2.calendar_profile_version') IS NULL
     OR pg_catalog.to_regclass('teka_v2.daily_assignment') IS NULL OR pg_catalog.to_regclass('teka_v2.published_release') IS NULL
     OR pg_catalog.to_regprocedure('public.teka_schema_release()') IS NULL OR pg_catalog.to_regprocedure('public.teka_editorial_roles()') IS NULL
     OR pg_catalog.to_regprocedure('public.teka_database_purpose_class()') IS NULL OR pg_catalog.to_regprocedure('public.teka_ctx_user()') IS NULL
     OR pg_catalog.to_regprocedure('public.teka_rls_can_read_child(uuid,uuid)') IS NULL OR pg_catalog.to_regprocedure('public.teka_rls_can_record_child(uuid,uuid)') IS NULL
     OR pg_catalog.to_regprocedure('public.teka_jsonb_sha256(jsonb)') IS NULL THEN
    RAISE EXCEPTION 'migration 0025 applies on top of 0024 exactly once';
  END IF;
  IF public.teka_schema_release() IS DISTINCT FROM '0023_production_purpose' THEN
    RAISE EXCEPTION 'migration 0025 expects the 0023 readiness marker (unchanged by 0024)';
  END IF;
  -- The reused predicates are already executable / readable by the runtime role: nothing to grant outside teka_v2_pilot.
  IF NOT pg_catalog.has_function_privilege('teka_app', 'public.teka_editorial_roles()', 'EXECUTE')
     OR NOT pg_catalog.has_function_privilege('teka_app', 'public.teka_database_purpose_class()', 'EXECUTE')
     OR NOT pg_catalog.has_function_privilege('teka_app', 'public.teka_ctx_user()', 'EXECUTE')
     OR NOT pg_catalog.has_function_privilege('teka_app', 'public.teka_rls_can_read_child(uuid,uuid)', 'EXECUTE')
     OR NOT pg_catalog.has_function_privilege('teka_app', 'public.teka_rls_can_record_child(uuid,uuid)', 'EXECUTE')
     OR NOT pg_catalog.has_function_privilege('teka_app', 'public.teka_jsonb_sha256(jsonb)', 'EXECUTE')
     OR NOT pg_catalog.has_function_privilege(current_user, 'public.teka_jsonb_sha256(jsonb)', 'EXECUTE')
     OR NOT pg_catalog.has_schema_privilege('teka_app', 'teka_v2', 'USAGE')
     OR NOT pg_catalog.has_table_privilege('teka_app', 'teka_v2.child_grade_enrollment', 'SELECT')
     OR NOT pg_catalog.has_table_privilege('teka_app', 'public.child_profile', 'SELECT') THEN
    RAISE EXCEPTION 'the reused V1 / V2 predicates are not available to teka_app as reviewed';
  END IF;
END
$$;
--> statement-breakpoint
CREATE SCHEMA teka_v2_pilot;
--> statement-breakpoint
REVOKE ALL ON SCHEMA teka_v2_pilot FROM PUBLIC;
--> statement-breakpoint
COMMENT ON SCHEMA teka_v2_pilot IS 'TEKA V2 Phase 03 pilot (0025): fixture-only lesson editions, their publication audit and visible pointer, private enrollment-linked attempts. docs/v2-phase03/STORAGE.md';
--> statement-breakpoint

-- 1. Tables (the Drizzle definitions of src/server/db/schema/v2-pilot.ts) ---------------------------
CREATE TABLE teka_v2_pilot.runtime_toggle (
  id smallint PRIMARY KEY DEFAULT 1,
  staff_editorial boolean DEFAULT false NOT NULL,
  family_read boolean DEFAULT false NOT NULL,
  family_progress boolean DEFAULT false NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT runtime_toggle_singleton CHECK (id = 1)
);
--> statement-breakpoint
CREATE TABLE teka_v2_pilot.lesson_edition (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lesson_key text NOT NULL,
  version_no integer NOT NULL,
  grade_code text NOT NULL,
  academic_year_id text NOT NULL,
  year_start date NOT NULL,
  year_end date NOT NULL,
  calendar_profile_version_id uuid NOT NULL,
  assignment_date date NOT NULL,
  slot smallint NOT NULL,
  source_release_id text NOT NULL,
  base_lesson_version_id uuid,
  objective_version_id uuid,
  content_origin text NOT NULL,
  template_ref text NOT NULL,
  schema_ref text NOT NULL,
  content jsonb NOT NULL,
  content_sha256 text NOT NULL,
  activity_count smallint NOT NULL,
  created_by_user_id uuid NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT lesson_edition_grade_fk FOREIGN KEY (grade_code) REFERENCES teka_v2.grade (code) ON DELETE RESTRICT,
  CONSTRAINT lesson_edition_calendar_fk FOREIGN KEY (calendar_profile_version_id, academic_year_id, year_start, year_end)
    REFERENCES teka_v2.calendar_profile_version (id, academic_year_id, year_start, year_end) ON DELETE RESTRICT,
  CONSTRAINT lesson_edition_source_release_fk FOREIGN KEY (source_release_id, academic_year_id)
    REFERENCES teka_v2.curriculum_release (id, academic_year_id) ON DELETE RESTRICT,
  CONSTRAINT lesson_edition_base_lesson_fk FOREIGN KEY (base_lesson_version_id, grade_code) REFERENCES teka_v2.lesson_version (id, grade_code) ON DELETE RESTRICT,
  CONSTRAINT lesson_edition_objective_fk FOREIGN KEY (objective_version_id, grade_code) REFERENCES teka_v2.objective_version (id, grade_code) ON DELETE RESTRICT,
  CONSTRAINT lesson_edition_version_key UNIQUE (lesson_key, version_no),
  CONSTRAINT lesson_edition_route_key UNIQUE (id, grade_code, calendar_profile_version_id, assignment_date, slot),
  CONSTRAINT lesson_edition_lesson_key_format CHECK (lesson_key ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{1,95}$'),
  CONSTRAINT lesson_edition_version_no_check CHECK (version_no between 1 and 1000),
  CONSTRAINT lesson_edition_date_in_year CHECK (assignment_date between year_start and year_end),
  CONSTRAINT lesson_edition_pilot_window CHECK (extract(month from assignment_date) = 9),
  CONSTRAINT lesson_edition_slot_check CHECK (slot between 1 and 4),
  CONSTRAINT lesson_edition_basis_check CHECK (base_lesson_version_id is not null or objective_version_id is not null),
  CONSTRAINT lesson_edition_origin_check CHECK (content_origin = 'fictional_fixture'),
  CONSTRAINT lesson_edition_template_ref_check CHECK (template_ref ~ '^[a-z0-9][a-z0-9.-]{1,63}/[0-9]{1,4}$'),
  CONSTRAINT lesson_edition_schema_ref_check CHECK (schema_ref ~ '^[a-z0-9][a-z0-9.-]{1,63}/[0-9]{1,4}$'),
  CONSTRAINT lesson_edition_content_check CHECK (jsonb_typeof(content) = 'object' and octet_length(content::text) <= 65536),
  CONSTRAINT lesson_edition_sha256_check CHECK (content_sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT lesson_edition_activity_count_check CHECK (activity_count between 1 and 32)
);
--> statement-breakpoint
CREATE INDEX lesson_edition_route_idx ON teka_v2_pilot.lesson_edition USING btree (calendar_profile_version_id, grade_code, assignment_date, slot);
--> statement-breakpoint
CREATE TABLE teka_v2_pilot.edition_event (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  edition_id uuid NOT NULL,
  seq integer DEFAULT 0 NOT NULL,
  kind text NOT NULL,
  content_sha256 text NOT NULL,
  supersedes_edition_id uuid,
  resume_policy text,
  reason text,
  actor_user_id uuid NOT NULL,
  actor_role text NOT NULL,
  recorded_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT edition_event_edition_fk FOREIGN KEY (edition_id) REFERENCES teka_v2_pilot.lesson_edition (id) ON DELETE RESTRICT,
  CONSTRAINT edition_event_supersedes_fk FOREIGN KEY (supersedes_edition_id) REFERENCES teka_v2_pilot.lesson_edition (id) ON DELETE RESTRICT,
  CONSTRAINT edition_event_seq_key UNIQUE (edition_id, seq),
  CONSTRAINT edition_event_once_key UNIQUE (edition_id, kind),
  CONSTRAINT edition_event_seq_check CHECK (seq >= 1),
  CONSTRAINT edition_event_kind_check CHECK (kind in ('published', 'withdrawn', 'superseded')),
  CONSTRAINT edition_event_sha256_check CHECK (content_sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT edition_event_resume_policy_check CHECK (resume_policy is null or resume_policy in ('resume_allowed', 'closed')),
  CONSTRAINT edition_event_reason_check CHECK (reason is null or (char_length(reason) between 1 and 500 and reason = btrim(reason))),
  CONSTRAINT edition_event_actor_role_check CHECK (actor_role in ('pedagogical_admin', 'editorial_owner')),
  CONSTRAINT edition_event_shape CHECK (case kind
    when 'published' then (supersedes_edition_id is null) = (resume_policy is null) and supersedes_edition_id is distinct from edition_id
    when 'withdrawn' then supersedes_edition_id is null and resume_policy is not null and reason is not null
    when 'superseded' then supersedes_edition_id is null and resume_policy is not null
    else false end)
);
--> statement-breakpoint
CREATE TABLE teka_v2_pilot.visible_edition (
  calendar_profile_version_id uuid NOT NULL,
  grade_code text NOT NULL,
  assignment_date date NOT NULL,
  slot smallint NOT NULL,
  edition_id uuid NOT NULL,
  published_event_id uuid NOT NULL,
  published_at timestamp with time zone NOT NULL,
  CONSTRAINT visible_edition_pkey PRIMARY KEY (calendar_profile_version_id, grade_code, assignment_date, slot),
  CONSTRAINT visible_edition_route_fk FOREIGN KEY (edition_id, grade_code, calendar_profile_version_id, assignment_date, slot)
    REFERENCES teka_v2_pilot.lesson_edition (id, grade_code, calendar_profile_version_id, assignment_date, slot) ON DELETE RESTRICT,
  CONSTRAINT visible_edition_event_fk FOREIGN KEY (published_event_id) REFERENCES teka_v2_pilot.edition_event (id) ON DELETE RESTRICT,
  CONSTRAINT visible_edition_edition_key UNIQUE (edition_id)
);
--> statement-breakpoint
-- Several attempts per (enrollment, edition) are allowed: a completed run is kept as-is and a replay is a
-- NEW row. The idempotent start is lesson_attempt_idempotency_key (enrollment, start_key); the partial
-- index lesson_attempt_one_open_uq keeps at most one in-progress attempt per (enrollment, route).
CREATE TABLE teka_v2_pilot.lesson_attempt (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL,
  child_id uuid NOT NULL,
  enrollment_id uuid NOT NULL,
  edition_id uuid NOT NULL,
  grade_code text NOT NULL,
  calendar_profile_version_id uuid NOT NULL,
  assignment_date date NOT NULL,
  slot smallint NOT NULL,
  start_key text NOT NULL,
  revision integer DEFAULT 1 NOT NULL,
  state text DEFAULT 'in_progress' NOT NULL,
  cursor smallint DEFAULT 0 NOT NULL,
  progress jsonb NOT NULL,
  summary jsonb,
  last_mutation_key text NOT NULL,
  last_mutation_sha256 text NOT NULL,
  created_by_user_id uuid NOT NULL,
  last_updated_by_user_id uuid NOT NULL,
  started_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  finished_at timestamp with time zone,
  CONSTRAINT lesson_attempt_enrollment_fk FOREIGN KEY (enrollment_id) REFERENCES teka_v2.child_grade_enrollment (id) ON DELETE CASCADE,
  CONSTRAINT lesson_attempt_edition_fk FOREIGN KEY (edition_id, grade_code, calendar_profile_version_id, assignment_date, slot)
    REFERENCES teka_v2_pilot.lesson_edition (id, grade_code, calendar_profile_version_id, assignment_date, slot) ON DELETE RESTRICT,
  CONSTRAINT lesson_attempt_idempotency_key UNIQUE (enrollment_id, start_key),
  CONSTRAINT lesson_attempt_scope_key UNIQUE (id, household_id, child_id),
  CONSTRAINT lesson_attempt_start_key_format CHECK (start_key ~ '^[A-Za-z0-9_-]{16,80}$'),
  CONSTRAINT lesson_attempt_mutation_key_format CHECK (last_mutation_key ~ '^[A-Za-z0-9_-]{16,80}$'),
  CONSTRAINT lesson_attempt_mutation_sha256_check CHECK (last_mutation_sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT lesson_attempt_revision_check CHECK (revision between 1 and 100000),
  CONSTRAINT lesson_attempt_state_check CHECK (state in ('in_progress', 'completed', 'ended')),
  CONSTRAINT lesson_attempt_cursor_check CHECK (cursor between 0 and 32),
  CONSTRAINT lesson_attempt_slot_check CHECK (slot between 1 and 4),
  CONSTRAINT lesson_attempt_progress_check CHECK (jsonb_typeof(progress) = 'object' and octet_length(progress::text) <= 16384
    and (progress->>'schema') IS NOT DISTINCT FROM 'teka-v2-pilot-progress/1'),
  CONSTRAINT lesson_attempt_summary_check CHECK ((state = 'in_progress') = (summary is null) and (summary is null or (jsonb_typeof(summary) = 'object'
    and octet_length(summary::text) <= 4096 and (summary->>'schema') IS NOT DISTINCT FROM 'teka-v2-pilot-summary/1'))),
  CONSTRAINT lesson_attempt_finish_consistency CHECK ((state = 'in_progress') = (finished_at is null))
);
--> statement-breakpoint
CREATE UNIQUE INDEX lesson_attempt_one_open_uq ON teka_v2_pilot.lesson_attempt USING btree (enrollment_id, calendar_profile_version_id, grade_code, assignment_date, slot)
  WHERE state = 'in_progress';
--> statement-breakpoint
CREATE INDEX lesson_attempt_household_child_idx ON teka_v2_pilot.lesson_attempt USING btree (household_id, child_id);
--> statement-breakpoint
CREATE INDEX lesson_attempt_edition_idx ON teka_v2_pilot.lesson_attempt USING btree (edition_id);
--> statement-breakpoint
CREATE TABLE teka_v2_pilot.attempt_event (
  attempt_id uuid NOT NULL,
  household_id uuid NOT NULL,
  child_id uuid NOT NULL,
  revision integer NOT NULL,
  kind text NOT NULL,
  state text NOT NULL,
  cursor smallint NOT NULL,
  mutation_key text NOT NULL,
  payload_sha256 text NOT NULL,
  recorded_by_user_id uuid NOT NULL,
  recorded_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT attempt_event_pkey PRIMARY KEY (attempt_id, revision),
  CONSTRAINT attempt_event_attempt_fk FOREIGN KEY (attempt_id, household_id, child_id)
    REFERENCES teka_v2_pilot.lesson_attempt (id, household_id, child_id) ON DELETE CASCADE,
  CONSTRAINT attempt_event_mutation_key UNIQUE (attempt_id, mutation_key),
  CONSTRAINT attempt_event_kind_check CHECK (kind in ('started', 'progressed', 'finished')),
  CONSTRAINT attempt_event_state_check CHECK (state in ('in_progress', 'completed', 'ended')),
  CONSTRAINT attempt_event_shape CHECK ((kind = 'started') = (revision = 1) and (kind = 'finished') = (state <> 'in_progress')),
  CONSTRAINT attempt_event_revision_check CHECK (revision between 1 and 100000),
  CONSTRAINT attempt_event_cursor_check CHECK (cursor between 0 and 32),
  CONSTRAINT attempt_event_mutation_key_format CHECK (mutation_key ~ '^[A-Za-z0-9_-]{16,80}$'),
  CONSTRAINT attempt_event_payload_sha256_check CHECK (payload_sha256 ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE INDEX attempt_event_household_child_idx ON teka_v2_pilot.attempt_event USING btree (household_id, child_id);
--> statement-breakpoint
COMMENT ON TABLE teka_v2_pilot.runtime_toggle IS 'Pilot switches (one row, id 1), migrator-controlled, every switch false by default.';
--> statement-breakpoint
COMMENT ON TABLE teka_v2_pilot.lesson_edition IS 'Immutable fixture lesson editorial versions; one route (calendar profile version, grade, September date, slot) per lesson_key.';
--> statement-breakpoint
COMMENT ON TABLE teka_v2_pilot.edition_event IS 'Append-only audit: published (editorial_owner), withdrawn (staff), superseded (written by the publication trigger).';
--> statement-breakpoint
COMMENT ON TABLE teka_v2_pilot.visible_edition IS 'The visible pointer: the one live edition of each route, maintained by teka_v2_pilot.edition_event_after() only.';
--> statement-breakpoint
COMMENT ON TABLE teka_v2_pilot.lesson_attempt IS 'Household zone (FORCE RLS): idempotent keyed start per enrollment, at most one in-progress attempt per route, replays are new rows, compare-and-set revision, finished rows immutable.';
--> statement-breakpoint
COMMENT ON TABLE teka_v2_pilot.attempt_event IS 'Household zone (FORCE RLS): append-only attempt history, exactly one row per attempt revision.';
--> statement-breakpoint

-- 2. Guards ------------------------------------------------------------------------------------------
-- 2a. SECURITY INVOKER helpers (owner teka_migrator).
CREATE FUNCTION teka_v2_pilot.refuse_change() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  RAISE EXCEPTION 'teka_v2_pilot.% rows are immutable (%)', TG_TABLE_NAME, TG_OP USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_pilot_immutable_row';
END;
$$;
--> statement-breakpoint
CREATE FUNCTION teka_v2_pilot.toggle_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'the pilot toggle row is never deleted' USING ERRCODE = '23514', CONSTRAINT = 'runtime_toggle_singleton';
  END IF;
  NEW.updated_at := pg_catalog.clock_timestamp();
  RETURN NEW;
END;
$$;
--> statement-breakpoint
-- Whether a Phase 02 release is published (published content never changes again). NULL: false.
CREATE FUNCTION teka_v2_pilot.release_published(p_release text) RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT coalesce((SELECT r.status = 'published' FROM teka_v2.curriculum_release r WHERE r.id = p_release), false)
$$;
--> statement-breakpoint
-- 2b. lesson_edition: insert-only. Sequential versions per lesson_key (compare-and-set on version_no
-- under a per-lesson advisory lock), one route per lesson_key, digest bound to the JSON, activity count
-- bound to content.activities, an active grade, and every Phase 02 reference in a PUBLISHED release
-- (calendar version on or after its effective date). SECURITY DEFINER: the staff caller may not see
-- teka_v2 rows (toggles), the validation must.
CREATE FUNCTION teka_v2_pilot.edition_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  prev record;
  next_no integer;
  cal record;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'teka_v2_pilot.lesson_edition rows are immutable versions (%)', TG_OP USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_pilot_immutable_row';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('teka.v2pilot.lesson:' || NEW.lesson_key, 0));
  SELECT coalesce(max(e.version_no), 0) + 1 INTO next_no FROM teka_v2_pilot.lesson_edition e WHERE e.lesson_key = NEW.lesson_key;
  IF NEW.version_no IS DISTINCT FROM next_no THEN
    RAISE EXCEPTION 'lesson % expects version %', NEW.lesson_key, next_no USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_pilot_edition_stale';
  END IF;
  SELECT e.grade_code, e.calendar_profile_version_id, e.assignment_date, e.slot INTO prev
    FROM teka_v2_pilot.lesson_edition e WHERE e.lesson_key = NEW.lesson_key ORDER BY e.version_no LIMIT 1;
  IF FOUND THEN
    IF (prev.grade_code, prev.calendar_profile_version_id, prev.assignment_date, prev.slot)
       IS DISTINCT FROM (NEW.grade_code, NEW.calendar_profile_version_id, NEW.assignment_date, NEW.slot) THEN
      RAISE EXCEPTION 'every version of lesson % keeps its route', NEW.lesson_key USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_pilot_edition_route';
    END IF;
  END IF;
  IF NEW.content_sha256 IS DISTINCT FROM public.teka_jsonb_sha256(NEW.content) THEN
    RAISE EXCEPTION 'an edition digest is the SHA-256 of its content' USING ERRCODE = '23514', CONSTRAINT = 'lesson_edition_sha256_bound';
  END IF;
  IF (CASE WHEN pg_catalog.jsonb_typeof(NEW.content->'activities') = 'array'
           THEN pg_catalog.jsonb_array_length(NEW.content->'activities') <> NEW.activity_count ELSE true END) THEN
    RAISE EXCEPTION 'activity_count is the length of content.activities' USING ERRCODE = '23514', CONSTRAINT = 'lesson_edition_activity_count_bound';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM teka_v2.grade g WHERE g.code = NEW.grade_code AND g.active) THEN
    RAISE EXCEPTION 'grade % is not active', NEW.grade_code USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_pilot_grade_inactive';
  END IF;
  SELECT c.release_id, c.effective_from INTO cal FROM teka_v2.calendar_profile_version c WHERE c.id = NEW.calendar_profile_version_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'unknown calendar profile version' USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_pilot_foundation_unpublished';
  END IF;
  IF NOT teka_v2_pilot.release_published(cal.release_id) OR NEW.assignment_date < cal.effective_from
     OR NOT teka_v2_pilot.release_published(NEW.source_release_id)
     OR (NEW.base_lesson_version_id IS NOT NULL
         AND NOT teka_v2_pilot.release_published((SELECT l.release_id FROM teka_v2.lesson_version l WHERE l.id = NEW.base_lesson_version_id)))
     OR (NEW.objective_version_id IS NOT NULL
         AND NOT teka_v2_pilot.release_published((SELECT o.release_id FROM teka_v2.objective_version o WHERE o.id = NEW.objective_version_id))) THEN
    RAISE EXCEPTION 'an edition references published Phase 02 rows only (calendar on or after its effective date)'
      USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_pilot_foundation_unpublished';
  END IF;
  NEW.created_at := pg_catalog.clock_timestamp();
  RETURN NEW;
END;
$$;
--> statement-breakpoint
-- 2c. edition_event: append-only state machine per edition, serialised per ROUTE (advisory lock, then
-- the pointer row FOR UPDATE). draft (no event) -> published -> withdrawn | superseded.
--   published : once; the actor's digest is the edition's; supersedes_edition_id is EXACTLY the route's
--               current visible edition (compare-and-set: NULL when none); no LIVE Phase 02 assignment
--               (the published_release pointer's release) occupies the route with another lesson version.
--   withdrawn : only the route's current visible edition.
--   superseded: only from edition_event_after() (transaction-local marker; runtime inserts are refused
--               by policy), only the route's current visible edition.
CREATE FUNCTION teka_v2_pilot.edition_event_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  ed record;
  v_latest_kind text;
  v_latest_seq integer;
  v_cur uuid;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'teka_v2_pilot.edition_event rows are immutable (%)', TG_OP USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_pilot_immutable_row';
  END IF;
  SELECT e.id, e.grade_code, e.calendar_profile_version_id, e.assignment_date, e.slot, e.content_sha256, e.base_lesson_version_id INTO ed
    FROM teka_v2_pilot.lesson_edition e WHERE e.id = NEW.edition_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'unknown edition' USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_pilot_event_transition';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('teka.v2pilot.route:' || ed.calendar_profile_version_id::text || '/' || ed.grade_code
                                                                         || '/' || pg_catalog.to_char(ed.assignment_date, 'YYYY-MM-DD') || '/' || ed.slot::text, 0));
  SELECT v.edition_id INTO v_cur FROM teka_v2_pilot.visible_edition v
   WHERE v.calendar_profile_version_id = ed.calendar_profile_version_id AND v.grade_code = ed.grade_code
     AND v.assignment_date = ed.assignment_date AND v.slot = ed.slot
   FOR UPDATE;
  SELECT x.kind, x.seq INTO v_latest_kind, v_latest_seq FROM teka_v2_pilot.edition_event x WHERE x.edition_id = NEW.edition_id ORDER BY x.seq DESC LIMIT 1;
  NEW.seq := coalesce(v_latest_seq, 0) + 1;
  IF NEW.content_sha256 IS DISTINCT FROM ed.content_sha256 THEN
    RAISE EXCEPTION 'the event digest is the edition digest (stale review?)' USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_pilot_event_digest';
  END IF;
  IF NEW.kind = 'published' THEN
    IF v_latest_kind IS NOT NULL THEN
      RAISE EXCEPTION 'an edition is published once, from draft' USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_pilot_event_transition';
    END IF;
    IF NEW.supersedes_edition_id IS DISTINCT FROM v_cur THEN
      RAISE EXCEPTION 'the route''s visible edition is not the expected one' USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_pilot_route_stale';
    END IF;
    IF EXISTS (SELECT 1 FROM teka_v2.daily_assignment a JOIN teka_v2.published_release p ON p.release_id = a.release_id
                WHERE a.calendar_profile_version_id = ed.calendar_profile_version_id AND a.grade_code = ed.grade_code
                  AND a.assignment_date = ed.assignment_date AND a.slot = ed.slot
                  AND a.lesson_version_id IS DISTINCT FROM ed.base_lesson_version_id) THEN
      RAISE EXCEPTION 'a live Phase 02 assignment occupies this route with another lesson' USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_pilot_foundation_overlap';
    END IF;
  ELSIF NEW.kind = 'withdrawn' THEN
    IF v_latest_kind IS DISTINCT FROM 'published' OR v_cur IS DISTINCT FROM NEW.edition_id THEN
      RAISE EXCEPTION 'only the visible edition of a route is withdrawn' USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_pilot_event_transition';
    END IF;
  ELSE
    IF v_latest_kind IS DISTINCT FROM 'published' OR v_cur IS DISTINCT FROM NEW.edition_id
       OR pg_catalog.current_setting('teka_v2_pilot.superseding', true) IS DISTINCT FROM NEW.edition_id::text THEN
      RAISE EXCEPTION 'a supersession is recorded by the publication of the successor only' USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_pilot_event_transition';
    END IF;
  END IF;
  NEW.recorded_at := pg_catalog.clock_timestamp();
  RETURN NEW;
END;
$$;
--> statement-breakpoint
-- 2d. After an event: a publication records the predecessor's supersession (same actor, the chosen
-- resume policy) and moves the route's pointer; a withdrawal removes it. The pointer is never written
-- otherwise (pointer_guard + no runtime write privilege).
CREATE FUNCTION teka_v2_pilot.edition_event_after() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NEW.kind = 'published' THEN
    IF NEW.supersedes_edition_id IS NOT NULL THEN
      PERFORM pg_catalog.set_config('teka_v2_pilot.superseding', NEW.supersedes_edition_id::text, true);
      INSERT INTO teka_v2_pilot.edition_event (edition_id, kind, content_sha256, supersedes_edition_id, resume_policy, reason, actor_user_id, actor_role)
      SELECT p.id, 'superseded', p.content_sha256, NULL, NEW.resume_policy, NEW.reason, NEW.actor_user_id, NEW.actor_role
        FROM teka_v2_pilot.lesson_edition p WHERE p.id = NEW.supersedes_edition_id;
      PERFORM pg_catalog.set_config('teka_v2_pilot.superseding', '', true);
    END IF;
    PERFORM pg_catalog.set_config('teka_v2_pilot.pointer', NEW.edition_id::text, true);
    INSERT INTO teka_v2_pilot.visible_edition (calendar_profile_version_id, grade_code, assignment_date, slot, edition_id, published_event_id, published_at)
    SELECT e.calendar_profile_version_id, e.grade_code, e.assignment_date, e.slot, e.id, NEW.id, NEW.recorded_at
      FROM teka_v2_pilot.lesson_edition e WHERE e.id = NEW.edition_id
    ON CONFLICT (calendar_profile_version_id, grade_code, assignment_date, slot)
    DO UPDATE SET edition_id = EXCLUDED.edition_id, published_event_id = EXCLUDED.published_event_id, published_at = EXCLUDED.published_at;
    PERFORM pg_catalog.set_config('teka_v2_pilot.pointer', '', true);
  ELSIF NEW.kind = 'withdrawn' THEN
    PERFORM pg_catalog.set_config('teka_v2_pilot.pointer', NEW.edition_id::text, true);
    DELETE FROM teka_v2_pilot.visible_edition v WHERE v.edition_id = NEW.edition_id;
    PERFORM pg_catalog.set_config('teka_v2_pilot.pointer', '', true);
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION teka_v2_pilot.pointer_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF pg_catalog.current_setting('teka_v2_pilot.pointer', true)
     IS DISTINCT FROM (CASE WHEN TG_OP = 'DELETE' THEN OLD.edition_id ELSE NEW.edition_id END)::text THEN
    RAISE EXCEPTION 'the visible pointer moves through edition events only' USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_pilot_pointer';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
-- 2e. lesson_attempt (SECURITY DEFINER: reads the editorial tables, never a FORCE-RLS table).
--   INSERT: revision 1, in_progress, cursor 0, no summary; the start key is the first mutation key; the
--           edition must be its route's CURRENT visible edition (row share-locked against a concurrent
--           withdrawal / supersession): a withdrawn, superseded or unpublished edition is never started.
--   UPDATE: identity, route and start are immutable; a finished attempt is immutable (its summary is
--           preserved); revision = old + 1 (compare-and-set happens in the caller's WHERE); a new
--           mutation key; cursor never decreases and never exceeds the edition's activity count;
--           'completed' needs the last activity. Resume: the edition is visible, OR its terminal event
--           says resume_allowed; otherwise the only accepted change is ending it as-is (state 'ended',
--           cursor and progress unchanged), so a closed attempt never blocks the route.
CREATE FUNCTION teka_v2_pilot.attempt_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  v_count smallint;
  v_kind text;
  v_policy text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.revision IS DISTINCT FROM 1 OR NEW.state IS DISTINCT FROM 'in_progress' OR NEW.cursor IS DISTINCT FROM 0
       OR NEW.summary IS NOT NULL OR NEW.finished_at IS NOT NULL OR NEW.last_mutation_key IS DISTINCT FROM NEW.start_key THEN
      RAISE EXCEPTION 'an attempt starts in progress at revision 1, cursor 0, keyed by its start key' USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_pilot_attempt_lifecycle';
    END IF;
    PERFORM 1 FROM teka_v2_pilot.visible_edition v WHERE v.edition_id = NEW.edition_id FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'only the visible edition of a route is started' USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_pilot_edition_not_startable';
    END IF;
    NEW.started_at := pg_catalog.clock_timestamp();
    NEW.updated_at := NEW.started_at;
    RETURN NEW;
  END IF;
  IF (NEW.id, NEW.household_id, NEW.child_id, NEW.enrollment_id, NEW.edition_id, NEW.grade_code, NEW.calendar_profile_version_id, NEW.assignment_date,
      NEW.slot, NEW.start_key, NEW.created_by_user_id, NEW.started_at)
     IS DISTINCT FROM (OLD.id, OLD.household_id, OLD.child_id, OLD.enrollment_id, OLD.edition_id, OLD.grade_code, OLD.calendar_profile_version_id,
      OLD.assignment_date, OLD.slot, OLD.start_key, OLD.created_by_user_id, OLD.started_at) THEN
    RAISE EXCEPTION 'an attempt''s identity, route and start are immutable' USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_pilot_attempt_identity';
  END IF;
  IF OLD.state IS DISTINCT FROM 'in_progress' THEN
    RAISE EXCEPTION 'a finished attempt is immutable' USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_pilot_attempt_finished';
  END IF;
  IF NEW.revision IS DISTINCT FROM OLD.revision + 1 THEN
    RAISE EXCEPTION 'every attempt change increments its revision by exactly one' USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_pilot_attempt_revision';
  END IF;
  IF NEW.last_mutation_key IS NOT DISTINCT FROM OLD.last_mutation_key THEN
    RAISE EXCEPTION 'a mutation key is applied once (replay)' USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_pilot_attempt_replay';
  END IF;
  SELECT e.activity_count INTO v_count FROM teka_v2_pilot.lesson_edition e WHERE e.id = OLD.edition_id;
  IF NEW.cursor < OLD.cursor OR NEW.cursor > v_count OR (NEW.state = 'completed' AND NEW.cursor <> v_count) THEN
    RAISE EXCEPTION 'the cursor moves forward within the edition (completed = last activity)' USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_pilot_attempt_cursor';
  END IF;
  PERFORM 1 FROM teka_v2_pilot.visible_edition v WHERE v.edition_id = OLD.edition_id FOR SHARE;
  IF NOT FOUND THEN
    SELECT x.kind, x.resume_policy INTO v_kind, v_policy FROM teka_v2_pilot.edition_event x WHERE x.edition_id = OLD.edition_id ORDER BY x.seq DESC LIMIT 1;
    IF (v_kind IS NULL OR v_kind NOT IN ('withdrawn', 'superseded') OR v_policy IS DISTINCT FROM 'resume_allowed')
       AND NOT (NEW.state = 'ended' AND NEW.cursor = OLD.cursor AND NEW.progress = OLD.progress) THEN
      RAISE EXCEPTION 'this edition is closed: the attempt may only be ended as-is' USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_pilot_edition_closed';
    END IF;
  END IF;
  NEW.updated_at := pg_catalog.clock_timestamp();
  NEW.finished_at := CASE WHEN NEW.state IS DISTINCT FROM 'in_progress' THEN NEW.updated_at END;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
-- 2f. History (SECURITY INVOKER: written as the recording adult, through attempt_event's own policies).
CREATE FUNCTION teka_v2_pilot.attempt_history() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  INSERT INTO teka_v2_pilot.attempt_event (attempt_id, household_id, child_id, revision, kind, state, cursor, mutation_key, payload_sha256, recorded_by_user_id)
  VALUES (NEW.id, NEW.household_id, NEW.child_id, NEW.revision,
          CASE WHEN TG_OP = 'INSERT' THEN 'started' WHEN NEW.state <> 'in_progress' THEN 'finished' ELSE 'progressed' END,
          NEW.state, NEW.cursor, NEW.last_mutation_key, NEW.last_mutation_sha256, NEW.last_updated_by_user_id);
  RETURN NULL;
END;
$$;
--> statement-breakpoint
-- A history row is exactly the attempt's CURRENT revision (so it cannot be forged ahead or rewritten:
-- the primary key already holds every past revision).
CREATE FUNCTION teka_v2_pilot.attempt_event_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'teka_v2_pilot.attempt_event rows are immutable (%)', TG_OP USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_pilot_immutable_row';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM teka_v2_pilot.lesson_attempt a
                  WHERE a.id = NEW.attempt_id AND a.household_id = NEW.household_id AND a.child_id = NEW.child_id AND a.revision = NEW.revision
                    AND a.state = NEW.state AND a.cursor = NEW.cursor AND a.last_mutation_key = NEW.mutation_key
                    AND a.last_mutation_sha256 = NEW.payload_sha256 AND a.last_updated_by_user_id = NEW.recorded_by_user_id) THEN
    RAISE EXCEPTION 'a history row records the attempt''s current revision' USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_pilot_history_mismatch';
  END IF;
  NEW.recorded_at := pg_catalog.clock_timestamp();
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER runtime_toggle_guard BEFORE INSERT OR UPDATE OR DELETE ON teka_v2_pilot.runtime_toggle FOR EACH ROW EXECUTE FUNCTION teka_v2_pilot.toggle_guard();
--> statement-breakpoint
CREATE TRIGGER lesson_edition_guard BEFORE INSERT OR UPDATE OR DELETE ON teka_v2_pilot.lesson_edition FOR EACH ROW EXECUTE FUNCTION teka_v2_pilot.edition_guard();
--> statement-breakpoint
CREATE TRIGGER edition_event_guard BEFORE INSERT OR UPDATE OR DELETE ON teka_v2_pilot.edition_event FOR EACH ROW EXECUTE FUNCTION teka_v2_pilot.edition_event_guard();
--> statement-breakpoint
CREATE TRIGGER edition_event_after AFTER INSERT ON teka_v2_pilot.edition_event FOR EACH ROW EXECUTE FUNCTION teka_v2_pilot.edition_event_after();
--> statement-breakpoint
CREATE TRIGGER visible_edition_guard BEFORE INSERT OR UPDATE OR DELETE ON teka_v2_pilot.visible_edition FOR EACH ROW EXECUTE FUNCTION teka_v2_pilot.pointer_guard();
--> statement-breakpoint
-- No DELETE trigger on the household-zone tables: the V1 child deletion cascades through the sidecar
-- (teka_v2.child_grade_enrollment ON DELETE CASCADE) exactly like the V1 learning records; nobody
-- holds DELETE and no policy permits one.
CREATE TRIGGER lesson_attempt_guard BEFORE INSERT OR UPDATE ON teka_v2_pilot.lesson_attempt FOR EACH ROW EXECUTE FUNCTION teka_v2_pilot.attempt_guard();
--> statement-breakpoint
CREATE TRIGGER lesson_attempt_history AFTER INSERT OR UPDATE ON teka_v2_pilot.lesson_attempt FOR EACH ROW EXECUTE FUNCTION teka_v2_pilot.attempt_history();
--> statement-breakpoint
CREATE TRIGGER attempt_event_guard BEFORE INSERT OR UPDATE ON teka_v2_pilot.attempt_event FOR EACH ROW EXECUTE FUNCTION teka_v2_pilot.attempt_event_guard();
--> statement-breakpoint
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['runtime_toggle', 'lesson_edition', 'edition_event', 'visible_edition', 'lesson_attempt', 'attempt_event'] LOOP
    EXECUTE pg_catalog.format('CREATE TRIGGER %I BEFORE TRUNCATE ON teka_v2_pilot.%I FOR EACH STATEMENT EXECUTE FUNCTION teka_v2_pilot.refuse_change()', t || '_no_truncate', t);
  END LOOP;
END
$$;
--> statement-breakpoint

-- 3. Runtime predicates (SECURITY INVOKER: they run as teka_app inside the policies) ---------------
-- The current context adult's VALID editorial roles, only when the pilot staff toggle is on AND the
-- database is a fictional_fixture database: '{}' otherwise (parents, caregivers, owners, Superadmin
-- only, non-MFA or expired sessions, no context, canonical or production databases).
CREATE FUNCTION teka_v2_pilot.staff_roles() RETURNS text[]
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NOT coalesce((SELECT g.staff_editorial FROM teka_v2_pilot.runtime_toggle g WHERE g.id = 1), false) THEN
    RETURN ARRAY[]::text[];
  END IF;
  IF public.teka_database_purpose_class() IS DISTINCT FROM 'fictional_fixture' THEN
    RETURN ARRAY[]::text[];
  END IF;
  RETURN ARRAY(SELECT r FROM pg_catalog.unnest(coalesce(public.teka_editorial_roles(), ARRAY[]::text[])) AS r
                WHERE r IN ('pedagogical_admin', 'editorial_owner') ORDER BY r);
END;
$$;
--> statement-breakpoint
-- The staff actor's user id when it holds one of p_roles (the context teka_editorial_roles() just
-- validated for THIS transaction), else NULL (a policy comparison with NULL refuses).
CREATE FUNCTION teka_v2_pilot.staff_actor(p_roles text[]) RETURNS uuid
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  uid text := pg_catalog.current_setting('teka.user_id', true);
BEGIN
  IF p_roles IS NULL OR NOT coalesce(teka_v2_pilot.staff_roles() && p_roles, false) THEN
    RETURN NULL;
  END IF;
  IF uid IS NULL OR uid !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RETURN NULL;
  END IF;
  RETURN uid::uuid;
END;
$$;
--> statement-breakpoint
-- Family gate: family_read (and family_progress for writes) on a fictional_fixture database.
CREATE FUNCTION teka_v2_pilot.family_open(p_write boolean) RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT coalesce((SELECT g.family_read AND (NOT p_write OR g.family_progress) FROM teka_v2_pilot.runtime_toggle g WHERE g.id = 1), false)
         AND public.teka_database_purpose_class() IS NOT DISTINCT FROM 'fictional_fixture'
$$;
--> statement-breakpoint
COMMENT ON FUNCTION teka_v2_pilot.staff_roles() IS 'Pilot editorial roles of the verified MFA staff actor (toggle staff_editorial, fictional_fixture database only).';
--> statement-breakpoint
COMMENT ON FUNCTION teka_v2_pilot.family_open(boolean) IS 'Pilot family gate: family_read (+ family_progress for writes) on a fictional_fixture database only.';
--> statement-breakpoint

-- 4. Function ACLs: no PUBLIC EXECUTE anywhere; the runtime role executes the three predicates only.
REVOKE ALL ON FUNCTION teka_v2_pilot.refuse_change(), teka_v2_pilot.toggle_guard(), teka_v2_pilot.release_published(text), teka_v2_pilot.edition_guard(),
  teka_v2_pilot.edition_event_guard(), teka_v2_pilot.edition_event_after(), teka_v2_pilot.pointer_guard(), teka_v2_pilot.attempt_guard(),
  teka_v2_pilot.attempt_history(), teka_v2_pilot.attempt_event_guard(), teka_v2_pilot.staff_roles(), teka_v2_pilot.staff_actor(text[]),
  teka_v2_pilot.family_open(boolean) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION teka_v2_pilot.staff_roles(), teka_v2_pilot.staff_actor(text[]), teka_v2_pilot.family_open(boolean) TO teka_app;
--> statement-breakpoint

-- 5. Row-level security --------------------------------------------------------------------------
-- Editorial tables: ENABLE (the owner's definer triggers maintain them). Household zone: ENABLE + FORCE
-- (the owner teka_migrator has no policy: it reads and writes no family row, like V1).
ALTER TABLE teka_v2_pilot.lesson_edition ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE teka_v2_pilot.edition_event ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE teka_v2_pilot.visible_edition ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE teka_v2_pilot.lesson_attempt ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE teka_v2_pilot.lesson_attempt FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE teka_v2_pilot.attempt_event ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE teka_v2_pilot.attempt_event FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- 5a. Staff (verified MFA editorial actor, toggle, fixture database): read every editorial row; insert
-- drafts as themselves; publish (editorial_owner) / withdraw (either role) as themselves.
CREATE POLICY lesson_edition_staff_read ON teka_v2_pilot.lesson_edition FOR SELECT TO teka_app
  USING (pg_catalog.cardinality((SELECT teka_v2_pilot.staff_roles())) > 0);
--> statement-breakpoint
CREATE POLICY lesson_edition_staff_insert ON teka_v2_pilot.lesson_edition FOR INSERT TO teka_app
  WITH CHECK (created_by_user_id = (SELECT teka_v2_pilot.staff_actor(ARRAY['pedagogical_admin', 'editorial_owner']::text[])));
--> statement-breakpoint
CREATE POLICY edition_event_staff_read ON teka_v2_pilot.edition_event FOR SELECT TO teka_app
  USING (pg_catalog.cardinality((SELECT teka_v2_pilot.staff_roles())) > 0);
--> statement-breakpoint
CREATE POLICY edition_event_staff_insert ON teka_v2_pilot.edition_event FOR INSERT TO teka_app
  WITH CHECK (kind IN ('published', 'withdrawn')
    AND (kind = 'withdrawn' OR actor_role = 'editorial_owner')
    AND actor_role = ANY ((SELECT teka_v2_pilot.staff_roles())::text[])
    AND actor_user_id = (SELECT teka_v2_pilot.staff_actor(ARRAY['pedagogical_admin', 'editorial_owner']::text[])));
--> statement-breakpoint
CREATE POLICY visible_edition_staff_read ON teka_v2_pilot.visible_edition FOR SELECT TO teka_app
  USING (pg_catalog.cardinality((SELECT teka_v2_pilot.staff_roles())) > 0);
--> statement-breakpoint
-- 5b. Family reads of editorial rows: only routes of an OPEN V2 enrollment the context adult can see
-- (the sidecar's own RLS: owner or granted caregiver, active household, non-archived child), and only
-- the visible edition or an edition the adult's child already has an attempt on (resume / history).
CREATE POLICY visible_edition_family_read ON teka_v2_pilot.visible_edition FOR SELECT TO teka_app
  USING ((SELECT teka_v2_pilot.family_open(false))
    AND EXISTS (SELECT 1 FROM teka_v2.child_grade_enrollment e
                 WHERE e.closed_at IS NULL AND e.grade_code = visible_edition.grade_code
                   AND e.calendar_profile_version_id = visible_edition.calendar_profile_version_id));
--> statement-breakpoint
CREATE POLICY lesson_edition_family_read ON teka_v2_pilot.lesson_edition FOR SELECT TO teka_app
  USING ((SELECT teka_v2_pilot.family_open(false))
    AND EXISTS (SELECT 1 FROM teka_v2.child_grade_enrollment e
                 WHERE e.closed_at IS NULL AND e.grade_code = lesson_edition.grade_code
                   AND e.calendar_profile_version_id = lesson_edition.calendar_profile_version_id)
    AND (EXISTS (SELECT 1 FROM teka_v2_pilot.visible_edition v WHERE v.edition_id = lesson_edition.id)
         OR EXISTS (SELECT 1 FROM teka_v2_pilot.lesson_attempt a WHERE a.edition_id = lesson_edition.id)));
--> statement-breakpoint
-- 5c. Attempts and history (household zone). Context required (restrictive), pilot gate (restrictive),
-- readers of the child read, recorders of the child write as themselves against the child's OPEN V2
-- enrollment whose grade and calendar profile version are the attempt's route.
CREATE POLICY lesson_attempt_ctx_required ON teka_v2_pilot.lesson_attempt AS RESTRICTIVE FOR ALL TO teka_app
  USING (public.teka_ctx_user() IS NOT NULL) WITH CHECK (public.teka_ctx_user() IS NOT NULL);
--> statement-breakpoint
CREATE POLICY lesson_attempt_pilot_gate ON teka_v2_pilot.lesson_attempt AS RESTRICTIVE FOR ALL TO teka_app
  USING ((SELECT teka_v2_pilot.family_open(false))) WITH CHECK ((SELECT teka_v2_pilot.family_open(true)));
--> statement-breakpoint
CREATE POLICY lesson_attempt_read ON teka_v2_pilot.lesson_attempt FOR SELECT TO teka_app
  USING (public.teka_rls_can_read_child(household_id, child_id));
--> statement-breakpoint
CREATE POLICY lesson_attempt_record_insert ON teka_v2_pilot.lesson_attempt FOR INSERT TO teka_app
  WITH CHECK (public.teka_rls_can_record_child(household_id, child_id)
    AND created_by_user_id = public.teka_ctx_user() AND last_updated_by_user_id = public.teka_ctx_user()
    AND EXISTS (SELECT 1 FROM teka_v2.child_grade_enrollment e
                  JOIN public.child_profile c ON c.id = e.child_id AND c.household_id = e.household_id AND c.archived_at IS NULL
                 WHERE e.id = lesson_attempt.enrollment_id AND e.household_id = lesson_attempt.household_id AND e.child_id = lesson_attempt.child_id
                   AND e.closed_at IS NULL AND e.grade_code = lesson_attempt.grade_code
                   AND e.calendar_profile_version_id = lesson_attempt.calendar_profile_version_id));
--> statement-breakpoint
CREATE POLICY lesson_attempt_record_update ON teka_v2_pilot.lesson_attempt FOR UPDATE TO teka_app
  USING (public.teka_rls_can_record_child(household_id, child_id))
  WITH CHECK (public.teka_rls_can_record_child(household_id, child_id) AND last_updated_by_user_id = public.teka_ctx_user()
    AND EXISTS (SELECT 1 FROM teka_v2.child_grade_enrollment e
                  JOIN public.child_profile c ON c.id = e.child_id AND c.household_id = e.household_id AND c.archived_at IS NULL
                 WHERE e.id = lesson_attempt.enrollment_id AND e.household_id = lesson_attempt.household_id AND e.child_id = lesson_attempt.child_id
                   AND e.closed_at IS NULL));
--> statement-breakpoint
CREATE POLICY attempt_event_ctx_required ON teka_v2_pilot.attempt_event AS RESTRICTIVE FOR ALL TO teka_app
  USING (public.teka_ctx_user() IS NOT NULL) WITH CHECK (public.teka_ctx_user() IS NOT NULL);
--> statement-breakpoint
CREATE POLICY attempt_event_pilot_gate ON teka_v2_pilot.attempt_event AS RESTRICTIVE FOR ALL TO teka_app
  USING ((SELECT teka_v2_pilot.family_open(false))) WITH CHECK ((SELECT teka_v2_pilot.family_open(true)));
--> statement-breakpoint
CREATE POLICY attempt_event_read ON teka_v2_pilot.attempt_event FOR SELECT TO teka_app
  USING (public.teka_rls_can_read_child(household_id, child_id));
--> statement-breakpoint
CREATE POLICY attempt_event_record_insert ON teka_v2_pilot.attempt_event FOR INSERT TO teka_app
  WITH CHECK (public.teka_rls_can_record_child(household_id, child_id) AND recorded_by_user_id = public.teka_ctx_user());
--> statement-breakpoint

-- 6. Runtime privileges: SELECT surface, column INSERTs, one column UPDATE set. No DELETE, TRUNCATE,
-- REFERENCES or TRIGGER; nothing for teka_editor or teka_authz (they cannot resolve the schema).
GRANT USAGE ON SCHEMA teka_v2_pilot TO teka_app;
--> statement-breakpoint
GRANT SELECT ON teka_v2_pilot.runtime_toggle, teka_v2_pilot.lesson_edition, teka_v2_pilot.edition_event, teka_v2_pilot.visible_edition,
  teka_v2_pilot.lesson_attempt, teka_v2_pilot.attempt_event TO teka_app;
--> statement-breakpoint
GRANT INSERT (lesson_key, version_no, grade_code, academic_year_id, year_start, year_end, calendar_profile_version_id, assignment_date, slot, source_release_id,
  base_lesson_version_id, objective_version_id, content_origin, template_ref, schema_ref, content, content_sha256, activity_count, created_by_user_id)
  ON teka_v2_pilot.lesson_edition TO teka_app;
--> statement-breakpoint
GRANT INSERT (edition_id, kind, content_sha256, supersedes_edition_id, resume_policy, reason, actor_user_id, actor_role) ON teka_v2_pilot.edition_event TO teka_app;
--> statement-breakpoint
GRANT INSERT (household_id, child_id, enrollment_id, edition_id, grade_code, calendar_profile_version_id, assignment_date, slot, start_key, progress,
  last_mutation_key, last_mutation_sha256, created_by_user_id, last_updated_by_user_id) ON teka_v2_pilot.lesson_attempt TO teka_app;
--> statement-breakpoint
GRANT UPDATE (revision, state, cursor, progress, summary, last_mutation_key, last_mutation_sha256, last_updated_by_user_id) ON teka_v2_pilot.lesson_attempt TO teka_app;
--> statement-breakpoint
GRANT INSERT (attempt_id, household_id, child_id, revision, kind, state, cursor, mutation_key, payload_sha256, recorded_by_user_id)
  ON teka_v2_pilot.attempt_event TO teka_app;
--> statement-breakpoint

-- 7. Seed: the toggle row, every switch off.
INSERT INTO teka_v2_pilot.runtime_toggle (id) VALUES (1);
--> statement-breakpoint

-- 8. Self-check: fail the whole migration unless the authority model is exactly as reviewed. --------
DO $$
DECLARE
  bad int;
BEGIN
  SELECT count(*) INTO bad
    FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'teka_v2_pilot'
     AND (pg_catalog.pg_get_userbyid(p.proowner) <> current_user
          OR p.proconfig IS NULL OR NOT ('search_path=pg_catalog, pg_temp' = ANY (p.proconfig))
          OR pg_catalog.has_function_privilege('public', p.oid, 'EXECUTE')
          OR pg_catalog.has_function_privilege('teka_editor', p.oid, 'EXECUTE') OR pg_catalog.has_function_privilege('teka_authz', p.oid, 'EXECUTE')
          OR (p.prosecdef AND (p.prorettype <> 'trigger'::pg_catalog.regtype
                               OR p.proname NOT IN ('edition_guard', 'edition_event_guard', 'edition_event_after', 'attempt_guard')))
          OR (p.proname NOT IN ('staff_roles', 'staff_actor', 'family_open') AND pg_catalog.has_function_privilege('teka_app', p.oid, 'EXECUTE')));
  IF bad <> 0 THEN
    RAISE EXCEPTION 'teka_v2_pilot function inventory check failed (% function(s))', bad;
  END IF;
  IF (SELECT count(*) FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'teka_v2_pilot' AND p.prosecdef) <> 4
     OR (SELECT count(*) FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'teka_v2_pilot') <> 13 THEN
    RAISE EXCEPTION 'teka_v2_pilot function count check failed';
  END IF;
  SELECT count(*) INTO bad
    FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'teka_v2_pilot' AND c.relkind = 'r'
     AND (pg_catalog.pg_get_userbyid(c.relowner) <> current_user
          OR c.relrowsecurity IS DISTINCT FROM (c.relname <> 'runtime_toggle')
          OR c.relforcerowsecurity IS DISTINCT FROM (c.relname IN ('lesson_attempt', 'attempt_event'))
          OR NOT pg_catalog.has_table_privilege('teka_app', c.oid, 'SELECT')
          OR pg_catalog.has_table_privilege('teka_app', c.oid, 'INSERT') OR pg_catalog.has_table_privilege('teka_app', c.oid, 'UPDATE')
          OR pg_catalog.has_table_privilege('teka_app', c.oid, 'DELETE') OR pg_catalog.has_table_privilege('teka_app', c.oid, 'TRUNCATE')
          OR pg_catalog.has_table_privilege('teka_app', c.oid, 'REFERENCES') OR pg_catalog.has_table_privilege('teka_app', c.oid, 'TRIGGER')
          OR (c.relname IN ('runtime_toggle', 'visible_edition') AND pg_catalog.has_any_column_privilege('teka_app', c.oid, 'INSERT'))
          OR (c.relname <> 'lesson_attempt' AND pg_catalog.has_any_column_privilege('teka_app', c.oid, 'UPDATE'))
          OR pg_catalog.has_any_column_privilege('teka_editor', c.oid, 'SELECT') OR pg_catalog.has_any_column_privilege('teka_authz', c.oid, 'SELECT')
          OR pg_catalog.has_any_column_privilege('public', c.oid, 'SELECT'));
  IF bad <> 0 THEN
    RAISE EXCEPTION 'teka_v2_pilot table privilege check failed (% table(s))', bad;
  END IF;
  IF (SELECT count(*) FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'teka_v2_pilot' AND c.relkind = 'r') <> 6 THEN
    RAISE EXCEPTION 'teka_v2_pilot table inventory check failed';
  END IF;
  IF pg_catalog.has_schema_privilege('teka_editor', 'teka_v2_pilot', 'USAGE') OR pg_catalog.has_schema_privilege('teka_authz', 'teka_v2_pilot', 'USAGE')
     OR pg_catalog.has_schema_privilege('public', 'teka_v2_pilot', 'USAGE') OR pg_catalog.has_schema_privilege('teka_app', 'teka_v2_pilot', 'CREATE') THEN
    RAISE EXCEPTION 'teka_v2_pilot schema privilege check failed';
  END IF;
  -- The inventories this migration must not touch.
  IF (SELECT count(*) FROM pg_catalog.pg_proc p WHERE pg_catalog.pg_get_userbyid(p.proowner) = 'teka_editor') <> 13
     OR public.teka_schema_release() IS DISTINCT FROM '0023_production_purpose'
     OR (SELECT count(*) FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'teka_v2' AND c.relkind = 'r') <> 22
     OR EXISTS (SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'teka_v2' AND p.prosecdef) THEN
    RAISE EXCEPTION 'migration 0025 must leave the V1 authority model, the readiness marker and teka_v2 unchanged';
  END IF;
  IF (SELECT count(*) FROM teka_v2_pilot.runtime_toggle) <> 1
     OR NOT EXISTS (SELECT 1 FROM teka_v2_pilot.runtime_toggle g WHERE g.id = 1 AND NOT g.staff_editorial AND NOT g.family_read AND NOT g.family_progress) THEN
    RAISE EXCEPTION 'teka_v2_pilot toggle seed check failed';
  END IF;
END
$$;
