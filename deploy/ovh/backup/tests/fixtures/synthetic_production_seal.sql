-- SYNTHETIC FIXTURE for the disposable backup/restore rehearsal. NOT a Teka migration, never run outside a
-- disposable offline container. It mirrors ONLY the seal semantics the backup tools depend on:
--   * public.database_purpose: the 0022 column set, with the 0023 purpose/name CHECKs (canonical_production,
--     teka_production);
--   * public.teka_database_purpose_class(): the body of 0023 lines 147-177, verbatim;
--   * public.teka_is_disposable_database(): the body of 0012 lines 58-61, verbatim;
--   * a SIMPLIFIED seal guard (binding derived, never supplied; production sealed by a teka_migrator session) and an
--     immutability guard. The real guard (0022/0023) also checks curriculum, emptiness and locks; not reproduced here.
-- Data rows are fictional ("synthetic-…@example.invalid"); nothing comes from any real database.
-- Run as a teka_migrator SESSION on database teka_production.
\set ON_ERROR_STOP on
CREATE SCHEMA drizzle;
CREATE TABLE drizzle.__drizzle_migrations (id serial PRIMARY KEY, hash text NOT NULL, created_at bigint);
INSERT INTO drizzle.__drizzle_migrations (hash, created_at)
  SELECT pg_catalog.md5('synthetic-migration-' || g), 1760000000000 + g FROM pg_catalog.generate_series(1, 24) g;

CREATE FUNCTION public.teka_is_disposable_database() RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT pg_catalog.current_database() ~ '^teka_(test|e2e)_[a-z0-9_]{6,48}$'
$$;

CREATE TABLE public.database_purpose (
  id smallint PRIMARY KEY CONSTRAINT database_purpose_singleton CHECK (id = 1),
  purpose text NOT NULL CONSTRAINT database_purpose_purpose_check CHECK (purpose IN ('canonical_local', 'canonical_rehearsal', 'canonical_production')),
  database_name text NOT NULL CONSTRAINT database_purpose_name_check CHECK (database_name ~ '^teka_(dev|production|test_[a-z0-9_]{6,48}|e2e_[a-z0-9_]{6,48})$'),
  system_identifier text NOT NULL CONSTRAINT database_purpose_sysid_check CHECK (system_identifier ~ '^[0-9]{1,20}$'),
  curriculum_revision_id text NOT NULL,
  sealed_by text NOT NULL CONSTRAINT database_purpose_sealed_by_check CHECK (char_length(sealed_by) BETWEEN 1 AND 63),
  sealed_at timestamp with time zone NOT NULL
);

-- SIMPLIFIED synthetic seal guard (see header).
CREATE FUNCTION public.teka_database_purpose_seal_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NEW.database_name IS NOT NULL OR NEW.system_identifier IS NOT NULL OR NEW.curriculum_revision_id IS NOT NULL
     OR NEW.sealed_by IS NOT NULL OR NEW.sealed_at IS NOT NULL THEN
    RAISE EXCEPTION 'a seal names only its purpose; a supplied or copied binding is refused, never re-bound';
  END IF;
  IF NEW.purpose = 'canonical_production' AND (current_user::text <> 'teka_migrator' OR session_user::text <> 'teka_migrator') THEN
    RAISE EXCEPTION 'the production purpose is sealed by teka_migrator only';
  END IF;
  NEW.database_name := pg_catalog.current_database();
  NEW.system_identifier := (SELECT c.system_identifier::text FROM pg_catalog.pg_control_system() c);
  NEW.curriculum_revision_id := 'synthetic-curriculum';
  NEW.sealed_by := current_user::text;
  NEW.sealed_at := pg_catalog.clock_timestamp();
  IF NEW.purpose = 'canonical_production' AND NEW.database_name <> 'teka_production' THEN
    RAISE EXCEPTION 'this database name cannot carry this purpose';
  END IF;
  RETURN NEW;
END
$$;
CREATE FUNCTION public.teka_database_purpose_immutable() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  RAISE EXCEPTION 'the database purpose is immutable';
END
$$;
CREATE TRIGGER database_purpose_seal BEFORE INSERT ON public.database_purpose FOR EACH ROW EXECUTE FUNCTION public.teka_database_purpose_seal_guard();
CREATE TRIGGER database_purpose_immutable BEFORE UPDATE OR DELETE ON public.database_purpose FOR EACH ROW EXECUTE FUNCTION public.teka_database_purpose_immutable();
CREATE TRIGGER database_purpose_no_truncate BEFORE TRUNCATE ON public.database_purpose FOR EACH STATEMENT EXECUTE FUNCTION public.teka_database_purpose_immutable();

-- 0023 lines 147-177, verbatim.
CREATE OR REPLACE FUNCTION public.teka_database_purpose_class() RETURNS text
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  n bigint;
  p record;
  sysid text;
BEGIN
  SELECT count(x.id) INTO n FROM public.database_purpose x;
  IF n = 0 THEN
    RETURN CASE WHEN public.teka_is_disposable_database() THEN 'fictional_fixture' ELSE 'closed' END;
  END IF;
  IF n <> 1 THEN
    RETURN 'closed';
  END IF;
  SELECT x.id, x.purpose, x.database_name, x.system_identifier INTO p FROM public.database_purpose x;
  SELECT c.system_identifier::text INTO sysid FROM pg_catalog.pg_control_system() AS c;
  IF p.id IS DISTINCT FROM 1 OR p.database_name IS DISTINCT FROM pg_catalog.current_database() OR p.system_identifier IS DISTINCT FROM sysid THEN
    RETURN 'closed';
  END IF;
  IF p.purpose = 'canonical_local' AND p.database_name = 'teka_dev' THEN
    RETURN 'canonical_local';
  END IF;
  IF p.purpose = 'canonical_rehearsal' AND p.database_name ~ '^teka_(test|e2e)_[a-z0-9_]{6,48}$' THEN
    RETURN 'canonical_rehearsal';
  END IF;
  IF p.purpose = 'canonical_production' AND p.database_name = 'teka_production' THEN
    RETURN 'canonical_production';
  END IF;
  RETURN 'closed';
END;
$$;

-- The seal: names only (id, purpose); the binding is derived by the guard.
INSERT INTO public.database_purpose (id, purpose) VALUES (1, 'canonical_production');

-- Fictional application-shaped tables (account + child zone under FORCE RLS), owned by teka_migrator.
CREATE TABLE public.auth_user (id integer PRIMARY KEY, email text NOT NULL UNIQUE, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.child_profile (id integer PRIMARY KEY, household_id integer NOT NULL, display_name text NOT NULL);
CREATE TABLE public.lesson_progress (id bigserial PRIMARY KEY, child_id integer NOT NULL REFERENCES public.child_profile (id), note text);
INSERT INTO public.auth_user (id, email) SELECT g, 'synthetic-' || g || '@example.invalid' FROM pg_catalog.generate_series(1, 50) g;
INSERT INTO public.child_profile (id, household_id, display_name) SELECT g, 1, 'Enfant fictif ' || g FROM pg_catalog.generate_series(1, 20) g;
-- RLS after the fictional rows (FORCE applies to the owner; pg_dump/restore run as superuser, which bypasses RLS).
ALTER TABLE public.child_profile ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.child_profile FORCE ROW LEVEL SECURITY;
CREATE POLICY child_profile_household ON public.child_profile TO teka_app
  USING (household_id = pg_catalog.current_setting('teka.household_id', true)::integer);
INSERT INTO public.lesson_progress (child_id, note) SELECT 1 + (g % 20), E'ligne fictive\\avec \\\\connect dans les données\n' || g
  FROM pg_catalog.generate_series(1, 500) g;
GRANT USAGE ON SCHEMA public TO teka_app;
GRANT SELECT, INSERT, UPDATE ON public.child_profile, public.lesson_progress TO teka_app;
GRANT SELECT ON public.database_purpose TO teka_app, teka_authz, teka_editor;
GRANT EXECUTE ON FUNCTION public.teka_database_purpose_class() TO teka_app, teka_authz, teka_editor;
