-- TEKA V2 Phase 02 (TEKA-V2-P02-B) forward migration 0024 (hand-written; the DDL of section 1 mirrors
-- src/server/db/schema/v2.ts name for name). Applied by scripts/db/migrate.ts (local) or
-- scripts/db/production/run.ts (production) as teka_migrator inside the single migrator transaction.
-- AUTHORED, NOT APPLIED: Codex reviews this exact SQL before it is executed anywhere.
--
-- WHAT IT ADDS: one dedicated schema, teka_v2, owned by teka_migrator, holding the normalized V2
-- foundations (grade registry, academic year, curriculum releases with their publication audit and
-- published pointer, source editions / references, grade-linked objective versions, prerequisite
-- edges, ordered progression, calendar profiles and immutable versions, media manifest versions and
-- approvals, stable lessons and immutable versions, daily assignments) and ONE household-zone
-- sidecar, teka_v2.child_grade_enrollment (an optional V2 grade / calendar enrollment of an existing
-- V1 child). docs/v2-phase02/STORAGE.md is the interface reference.
--
-- WHAT IT DOES NOT CHANGE: no object of schema public is created, replaced, altered, re-granted or
-- re-owned. In particular public.teka_schema_release() keeps answering '0023_production_purpose'
-- (owner directive for Phase 02: the legacy readiness marker is NOT bumped, so the production
-- readiness probe of src/server/health.ts stays healthy), teka_editor keeps exactly its 13 definers,
-- teka_authz gains nothing, and no V1 row is read or written. The only catalog side effect on public
-- tables is the pair of INTERNAL referential-integrity triggers PostgreSQL attaches to
-- public.child_profile for the sidecar foreign key (ON DELETE CASCADE, like public.child_enrollment).
-- Rollback compatibility: DROP SCHEMA teka_v2 CASCADE restores the exact 0023 public catalog (the
-- integration test proves it inside a rolled-back transaction).
--
-- AUTHORITY. No SECURITY DEFINER function. Every teka_v2 function is owned by teka_migrator, pins
-- search_path, and has no PUBLIC EXECUTE; teka_app may execute ONLY teka_v2.staff_draft_reader()
-- (a policy predicate). Content is written by teka_migrator only (seed / import / publication are
-- operator commands, like the V1 curriculum import); the runtime roles hold no INSERT / UPDATE /
-- DELETE / TRUNCATE on any content table. Runtime reads are SELECT under row-level security:
--   * published rows only when the migrator-controlled toggle runtime_toggle.published_read is on;
--   * draft (and published) rows for a verified editorial staff actor only when
--     runtime_toggle.staff_draft_read is on: the EXISTING public.teka_editorial_roles() (request
--     context, live MFA password_totp staff_absolute session, 8 h / 30 min lifetime, credential
--     version, unrevoked pedagogical_admin / editorial_owner grant) and the EXISTING
--     public.teka_database_purpose_class() (an open purpose class) are reused as they are;
--   * the child sidecar reads through public.child_profile's OWN row-level security (validated
--     context, owner or granted caregiver, active household and membership) plus "not archived";
--     the owner may enrol (toggle family_enrollment_write) and close; nobody may delete.
-- Every toggle defaults to false (deny).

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
  IF pg_catalog.to_regnamespace('teka_v2') IS NOT NULL OR pg_catalog.to_regprocedure('public.teka_schema_release()') IS NULL
     OR pg_catalog.to_regprocedure('public.teka_editorial_roles()') IS NULL OR pg_catalog.to_regprocedure('public.teka_database_purpose_class()') IS NULL
     OR pg_catalog.to_regprocedure('public.teka_ctx_user()') IS NULL OR pg_catalog.to_regprocedure('public.teka_rls_is_owner(uuid)') IS NULL
     OR pg_catalog.to_regprocedure('public.teka_jsonb_sha256(jsonb)') IS NULL THEN
    RAISE EXCEPTION 'migration 0024 applies on top of 0023 exactly once';
  END IF;
  IF public.teka_schema_release() IS DISTINCT FROM '0023_production_purpose' THEN
    RAISE EXCEPTION 'migration 0024 expects the 0023 readiness marker';
  END IF;
  -- The reused predicates are already executable by the runtime role (0004 / 0018 / 0022): nothing to grant in public.
  IF NOT pg_catalog.has_function_privilege('teka_app', 'public.teka_editorial_roles()', 'EXECUTE')
     OR NOT pg_catalog.has_function_privilege('teka_app', 'public.teka_database_purpose_class()', 'EXECUTE')
     OR NOT pg_catalog.has_function_privilege('teka_app', 'public.teka_ctx_user()', 'EXECUTE')
     OR NOT pg_catalog.has_function_privilege('teka_app', 'public.teka_rls_is_owner(uuid)', 'EXECUTE')
     OR NOT pg_catalog.has_table_privilege('teka_app', 'public.child_profile', 'SELECT') THEN
    RAISE EXCEPTION 'the reused V1 predicates are not executable by teka_app as reviewed';
  END IF;
END
$$;
--> statement-breakpoint
CREATE SCHEMA teka_v2;
--> statement-breakpoint
REVOKE ALL ON SCHEMA teka_v2 FROM PUBLIC;
--> statement-breakpoint

-- 1. Tables (the Drizzle definitions of src/server/db/schema/v2.ts) ---------------------------------
CREATE TABLE teka_v2.grade (
  code text PRIMARY KEY,
  display_name text NOT NULL,
  sort_order integer NOT NULL,
  active boolean DEFAULT true NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT grade_code_format CHECK (code ~ '^[A-Z][A-Z0-9]{1,7}$'),
  CONSTRAINT grade_display_name_check CHECK (char_length(display_name) between 1 and 60 and display_name = btrim(display_name)),
  CONSTRAINT grade_sort_order_check CHECK (sort_order between 0 and 10000)
);
--> statement-breakpoint
CREATE TABLE teka_v2.academic_year (
  id text PRIMARY KEY,
  start_date date NOT NULL,
  end_date date NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT academic_year_bounds_key UNIQUE (id, start_date, end_date),
  CONSTRAINT academic_year_id_format CHECK (id ~ '^[0-9]{4}-[0-9]{4}$'),
  CONSTRAINT academic_year_bounds_check CHECK (start_date < end_date and end_date - start_date <= 400)
);
--> statement-breakpoint
CREATE TABLE teka_v2.runtime_toggle (
  id smallint PRIMARY KEY DEFAULT 1,
  published_read boolean DEFAULT false NOT NULL,
  staff_draft_read boolean DEFAULT false NOT NULL,
  family_enrollment_write boolean DEFAULT false NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT runtime_toggle_singleton CHECK (id = 1)
);
--> statement-breakpoint
CREATE TABLE teka_v2.curriculum_release (
  id text PRIMARY KEY,
  academic_year_id text NOT NULL,
  year_start date NOT NULL,
  year_end date NOT NULL,
  label text NOT NULL,
  status text DEFAULT 'draft' NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  published_at timestamp with time zone,
  CONSTRAINT curriculum_release_academic_year_fk FOREIGN KEY (academic_year_id, year_start, year_end)
    REFERENCES teka_v2.academic_year (id, start_date, end_date) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT curriculum_release_year_key UNIQUE (id, academic_year_id),
  CONSTRAINT curriculum_release_bounds_key UNIQUE (id, academic_year_id, year_start, year_end),
  CONSTRAINT curriculum_release_id_format CHECK (id ~ '^[a-z0-9][a-z0-9._-]{2,79}$'),
  CONSTRAINT curriculum_release_label_check CHECK (char_length(label) between 1 and 120 and label = btrim(label)),
  CONSTRAINT curriculum_release_status_check CHECK (status in ('draft', 'published')),
  CONSTRAINT curriculum_release_publication_consistency CHECK ((status = 'published') = (published_at is not null))
);
--> statement-breakpoint
CREATE TABLE teka_v2.release_event (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  release_id text NOT NULL,
  kind text NOT NULL,
  digest text,
  actor text NOT NULL,
  recorded_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT release_event_release_fk FOREIGN KEY (release_id) REFERENCES teka_v2.curriculum_release (id) ON DELETE RESTRICT,
  CONSTRAINT release_event_once_key UNIQUE (release_id, kind),
  CONSTRAINT release_event_kind_check CHECK (kind in ('created', 'published')),
  CONSTRAINT release_event_digest_check CHECK ((kind = 'published') = (digest is not null) and (digest is null or digest ~ '^[0-9a-f]{64}$')),
  CONSTRAINT release_event_actor_check CHECK (char_length(actor) between 1 and 63)
);
--> statement-breakpoint
CREATE TABLE teka_v2.published_release (
  academic_year_id text PRIMARY KEY,
  release_id text NOT NULL,
  published_at timestamp with time zone NOT NULL,
  CONSTRAINT published_release_year_fk FOREIGN KEY (academic_year_id) REFERENCES teka_v2.academic_year (id) ON DELETE RESTRICT,
  CONSTRAINT published_release_release_fk FOREIGN KEY (release_id, academic_year_id) REFERENCES teka_v2.curriculum_release (id, academic_year_id) ON DELETE RESTRICT
);
--> statement-breakpoint
CREATE TABLE teka_v2.source_edition (
  id text PRIMARY KEY,
  release_id text NOT NULL,
  title text NOT NULL,
  publisher text NOT NULL,
  edition_label text,
  published_on date,
  uri text,
  sha256 text,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT source_edition_release_fk FOREIGN KEY (release_id) REFERENCES teka_v2.curriculum_release (id) ON DELETE RESTRICT,
  CONSTRAINT source_edition_release_key UNIQUE (id, release_id),
  CONSTRAINT source_edition_id_format CHECK (id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{1,95}$'),
  CONSTRAINT source_edition_title_check CHECK (char_length(title) between 1 and 300),
  CONSTRAINT source_edition_publisher_check CHECK (char_length(publisher) between 1 and 200),
  CONSTRAINT source_edition_label_check CHECK (edition_label is null or char_length(edition_label) between 1 and 120),
  CONSTRAINT source_edition_uri_check CHECK (uri is null or (uri ~ '^https://' and char_length(uri) <= 2000)),
  CONSTRAINT source_edition_sha256_check CHECK (sha256 is null or sha256 ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE teka_v2.source_reference (
  id text PRIMARY KEY,
  release_id text NOT NULL,
  source_edition_id text NOT NULL,
  locator text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT source_reference_edition_fk FOREIGN KEY (source_edition_id, release_id) REFERENCES teka_v2.source_edition (id, release_id) ON DELETE RESTRICT,
  CONSTRAINT source_reference_id_format CHECK (id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{1,95}$'),
  CONSTRAINT source_reference_locator_check CHECK (char_length(locator) between 1 and 300)
);
--> statement-breakpoint
CREATE TABLE teka_v2.objective (
  id text PRIMARY KEY,
  grade_code text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT objective_grade_fk FOREIGN KEY (grade_code) REFERENCES teka_v2.grade (code) ON DELETE RESTRICT,
  CONSTRAINT objective_grade_key UNIQUE (id, grade_code),
  CONSTRAINT objective_id_format CHECK (id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{1,95}$')
);
--> statement-breakpoint
CREATE TABLE teka_v2.objective_version (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  objective_id text NOT NULL,
  grade_code text NOT NULL,
  version_no integer NOT NULL,
  release_id text NOT NULL,
  source_reference_id text,
  family text NOT NULL,
  statement text NOT NULL,
  metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT objective_version_objective_fk FOREIGN KEY (objective_id, grade_code) REFERENCES teka_v2.objective (id, grade_code) ON DELETE RESTRICT,
  CONSTRAINT objective_version_release_fk FOREIGN KEY (release_id) REFERENCES teka_v2.curriculum_release (id) ON DELETE RESTRICT,
  CONSTRAINT objective_version_source_fk FOREIGN KEY (source_reference_id) REFERENCES teka_v2.source_reference (id) ON DELETE RESTRICT,
  CONSTRAINT objective_version_no_key UNIQUE (objective_id, version_no),
  CONSTRAINT objective_version_release_key UNIQUE (objective_id, release_id),
  CONSTRAINT objective_version_grade_key UNIQUE (id, grade_code),
  CONSTRAINT objective_version_no_check CHECK (version_no >= 1),
  CONSTRAINT objective_version_family_check CHECK (char_length(family) between 1 and 64),
  CONSTRAINT objective_version_statement_check CHECK (char_length(statement) between 1 and 1000 and statement = btrim(statement)),
  CONSTRAINT objective_version_metadata_check CHECK (jsonb_typeof(metadata) = 'object' and octet_length(metadata::text) <= 16384)
);
--> statement-breakpoint
CREATE INDEX objective_version_release_idx ON teka_v2.objective_version USING btree (release_id);
--> statement-breakpoint
CREATE TABLE teka_v2.objective_prerequisite (
  release_id text NOT NULL,
  objective_version_id uuid NOT NULL,
  prerequisite_version_id uuid NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT objective_prerequisite_pkey PRIMARY KEY (release_id, objective_version_id, prerequisite_version_id),
  CONSTRAINT objective_prerequisite_release_fk FOREIGN KEY (release_id) REFERENCES teka_v2.curriculum_release (id) ON DELETE RESTRICT,
  CONSTRAINT objective_prerequisite_objective_fk FOREIGN KEY (objective_version_id) REFERENCES teka_v2.objective_version (id) ON DELETE RESTRICT,
  CONSTRAINT objective_prerequisite_prerequisite_fk FOREIGN KEY (prerequisite_version_id) REFERENCES teka_v2.objective_version (id) ON DELETE RESTRICT,
  CONSTRAINT objective_prerequisite_distinct CHECK (objective_version_id <> prerequisite_version_id)
);
--> statement-breakpoint
CREATE TABLE teka_v2.progression_step (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  release_id text NOT NULL,
  academic_year_id text NOT NULL,
  year_start date NOT NULL,
  year_end date NOT NULL,
  grade_code text NOT NULL,
  month text NOT NULL,
  role text NOT NULL,
  objective_version_id uuid NOT NULL,
  position integer NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT progression_step_release_fk FOREIGN KEY (release_id, academic_year_id, year_start, year_end)
    REFERENCES teka_v2.curriculum_release (id, academic_year_id, year_start, year_end) ON DELETE RESTRICT,
  CONSTRAINT progression_step_objective_fk FOREIGN KEY (objective_version_id, grade_code) REFERENCES teka_v2.objective_version (id, grade_code) ON DELETE RESTRICT,
  CONSTRAINT progression_step_position_key UNIQUE (release_id, grade_code, month, position),
  CONSTRAINT progression_step_role_key UNIQUE (release_id, objective_version_id, role),
  CONSTRAINT progression_step_role_check CHECK (role in ('introduce', 'practice', 'consolidate', 'revise')),
  CONSTRAINT progression_step_position_check CHECK (position between 1 and 1000),
  CONSTRAINT progression_step_month_check CHECK (case when month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'
    then make_date(substr(month, 1, 4)::integer, substr(month, 6, 2)::integer, 1) between year_start - (extract(day from year_start)::integer - 1) and year_end
    else false end)
);
--> statement-breakpoint
CREATE INDEX progression_step_objective_idx ON teka_v2.progression_step USING btree (objective_version_id);
--> statement-breakpoint
CREATE TABLE teka_v2.calendar_profile (
  id text PRIMARY KEY,
  academic_year_id text NOT NULL,
  label text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT calendar_profile_year_fk FOREIGN KEY (academic_year_id) REFERENCES teka_v2.academic_year (id) ON DELETE RESTRICT,
  CONSTRAINT calendar_profile_year_key UNIQUE (id, academic_year_id),
  CONSTRAINT calendar_profile_id_format CHECK (id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{1,95}$'),
  CONSTRAINT calendar_profile_label_check CHECK (char_length(label) between 1 and 120 and label = btrim(label))
);
--> statement-breakpoint
CREATE TABLE teka_v2.calendar_profile_version (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id text NOT NULL,
  version_no integer NOT NULL,
  release_id text NOT NULL,
  academic_year_id text NOT NULL,
  year_start date NOT NULL,
  year_end date NOT NULL,
  effective_from date NOT NULL,
  settings jsonb NOT NULL,
  settings_sha256 text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT calendar_profile_version_profile_fk FOREIGN KEY (profile_id, academic_year_id) REFERENCES teka_v2.calendar_profile (id, academic_year_id) ON DELETE RESTRICT,
  CONSTRAINT calendar_profile_version_release_fk FOREIGN KEY (release_id, academic_year_id, year_start, year_end)
    REFERENCES teka_v2.curriculum_release (id, academic_year_id, year_start, year_end) ON DELETE RESTRICT,
  CONSTRAINT calendar_profile_version_no_key UNIQUE (profile_id, version_no),
  CONSTRAINT calendar_profile_version_release_key UNIQUE (profile_id, release_id),
  CONSTRAINT calendar_profile_version_bounds_key UNIQUE (id, academic_year_id, year_start, year_end),
  CONSTRAINT calendar_profile_version_no_check CHECK (version_no >= 1),
  CONSTRAINT calendar_profile_version_effective_check CHECK (effective_from between year_start and year_end),
  CONSTRAINT calendar_profile_version_settings_check CHECK (jsonb_typeof(settings) = 'object' and octet_length(settings::text) <= 65536 and jsonb_typeof(settings->'schema') IS NOT DISTINCT FROM 'string'),
  CONSTRAINT calendar_profile_version_sha256_check CHECK (settings_sha256 ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE teka_v2.media_asset (
  id text PRIMARY KEY,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT media_asset_id_format CHECK (id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{1,95}$')
);
--> statement-breakpoint
CREATE TABLE teka_v2.media_asset_version (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_id text NOT NULL,
  version_no integer NOT NULL,
  release_id text NOT NULL,
  sha256 text NOT NULL,
  media_type text NOT NULL,
  byte_size integer NOT NULL,
  width integer,
  height integer,
  metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT media_asset_version_asset_fk FOREIGN KEY (asset_id) REFERENCES teka_v2.media_asset (id) ON DELETE RESTRICT,
  CONSTRAINT media_asset_version_release_fk FOREIGN KEY (release_id) REFERENCES teka_v2.curriculum_release (id) ON DELETE RESTRICT,
  CONSTRAINT media_asset_version_no_key UNIQUE (asset_id, version_no),
  CONSTRAINT media_asset_version_digest_key UNIQUE (asset_id, sha256),
  CONSTRAINT media_asset_version_no_check CHECK (version_no >= 1),
  CONSTRAINT media_asset_version_sha256_check CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT media_asset_version_type_check CHECK (media_type in ('image/png', 'image/jpeg', 'image/webp', 'image/svg+xml', 'audio/mpeg', 'audio/ogg', 'audio/wav')),
  CONSTRAINT media_asset_version_size_check CHECK (byte_size between 1 and 52428800),
  CONSTRAINT media_asset_version_dimensions_check CHECK ((width is null and height is null) or (width between 1 and 20000 and height between 1 and 20000)),
  CONSTRAINT media_asset_version_metadata_check CHECK (jsonb_typeof(metadata) = 'object' and octet_length(metadata::text) <= 16384)
);
--> statement-breakpoint
CREATE INDEX media_asset_version_release_idx ON teka_v2.media_asset_version USING btree (release_id);
--> statement-breakpoint
CREATE TABLE teka_v2.media_review (
  media_version_id uuid PRIMARY KEY,
  status text NOT NULL,
  decided_by text NOT NULL,
  note text,
  decided_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT media_review_version_fk FOREIGN KEY (media_version_id) REFERENCES teka_v2.media_asset_version (id) ON DELETE RESTRICT,
  CONSTRAINT media_review_status_check CHECK (status in ('approved', 'rejected')),
  CONSTRAINT media_review_decided_by_check CHECK (char_length(decided_by) between 1 and 120),
  CONSTRAINT media_review_note_check CHECK (note is null or char_length(note) <= 1000)
);
--> statement-breakpoint
CREATE TABLE teka_v2.lesson (
  id text PRIMARY KEY,
  grade_code text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT lesson_grade_fk FOREIGN KEY (grade_code) REFERENCES teka_v2.grade (code) ON DELETE RESTRICT,
  CONSTRAINT lesson_grade_key UNIQUE (id, grade_code),
  CONSTRAINT lesson_id_format CHECK (id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{1,95}$')
);
--> statement-breakpoint
CREATE TABLE teka_v2.lesson_version (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lesson_id text NOT NULL,
  grade_code text NOT NULL,
  version_no integer NOT NULL,
  release_id text NOT NULL,
  template_ref text NOT NULL,
  schema_ref text NOT NULL,
  content jsonb NOT NULL,
  content_sha256 text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT lesson_version_lesson_fk FOREIGN KEY (lesson_id, grade_code) REFERENCES teka_v2.lesson (id, grade_code) ON DELETE RESTRICT,
  CONSTRAINT lesson_version_release_fk FOREIGN KEY (release_id) REFERENCES teka_v2.curriculum_release (id) ON DELETE RESTRICT,
  CONSTRAINT lesson_version_no_key UNIQUE (lesson_id, version_no),
  CONSTRAINT lesson_version_release_key UNIQUE (lesson_id, release_id),
  CONSTRAINT lesson_version_grade_key UNIQUE (id, grade_code),
  CONSTRAINT lesson_version_owner_key UNIQUE (id, release_id),
  CONSTRAINT lesson_version_no_check CHECK (version_no >= 1),
  CONSTRAINT lesson_version_template_ref_check CHECK (template_ref ~ '^[a-z0-9][a-z0-9.-]{1,63}/[0-9]{1,4}$'),
  CONSTRAINT lesson_version_schema_ref_check CHECK (schema_ref ~ '^[a-z0-9][a-z0-9.-]{1,63}/[0-9]{1,4}$'),
  CONSTRAINT lesson_version_content_check CHECK (jsonb_typeof(content) = 'object' and octet_length(content::text) <= 262144),
  CONSTRAINT lesson_version_sha256_check CHECK (content_sha256 ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE INDEX lesson_version_release_idx ON teka_v2.lesson_version USING btree (release_id);
--> statement-breakpoint
CREATE TABLE teka_v2.lesson_media (
  lesson_version_id uuid NOT NULL,
  release_id text NOT NULL,
  slot text NOT NULL,
  media_version_id uuid NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT lesson_media_pkey PRIMARY KEY (lesson_version_id, slot),
  CONSTRAINT lesson_media_lesson_fk FOREIGN KEY (lesson_version_id, release_id) REFERENCES teka_v2.lesson_version (id, release_id) ON DELETE RESTRICT,
  CONSTRAINT lesson_media_version_fk FOREIGN KEY (media_version_id) REFERENCES teka_v2.media_asset_version (id) ON DELETE RESTRICT,
  CONSTRAINT lesson_media_slot_check CHECK (slot ~ '^[a-z][a-z0-9_.-]{0,47}$')
);
--> statement-breakpoint
CREATE INDEX lesson_media_media_idx ON teka_v2.lesson_media USING btree (media_version_id);
--> statement-breakpoint
CREATE TABLE teka_v2.daily_assignment (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  release_id text NOT NULL,
  calendar_profile_version_id uuid NOT NULL,
  academic_year_id text NOT NULL,
  year_start date NOT NULL,
  year_end date NOT NULL,
  grade_code text NOT NULL,
  assignment_date date NOT NULL,
  slot smallint DEFAULT 1 NOT NULL,
  lesson_version_id uuid NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT daily_assignment_release_fk FOREIGN KEY (release_id, academic_year_id) REFERENCES teka_v2.curriculum_release (id, academic_year_id) ON DELETE RESTRICT,
  CONSTRAINT daily_assignment_calendar_fk FOREIGN KEY (calendar_profile_version_id, academic_year_id, year_start, year_end)
    REFERENCES teka_v2.calendar_profile_version (id, academic_year_id, year_start, year_end) ON DELETE RESTRICT,
  CONSTRAINT daily_assignment_lesson_fk FOREIGN KEY (lesson_version_id, grade_code) REFERENCES teka_v2.lesson_version (id, grade_code) ON DELETE RESTRICT,
  CONSTRAINT daily_assignment_slot_key UNIQUE (release_id, calendar_profile_version_id, grade_code, assignment_date, slot),
  CONSTRAINT daily_assignment_date_in_year CHECK (assignment_date between year_start and year_end),
  CONSTRAINT daily_assignment_slot_check CHECK (slot between 1 and 4)
);
--> statement-breakpoint
CREATE INDEX daily_assignment_lookup_idx ON teka_v2.daily_assignment USING btree (calendar_profile_version_id, grade_code, assignment_date);
--> statement-breakpoint
CREATE INDEX daily_assignment_lesson_idx ON teka_v2.daily_assignment USING btree (lesson_version_id);
--> statement-breakpoint
CREATE TABLE teka_v2.child_grade_enrollment (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL,
  child_id uuid NOT NULL,
  grade_code text NOT NULL,
  calendar_profile_version_id uuid NOT NULL,
  academic_year_id text NOT NULL,
  year_start date NOT NULL,
  year_end date NOT NULL,
  start_date date,
  opened_at timestamp with time zone DEFAULT now() NOT NULL,
  closed_at timestamp with time zone,
  created_by_user_id uuid NOT NULL,
  CONSTRAINT child_grade_enrollment_child_household_fk FOREIGN KEY (child_id, household_id) REFERENCES public.child_profile (id, household_id) ON DELETE CASCADE,
  CONSTRAINT child_grade_enrollment_grade_fk FOREIGN KEY (grade_code) REFERENCES teka_v2.grade (code) ON DELETE RESTRICT,
  CONSTRAINT child_grade_enrollment_calendar_fk FOREIGN KEY (calendar_profile_version_id, academic_year_id, year_start, year_end)
    REFERENCES teka_v2.calendar_profile_version (id, academic_year_id, year_start, year_end) ON DELETE RESTRICT,
  CONSTRAINT child_grade_enrollment_start_within_year CHECK (start_date is null or start_date between year_start and year_end),
  CONSTRAINT child_grade_enrollment_close_after_open CHECK (closed_at is null or closed_at >= opened_at)
);
--> statement-breakpoint
CREATE UNIQUE INDEX child_grade_enrollment_one_open_uq ON teka_v2.child_grade_enrollment USING btree (child_id, household_id) WHERE closed_at is null;
--> statement-breakpoint
CREATE INDEX child_grade_enrollment_household_child_idx ON teka_v2.child_grade_enrollment USING btree (household_id, child_id);
--> statement-breakpoint

-- 2. Row guards (SECURITY INVOKER, owner teka_migrator; they fire as the writer) -------------------
-- 2a. Rows that never change (stable identities, years, audit, approvals); also every TRUNCATE.
CREATE FUNCTION teka_v2.refuse_change() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  RAISE EXCEPTION 'teka_v2.% rows are immutable (%)', TG_TABLE_NAME, TG_OP USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_immutable_row';
END;
$$;
--> statement-breakpoint
-- 2b. The grade registry is additive: a code is permanent (never renamed, never deleted); its
-- display name, sort order and active flag may change (migrator only).
CREATE FUNCTION teka_v2.grade_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'a grade is never deleted (deactivate it)' USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_grade_permanent';
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.created_at := pg_catalog.clock_timestamp();
    RETURN NEW;
  END IF;
  IF NEW.code IS DISTINCT FROM OLD.code OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'a grade code is immutable' USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_grade_permanent';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION teka_v2.runtime_toggle_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'the runtime toggle row is never deleted' USING ERRCODE = '23514', CONSTRAINT = 'runtime_toggle_singleton';
  END IF;
  NEW.updated_at := pg_catalog.clock_timestamp();
  RETURN NEW;
END;
$$;
--> statement-breakpoint
-- 2c. Releases: created draft; the ONLY change is the one-way publication by publish_release()
-- (transaction-local marker teka_v2.publishing = the release id); never deleted.
CREATE FUNCTION teka_v2.release_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status IS DISTINCT FROM 'draft' OR NEW.published_at IS NOT NULL THEN
      RAISE EXCEPTION 'a curriculum release is created as a draft' USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_release_lifecycle';
    END IF;
    NEW.created_at := pg_catalog.clock_timestamp();
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'a curriculum release is never deleted' USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_release_lifecycle';
  END IF;
  IF OLD.status IS DISTINCT FROM 'draft' OR NEW.status IS DISTINCT FROM 'published'
     OR (NEW.id, NEW.academic_year_id, NEW.year_start, NEW.year_end, NEW.label, NEW.created_at)
        IS DISTINCT FROM (OLD.id, OLD.academic_year_id, OLD.year_start, OLD.year_end, OLD.label, OLD.created_at) THEN
    RAISE EXCEPTION 'a release changes only by its one-way publication' USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_release_lifecycle';
  END IF;
  IF pg_catalog.current_setting('teka_v2.publishing', true) IS DISTINCT FROM OLD.id THEN
    RAISE EXCEPTION 'a release is published through teka_v2.publish_release only' USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_release_lifecycle';
  END IF;
  NEW.published_at := pg_catalog.clock_timestamp();
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION teka_v2.release_created() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  INSERT INTO teka_v2.release_event (release_id, kind, digest, actor) VALUES (NEW.id, 'created', NULL, current_user::text);
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION teka_v2.release_event_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'teka_v2.release_event rows are immutable' USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_immutable_row';
  END IF;
  IF NEW.kind = 'published' AND pg_catalog.current_setting('teka_v2.publishing', true) IS DISTINCT FROM NEW.release_id THEN
    RAISE EXCEPTION 'a publication event is written by teka_v2.publish_release only' USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_release_lifecycle';
  END IF;
  NEW.recorded_at := pg_catalog.clock_timestamp();
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION teka_v2.published_release_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'the published pointer is never deleted' USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_release_lifecycle';
  END IF;
  IF pg_catalog.current_setting('teka_v2.publishing', true) IS DISTINCT FROM NEW.release_id
     OR NOT EXISTS (SELECT 1 FROM teka_v2.curriculum_release r WHERE r.id = NEW.release_id AND r.status = 'published')
     OR (TG_OP = 'UPDATE' AND NEW.academic_year_id IS DISTINCT FROM OLD.academic_year_id) THEN
    RAISE EXCEPTION 'the published pointer moves through teka_v2.publish_release only' USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_release_lifecycle';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
-- 2d. Whether a row of release p_ref may be referenced from release p_own: the same release, or a
-- published one (published content never changes again). NULL (no such row): the FK answers.
CREATE FUNCTION teka_v2.release_usable(p_ref text, p_own text) RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT p_ref IS NULL OR p_ref = p_own
         OR EXISTS (SELECT 1 FROM teka_v2.curriculum_release r WHERE r.id = p_ref AND r.status = 'published')
$$;
--> statement-breakpoint
-- 2e. Release-bound content: insert / delete only while the release is a DRAFT (the release row is
-- share-locked, so a concurrent publication waits or is waited for); never updated; digests bound
-- to their JSON; references into another release only when that release is published.
CREATE FUNCTION teka_v2.content_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  rid text;
  st text;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'teka_v2.% rows are immutable versions', TG_TABLE_NAME USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_immutable_row';
  END IF;
  IF TG_OP = 'INSERT' THEN
    rid := NEW.release_id;
  ELSE
    rid := OLD.release_id;
  END IF;
  SELECT r.status INTO st FROM teka_v2.curriculum_release r WHERE r.id = rid FOR SHARE;
  IF st IS DISTINCT FROM 'draft' THEN
    RAISE EXCEPTION 'teka_v2.%: only a draft release is written', TG_TABLE_NAME USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_draft_release_only';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  IF TG_TABLE_NAME = 'lesson_version' THEN
    IF NEW.content_sha256 IS DISTINCT FROM public.teka_jsonb_sha256(NEW.content) THEN
      RAISE EXCEPTION 'a lesson version digest is the SHA-256 of its content' USING ERRCODE = '23514', CONSTRAINT = 'lesson_version_sha256_bound';
    END IF;
  ELSIF TG_TABLE_NAME = 'calendar_profile_version' THEN
    IF NEW.settings_sha256 IS DISTINCT FROM public.teka_jsonb_sha256(NEW.settings) THEN
      RAISE EXCEPTION 'a calendar profile version digest is the SHA-256 of its settings' USING ERRCODE = '23514', CONSTRAINT = 'calendar_profile_version_sha256_bound';
    END IF;
  ELSIF TG_TABLE_NAME = 'objective_version' THEN
    IF NOT teka_v2.release_usable((SELECT s.release_id FROM teka_v2.source_reference s WHERE s.id = NEW.source_reference_id), rid) THEN
      RAISE EXCEPTION 'a reference into another release needs that release published' USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_reference_release';
    END IF;
  ELSIF TG_TABLE_NAME = 'objective_prerequisite' THEN
    IF NOT teka_v2.release_usable((SELECT o.release_id FROM teka_v2.objective_version o WHERE o.id = NEW.objective_version_id), rid)
       OR NOT teka_v2.release_usable((SELECT o.release_id FROM teka_v2.objective_version o WHERE o.id = NEW.prerequisite_version_id), rid) THEN
      RAISE EXCEPTION 'a reference into another release needs that release published' USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_reference_release';
    END IF;
  ELSIF TG_TABLE_NAME = 'progression_step' THEN
    IF NOT teka_v2.release_usable((SELECT o.release_id FROM teka_v2.objective_version o WHERE o.id = NEW.objective_version_id), rid) THEN
      RAISE EXCEPTION 'a reference into another release needs that release published' USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_reference_release';
    END IF;
  ELSIF TG_TABLE_NAME = 'lesson_media' THEN
    IF NOT teka_v2.release_usable((SELECT m.release_id FROM teka_v2.media_asset_version m WHERE m.id = NEW.media_version_id), rid) THEN
      RAISE EXCEPTION 'a reference into another release needs that release published' USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_reference_release';
    END IF;
  ELSIF TG_TABLE_NAME = 'daily_assignment' THEN
    IF NOT teka_v2.release_usable((SELECT l.release_id FROM teka_v2.lesson_version l WHERE l.id = NEW.lesson_version_id), rid)
       OR NOT teka_v2.release_usable((SELECT c.release_id FROM teka_v2.calendar_profile_version c WHERE c.id = NEW.calendar_profile_version_id), rid) THEN
      RAISE EXCEPTION 'a reference into another release needs that release published' USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_reference_release';
    END IF;
  END IF;
  NEW.created_at := pg_catalog.clock_timestamp();
  RETURN NEW;
END;
$$;
--> statement-breakpoint
-- 2f. The child sidecar: created open, then only closed once (closing changes nothing else).
CREATE FUNCTION teka_v2.child_grade_enrollment_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.closed_at IS NOT NULL THEN
      RAISE EXCEPTION 'a V2 enrollment is created open' USING ERRCODE = '23514', CONSTRAINT = 'child_grade_enrollment_lifecycle';
    END IF;
    NEW.opened_at := pg_catalog.clock_timestamp();
    RETURN NEW;
  END IF;
  IF OLD.closed_at IS NOT NULL THEN
    RAISE EXCEPTION 'a closed V2 enrollment is immutable history' USING ERRCODE = '23514', CONSTRAINT = 'child_grade_enrollment_lifecycle';
  END IF;
  IF (NEW.id, NEW.household_id, NEW.child_id, NEW.grade_code, NEW.calendar_profile_version_id, NEW.academic_year_id, NEW.year_start, NEW.year_end,
      NEW.start_date, NEW.opened_at, NEW.created_by_user_id)
     IS DISTINCT FROM (OLD.id, OLD.household_id, OLD.child_id, OLD.grade_code, OLD.calendar_profile_version_id, OLD.academic_year_id, OLD.year_start,
      OLD.year_end, OLD.start_date, OLD.opened_at, OLD.created_by_user_id) THEN
    RAISE EXCEPTION 'only closing a V2 enrollment is a change' USING ERRCODE = '23514', CONSTRAINT = 'child_grade_enrollment_lifecycle';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER grade_guard BEFORE INSERT OR UPDATE OR DELETE ON teka_v2.grade FOR EACH ROW EXECUTE FUNCTION teka_v2.grade_guard();
--> statement-breakpoint
CREATE TRIGGER runtime_toggle_guard BEFORE INSERT OR UPDATE OR DELETE ON teka_v2.runtime_toggle FOR EACH ROW EXECUTE FUNCTION teka_v2.runtime_toggle_guard();
--> statement-breakpoint
CREATE TRIGGER curriculum_release_guard BEFORE INSERT OR UPDATE OR DELETE ON teka_v2.curriculum_release FOR EACH ROW EXECUTE FUNCTION teka_v2.release_guard();
--> statement-breakpoint
CREATE TRIGGER curriculum_release_created AFTER INSERT ON teka_v2.curriculum_release FOR EACH ROW EXECUTE FUNCTION teka_v2.release_created();
--> statement-breakpoint
CREATE TRIGGER release_event_guard BEFORE INSERT OR UPDATE OR DELETE ON teka_v2.release_event FOR EACH ROW EXECUTE FUNCTION teka_v2.release_event_guard();
--> statement-breakpoint
CREATE TRIGGER published_release_guard BEFORE INSERT OR UPDATE OR DELETE ON teka_v2.published_release FOR EACH ROW EXECUTE FUNCTION teka_v2.published_release_guard();
--> statement-breakpoint
CREATE TRIGGER child_grade_enrollment_guard BEFORE INSERT OR UPDATE ON teka_v2.child_grade_enrollment FOR EACH ROW EXECUTE FUNCTION teka_v2.child_grade_enrollment_guard();
--> statement-breakpoint
DO $$
DECLARE
  t text;
BEGIN
  -- Stable identities, years and approvals: never updated or deleted.
  FOREACH t IN ARRAY ARRAY['academic_year', 'objective', 'calendar_profile', 'media_asset', 'media_review', 'lesson'] LOOP
    EXECUTE pg_catalog.format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON teka_v2.%I FOR EACH ROW EXECUTE FUNCTION teka_v2.refuse_change()', t || '_immutable', t);
  END LOOP;
  -- Release-bound content.
  FOREACH t IN ARRAY ARRAY['source_edition', 'source_reference', 'objective_version', 'objective_prerequisite', 'progression_step', 'calendar_profile_version',
                           'media_asset_version', 'lesson_version', 'lesson_media', 'daily_assignment'] LOOP
    EXECUTE pg_catalog.format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE OR DELETE ON teka_v2.%I FOR EACH ROW EXECUTE FUNCTION teka_v2.content_guard()', t || '_content_guard', t);
  END LOOP;
  -- No TRUNCATE of any foundation table (the household-zone sidecar has no TRUNCATE privilege for anyone but its owner, like V1).
  FOREACH t IN ARRAY ARRAY['grade', 'academic_year', 'runtime_toggle', 'curriculum_release', 'release_event', 'published_release', 'source_edition', 'source_reference',
                           'objective', 'objective_version', 'objective_prerequisite', 'progression_step', 'calendar_profile', 'calendar_profile_version', 'media_asset',
                           'media_asset_version', 'media_review', 'lesson', 'lesson_version', 'lesson_media', 'daily_assignment'] LOOP
    EXECUTE pg_catalog.format('CREATE TRIGGER %I BEFORE TRUNCATE ON teka_v2.%I FOR EACH STATEMENT EXECUTE FUNCTION teka_v2.refuse_change()', t || '_no_truncate', t);
  END LOOP;
END
$$;
--> statement-breakpoint

-- 3. Migrator operations (SECURITY INVOKER; EXECUTE for the owner teka_migrator only) --------------
-- 3a. Additive, idempotent grade registration: 'created', 'unchanged', or a refusal when the code
-- exists with another name or sort order (never a silent overwrite).
CREATE FUNCTION teka_v2.ensure_grade(p_code text, p_display_name text, p_sort_order integer) RETURNS text
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  g record;
BEGIN
  SELECT x.display_name, x.sort_order INTO g FROM teka_v2.grade x WHERE x.code = p_code;
  IF FOUND THEN
    IF g.display_name IS DISTINCT FROM p_display_name OR g.sort_order IS DISTINCT FROM p_sort_order THEN
      RAISE EXCEPTION 'grade % exists with another display name or sort order', p_code USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_grade_conflict';
    END IF;
    RETURN 'unchanged';
  END IF;
  INSERT INTO teka_v2.grade (code, display_name, sort_order) VALUES (p_code, p_display_name, p_sort_order);
  RETURN 'created';
END;
$$;
--> statement-breakpoint
-- 3b. Idempotent draft release creation on a known academic year (its bounds are copied).
CREATE FUNCTION teka_v2.create_draft_release(p_id text, p_academic_year text, p_label text) RETURNS text
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  r record;
  y record;
BEGIN
  SELECT x.academic_year_id, x.label INTO r FROM teka_v2.curriculum_release x WHERE x.id = p_id;
  IF FOUND THEN
    IF r.academic_year_id IS DISTINCT FROM p_academic_year OR r.label IS DISTINCT FROM p_label THEN
      RAISE EXCEPTION 'release % exists with other facts', p_id USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_release_conflict';
    END IF;
    RETURN 'unchanged';
  END IF;
  SELECT a.id, a.start_date, a.end_date INTO y FROM teka_v2.academic_year a WHERE a.id = p_academic_year;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'unknown academic year %', p_academic_year USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_release_conflict';
  END IF;
  INSERT INTO teka_v2.curriculum_release (id, academic_year_id, year_start, year_end, label) VALUES (p_id, y.id, y.start_date, y.end_date, p_label);
  RETURN 'created';
END;
$$;
--> statement-breakpoint
-- 3c. THE publication boundary: validates the draft, computes the release digest (SHA-256 of a
-- canonical line manifest of every row), flips the release once, appends the audit event and moves
-- the published pointer of its academic year. All in the caller's transaction.
CREATE FUNCTION teka_v2.publish_release(p_release text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  r record;
  v_manifest text;
  v_digest text;
  v_at timestamptz;
BEGIN
  SELECT x.id, x.academic_year_id, x.status INTO r FROM teka_v2.curriculum_release x WHERE x.id = p_release FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'unknown release %', p_release USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_publish_refused';
  END IF;
  IF r.status <> 'draft' THEN
    RAISE EXCEPTION 'release % is not a draft', p_release USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_publish_refused';
  END IF;
  IF EXISTS (SELECT 1 FROM teka_v2.lesson_media m LEFT JOIN teka_v2.media_review v ON v.media_version_id = m.media_version_id
              WHERE m.release_id = p_release AND v.status IS DISTINCT FROM 'approved') THEN
    RAISE EXCEPTION 'every media version used by a lesson of the release is approved' USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_publish_media_unapproved';
  END IF;
  IF EXISTS (SELECT 1 FROM teka_v2.daily_assignment a JOIN teka_v2.lesson_version l ON l.id = a.lesson_version_id
              WHERE a.release_id = p_release AND NOT teka_v2.release_usable(l.release_id, p_release))
     OR EXISTS (SELECT 1 FROM teka_v2.daily_assignment a JOIN teka_v2.calendar_profile_version c ON c.id = a.calendar_profile_version_id
              WHERE a.release_id = p_release AND NOT teka_v2.release_usable(c.release_id, p_release))
     OR EXISTS (SELECT 1 FROM teka_v2.lesson_media m JOIN teka_v2.media_asset_version v ON v.id = m.media_version_id
              WHERE m.release_id = p_release AND NOT teka_v2.release_usable(v.release_id, p_release))
     OR EXISTS (SELECT 1 FROM teka_v2.progression_step s JOIN teka_v2.objective_version o ON o.id = s.objective_version_id
              WHERE s.release_id = p_release AND NOT teka_v2.release_usable(o.release_id, p_release))
     OR EXISTS (SELECT 1 FROM teka_v2.objective_prerequisite e JOIN teka_v2.objective_version o ON o.id IN (e.objective_version_id, e.prerequisite_version_id)
              WHERE e.release_id = p_release AND NOT teka_v2.release_usable(o.release_id, p_release)) THEN
    RAISE EXCEPTION 'a reference into another release needs that release published' USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_reference_release';
  END IF;
  IF EXISTS (
    WITH RECURSIVE walk(origin, node) AS (
      SELECT e.objective_version_id, e.prerequisite_version_id FROM teka_v2.objective_prerequisite e WHERE e.release_id = p_release
      UNION
      SELECT w.origin, e.prerequisite_version_id FROM walk w JOIN teka_v2.objective_prerequisite e ON e.objective_version_id = w.node AND e.release_id = p_release
    )
    SELECT 1 FROM walk WHERE walk.origin = walk.node
  ) THEN
    RAISE EXCEPTION 'the prerequisite graph of the release is acyclic' USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_publish_prerequisite_cycle';
  END IF;
  v_manifest := pg_catalog.concat_ws(E'\n', 'teka-v2-release/1', p_release, r.academic_year_id,
    coalesce((SELECT pg_catalog.string_agg(pg_catalog.concat_ws(' ', 'S', s.id, s.title, s.publisher, coalesce(s.sha256, '-')), E'\n' ORDER BY s.id COLLATE "C")
                FROM teka_v2.source_edition s WHERE s.release_id = p_release), ''),
    coalesce((SELECT pg_catalog.string_agg(pg_catalog.concat_ws(' ', 'F', s.id, s.source_edition_id, s.locator), E'\n' ORDER BY s.id COLLATE "C")
                FROM teka_v2.source_reference s WHERE s.release_id = p_release), ''),
    coalesce((SELECT pg_catalog.string_agg(pg_catalog.concat_ws(' ', 'O', o.id::text, o.objective_id, o.version_no::text, o.grade_code, coalesce(o.source_reference_id, '-'),
                                                                 public.teka_jsonb_sha256(pg_catalog.jsonb_build_object('family', o.family, 'statement', o.statement, 'metadata', o.metadata))),
                                           E'\n' ORDER BY o.objective_id COLLATE "C", o.version_no)
                FROM teka_v2.objective_version o WHERE o.release_id = p_release), ''),
    coalesce((SELECT pg_catalog.string_agg(pg_catalog.concat_ws(' ', 'R', e.objective_version_id::text, e.prerequisite_version_id::text), E'\n'
                                           ORDER BY e.objective_version_id, e.prerequisite_version_id)
                FROM teka_v2.objective_prerequisite e WHERE e.release_id = p_release), ''),
    coalesce((SELECT pg_catalog.string_agg(pg_catalog.concat_ws(' ', 'P', s.grade_code, s.month, s.position::text, s.role, s.objective_version_id::text), E'\n'
                                           ORDER BY s.grade_code COLLATE "C", s.month COLLATE "C", s.position)
                FROM teka_v2.progression_step s WHERE s.release_id = p_release), ''),
    coalesce((SELECT pg_catalog.string_agg(pg_catalog.concat_ws(' ', 'C', c.id::text, c.profile_id, c.version_no::text, pg_catalog.to_char(c.effective_from, 'YYYY-MM-DD'), c.settings_sha256), E'\n'
                                           ORDER BY c.profile_id COLLATE "C", c.version_no)
                FROM teka_v2.calendar_profile_version c WHERE c.release_id = p_release), ''),
    coalesce((SELECT pg_catalog.string_agg(pg_catalog.concat_ws(' ', 'M', m.id::text, m.asset_id, m.version_no::text, m.sha256, m.media_type, m.byte_size::text,
                                                                 public.teka_jsonb_sha256(m.metadata)), E'\n' ORDER BY m.asset_id COLLATE "C", m.version_no)
                FROM teka_v2.media_asset_version m WHERE m.release_id = p_release), ''),
    coalesce((SELECT pg_catalog.string_agg(pg_catalog.concat_ws(' ', 'L', l.id::text, l.lesson_id, l.version_no::text, l.grade_code, l.template_ref, l.schema_ref, l.content_sha256), E'\n'
                                           ORDER BY l.lesson_id COLLATE "C", l.version_no)
                FROM teka_v2.lesson_version l WHERE l.release_id = p_release), ''),
    coalesce((SELECT pg_catalog.string_agg(pg_catalog.concat_ws(' ', 'X', m.lesson_version_id::text, m.slot, m.media_version_id::text), E'\n'
                                           ORDER BY m.lesson_version_id, m.slot COLLATE "C")
                FROM teka_v2.lesson_media m WHERE m.release_id = p_release), ''),
    coalesce((SELECT pg_catalog.string_agg(pg_catalog.concat_ws(' ', 'A', a.calendar_profile_version_id::text, a.grade_code, pg_catalog.to_char(a.assignment_date, 'YYYY-MM-DD'),
                                                                 a.slot::text, a.lesson_version_id::text), E'\n'
                                           ORDER BY a.calendar_profile_version_id, a.grade_code COLLATE "C", a.assignment_date, a.slot)
                FROM teka_v2.daily_assignment a WHERE a.release_id = p_release), ''));
  v_digest := pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(v_manifest, 'UTF8')), 'hex');
  PERFORM pg_catalog.set_config('teka_v2.publishing', p_release, true);
  UPDATE teka_v2.curriculum_release SET status = 'published', published_at = pg_catalog.clock_timestamp() WHERE id = p_release
  RETURNING published_at INTO v_at;
  INSERT INTO teka_v2.release_event (release_id, kind, digest, actor) VALUES (p_release, 'published', v_digest, current_user::text);
  INSERT INTO teka_v2.published_release (academic_year_id, release_id, published_at) VALUES (r.academic_year_id, p_release, v_at)
  ON CONFLICT (academic_year_id) DO UPDATE SET release_id = EXCLUDED.release_id, published_at = EXCLUDED.published_at;
  PERFORM pg_catalog.set_config('teka_v2.publishing', '', true);
  RETURN pg_catalog.jsonb_build_object('releaseId', p_release, 'academicYear', r.academic_year_id, 'digest', v_digest, 'publishedAt', v_at);
END;
$$;
--> statement-breakpoint

-- 4. The runtime predicate (SECURITY INVOKER: runs as teka_app inside the policies) ---------------
-- True only when the migrator enabled staff draft reads AND the database purpose is an open class
-- AND the EXISTING editorial probe answers a valid pedagogical_admin / editorial_owner role for the
-- current request context. Used as an uncorrelated scalar subquery (one evaluation per statement).
CREATE FUNCTION teka_v2.staff_draft_reader() RETURNS boolean
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  cls text;
BEGIN
  IF NOT coalesce((SELECT g.staff_draft_read FROM teka_v2.runtime_toggle g WHERE g.id = 1), false) THEN
    RETURN false;
  END IF;
  cls := public.teka_database_purpose_class();
  IF cls IS NULL OR cls NOT IN ('fictional_fixture', 'canonical_rehearsal', 'canonical_local', 'canonical_production') THEN
    RETURN false;
  END IF;
  RETURN coalesce(public.teka_editorial_roles() && ARRAY['pedagogical_admin', 'editorial_owner']::text[], false);
END;
$$;
--> statement-breakpoint

-- 5. Function ACLs: no PUBLIC EXECUTE anywhere; the runtime role executes the predicate only. -------
REVOKE ALL ON FUNCTION teka_v2.refuse_change(), teka_v2.grade_guard(), teka_v2.runtime_toggle_guard(), teka_v2.release_guard(), teka_v2.release_created(),
  teka_v2.release_event_guard(), teka_v2.published_release_guard(), teka_v2.release_usable(text, text), teka_v2.content_guard(),
  teka_v2.child_grade_enrollment_guard(), teka_v2.ensure_grade(text, text, integer), teka_v2.create_draft_release(text, text, text),
  teka_v2.publish_release(text), teka_v2.staff_draft_reader() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION teka_v2.staff_draft_reader() TO teka_app;
--> statement-breakpoint

-- 6. Row-level security ------------------------------------------------------------------------------
-- Foundation tables: ENABLE (the owner teka_migrator seeds and publishes; it is exempt as owner).
-- Default deny for teka_app: only the SELECT policies below. grade, academic_year and
-- runtime_toggle are public reference rows (no RLS, SELECT only).
-- The child sidecar: ENABLE + FORCE (household zone, exactly like V1: the owner has no policy).
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['curriculum_release', 'release_event', 'published_release', 'source_edition', 'source_reference', 'objective', 'objective_version',
                           'objective_prerequisite', 'progression_step', 'calendar_profile', 'calendar_profile_version', 'media_asset', 'media_asset_version',
                           'media_review', 'lesson', 'lesson_version', 'lesson_media', 'daily_assignment', 'child_grade_enrollment'] LOOP
    EXECUTE pg_catalog.format('ALTER TABLE teka_v2.%I ENABLE ROW LEVEL SECURITY', t);
  END LOOP;
  -- Published content (toggle published_read) and staff draft reads (toggle staff_draft_read +
  -- editorial MFA actor), for the release-bound tables readable by the runtime.
  FOREACH t IN ARRAY ARRAY['source_edition', 'source_reference', 'objective_version', 'objective_prerequisite', 'progression_step', 'calendar_profile_version',
                           'media_asset_version', 'lesson_version', 'lesson_media', 'daily_assignment'] LOOP
    EXECUTE pg_catalog.format(
      'CREATE POLICY %I ON teka_v2.%I FOR SELECT TO teka_app USING ((SELECT g.published_read FROM teka_v2.runtime_toggle g WHERE g.id = 1) '
      'AND EXISTS (SELECT 1 FROM teka_v2.curriculum_release r WHERE r.id = %I.release_id AND r.status = ''published''))',
      t || '_published_read', t, t);
    EXECUTE pg_catalog.format('CREATE POLICY %I ON teka_v2.%I FOR SELECT TO teka_app USING ((SELECT teka_v2.staff_draft_reader()))', t || '_staff_draft_read', t);
  END LOOP;
END
$$;
--> statement-breakpoint
ALTER TABLE teka_v2.child_grade_enrollment FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY curriculum_release_published_read ON teka_v2.curriculum_release FOR SELECT TO teka_app
  USING ((SELECT g.published_read FROM teka_v2.runtime_toggle g WHERE g.id = 1) AND status = 'published');
--> statement-breakpoint
CREATE POLICY curriculum_release_staff_draft_read ON teka_v2.curriculum_release FOR SELECT TO teka_app USING ((SELECT teka_v2.staff_draft_reader()));
--> statement-breakpoint
CREATE POLICY published_release_published_read ON teka_v2.published_release FOR SELECT TO teka_app
  USING ((SELECT g.published_read FROM teka_v2.runtime_toggle g WHERE g.id = 1));
--> statement-breakpoint
CREATE POLICY published_release_staff_draft_read ON teka_v2.published_release FOR SELECT TO teka_app USING ((SELECT teka_v2.staff_draft_reader()));
--> statement-breakpoint
-- Approval statuses are an editorial concern: staff only.
CREATE POLICY media_review_staff_draft_read ON teka_v2.media_review FOR SELECT TO teka_app USING ((SELECT teka_v2.staff_draft_reader()));
--> statement-breakpoint
-- The child sidecar. The context requirement is restated (restrictive). Reads go through the V1
-- child row as teka_app: public.child_profile's own policies decide (owner or granted caregiver of
-- an active membership of an active household, with a valid context); an archived child's V2
-- enrollment is not served. The owner enrols (toggle family_enrollment_write, an active grade, a
-- calendar profile version the runtime can see, i.e. published) and closes; nobody deletes.
CREATE POLICY child_grade_enrollment_ctx_required ON teka_v2.child_grade_enrollment AS RESTRICTIVE FOR ALL TO teka_app
  USING (public.teka_ctx_user() IS NOT NULL) WITH CHECK (public.teka_ctx_user() IS NOT NULL);
--> statement-breakpoint
CREATE POLICY child_grade_enrollment_read ON teka_v2.child_grade_enrollment FOR SELECT TO teka_app
  USING (EXISTS (SELECT 1 FROM public.child_profile c
                  WHERE c.id = child_grade_enrollment.child_id AND c.household_id = child_grade_enrollment.household_id AND c.archived_at IS NULL));
--> statement-breakpoint
CREATE POLICY child_grade_enrollment_owner_insert ON teka_v2.child_grade_enrollment FOR INSERT TO teka_app
  WITH CHECK ((SELECT g.family_enrollment_write FROM teka_v2.runtime_toggle g WHERE g.id = 1)
    AND public.teka_rls_is_owner(household_id) AND created_by_user_id = public.teka_ctx_user()
    AND EXISTS (SELECT 1 FROM public.child_profile c
                 WHERE c.id = child_grade_enrollment.child_id AND c.household_id = child_grade_enrollment.household_id AND c.archived_at IS NULL)
    AND EXISTS (SELECT 1 FROM teka_v2.grade x WHERE x.code = child_grade_enrollment.grade_code AND x.active)
    AND EXISTS (SELECT 1 FROM teka_v2.calendar_profile_version v WHERE v.id = child_grade_enrollment.calendar_profile_version_id));
--> statement-breakpoint
CREATE POLICY child_grade_enrollment_owner_update ON teka_v2.child_grade_enrollment FOR UPDATE TO teka_app
  USING (public.teka_rls_is_owner(household_id))
  WITH CHECK (public.teka_rls_is_owner(household_id) AND (SELECT g.family_enrollment_write FROM teka_v2.runtime_toggle g WHERE g.id = 1));
--> statement-breakpoint

-- 7. Runtime privileges (SELECT surface; the sidecar's owner write columns). Nothing for teka_editor
-- or teka_authz: they cannot even resolve the schema.
GRANT USAGE ON SCHEMA teka_v2 TO teka_app;
--> statement-breakpoint
GRANT SELECT ON teka_v2.grade, teka_v2.academic_year, teka_v2.runtime_toggle TO teka_app;
--> statement-breakpoint
GRANT SELECT ON teka_v2.curriculum_release, teka_v2.published_release, teka_v2.source_edition, teka_v2.source_reference, teka_v2.objective_version,
  teka_v2.objective_prerequisite, teka_v2.progression_step, teka_v2.calendar_profile_version, teka_v2.media_asset_version, teka_v2.media_review,
  teka_v2.lesson_version, teka_v2.lesson_media, teka_v2.daily_assignment TO teka_app;
--> statement-breakpoint
GRANT SELECT ON teka_v2.child_grade_enrollment TO teka_app;
--> statement-breakpoint
GRANT INSERT (household_id, child_id, grade_code, calendar_profile_version_id, academic_year_id, year_start, year_end, start_date, created_by_user_id)
  ON teka_v2.child_grade_enrollment TO teka_app;
--> statement-breakpoint
GRANT UPDATE (closed_at) ON teka_v2.child_grade_enrollment TO teka_app;
--> statement-breakpoint

-- 8. Seed (reference rows only; no content): the toggle row (all deny), the grade registry and the
-- 2026-2027 academic year (the bounds of public.academic_year, migration 0004).
INSERT INTO teka_v2.runtime_toggle (id) VALUES (1);
--> statement-breakpoint
SELECT teka_v2.ensure_grade('PS', 'Petite section', 10), teka_v2.ensure_grade('MS', 'Moyenne section', 20), teka_v2.ensure_grade('GS', 'Grande section', 30);
--> statement-breakpoint
INSERT INTO teka_v2.academic_year (id, start_date, end_date) VALUES ('2026-2027', DATE '2026-09-01', DATE '2027-07-02');
--> statement-breakpoint

-- 9. Self-check: fail the whole migration unless the authority model is exactly as reviewed. --------
DO $$
DECLARE
  bad int;
BEGIN
  SELECT count(*) INTO bad
    FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'teka_v2'
     AND (p.prosecdef OR pg_catalog.pg_get_userbyid(p.proowner) <> current_user
          OR p.proconfig IS NULL OR NOT ('search_path=pg_catalog, pg_temp' = ANY (p.proconfig))
          OR pg_catalog.has_function_privilege('public', p.oid, 'EXECUTE')
          OR pg_catalog.has_function_privilege('teka_editor', p.oid, 'EXECUTE') OR pg_catalog.has_function_privilege('teka_authz', p.oid, 'EXECUTE')
          OR (p.proname <> 'staff_draft_reader' AND pg_catalog.has_function_privilege('teka_app', p.oid, 'EXECUTE')));
  IF bad <> 0 THEN
    RAISE EXCEPTION 'teka_v2 function inventory check failed (% function(s))', bad;
  END IF;
  SELECT count(*) INTO bad
    FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'teka_v2' AND c.relkind = 'r'
     AND (pg_catalog.pg_get_userbyid(c.relowner) <> current_user
          OR (NOT c.relrowsecurity AND c.relname NOT IN ('grade', 'academic_year', 'runtime_toggle'))
          OR pg_catalog.has_table_privilege('teka_app', c.oid, 'INSERT') OR pg_catalog.has_table_privilege('teka_app', c.oid, 'UPDATE')
          OR pg_catalog.has_table_privilege('teka_app', c.oid, 'DELETE') OR pg_catalog.has_table_privilege('teka_app', c.oid, 'TRUNCATE')
          OR pg_catalog.has_table_privilege('teka_app', c.oid, 'REFERENCES') OR pg_catalog.has_table_privilege('teka_app', c.oid, 'TRIGGER')
          OR (c.relname <> 'child_grade_enrollment'
              AND (pg_catalog.has_any_column_privilege('teka_app', c.oid, 'INSERT') OR pg_catalog.has_any_column_privilege('teka_app', c.oid, 'UPDATE')))
          OR pg_catalog.has_any_column_privilege('teka_editor', c.oid, 'SELECT') OR pg_catalog.has_any_column_privilege('teka_authz', c.oid, 'SELECT'));
  IF bad <> 0 THEN
    RAISE EXCEPTION 'teka_v2 table privilege check failed (% table(s))', bad;
  END IF;
  IF (SELECT count(*) FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'teka_v2' AND c.relkind = 'r') <> 22
     OR NOT (SELECT c.relforcerowsecurity FROM pg_catalog.pg_class c WHERE c.oid = 'teka_v2.child_grade_enrollment'::pg_catalog.regclass) THEN
    RAISE EXCEPTION 'teka_v2 table inventory check failed';
  END IF;
  IF pg_catalog.has_schema_privilege('teka_editor', 'teka_v2', 'USAGE') OR pg_catalog.has_schema_privilege('teka_authz', 'teka_v2', 'USAGE')
     OR pg_catalog.has_schema_privilege('public', 'teka_v2', 'USAGE') OR pg_catalog.has_schema_privilege('teka_app', 'teka_v2', 'CREATE') THEN
    RAISE EXCEPTION 'teka_v2 schema privilege check failed';
  END IF;
  -- The V1 inventories this migration must not touch.
  IF (SELECT count(*) FROM pg_catalog.pg_proc p WHERE pg_catalog.pg_get_userbyid(p.proowner) = 'teka_editor') <> 13
     OR public.teka_schema_release() IS DISTINCT FROM '0023_production_purpose' THEN
    RAISE EXCEPTION 'migration 0024 must leave the V1 authority model and the readiness marker unchanged';
  END IF;
  IF (SELECT pg_catalog.array_agg(g.code ORDER BY g.sort_order) FROM teka_v2.grade g) IS DISTINCT FROM ARRAY['PS', 'MS', 'GS']::text[] THEN
    RAISE EXCEPTION 'teka_v2 grade seed check failed';
  END IF;
END
$$;
