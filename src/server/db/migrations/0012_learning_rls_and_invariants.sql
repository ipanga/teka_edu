-- Phase 3C.2 reviewed migration 0012 (hand-written): invariants of the publication data
-- contracts and of the learning sessions (migration 0011) that the Drizzle schema cannot
-- express, the strictly-disposable test clock, row-level security, the purpose-specific
-- child row-lock helper and the grants. Applied by scripts/db/migrate.ts as teka_migrator
-- inside the single migrator transaction (all statements commit together or not at all).
--
-- Global zone (publication contracts): rows are immutable for EVERY role; hashes, manifest
-- binding, package month/levels, activity links and matrix fidelity are re-checked in SQL;
-- a fictional fixture (content_origin 'fictional_fixture', paired with a
-- 'fixture_authorization' decision by the 0011 CHECK) is refused outside a strictly
-- disposable database (teka_test_* / teka_e2e_*), and no owner acceptance can be written in
-- such a database (no test or fixture can ever imitate the owner). The runtime role reads
-- only: there is no runtime path that creates, accepts or publishes content.
--
-- Household zone (learning_session, session_day_binding, activity_event): ENABLE + FORCE
-- row-level security, a restrictive context policy, read for readers of the child, write
-- for recorders of the child (owner or caregiver with a 'record' grant) as the context
-- adult; bindings and events are append-only; the session changes only through a guarded
-- transition. Dated writes are re-validated by AFTER triggers running as teka_authz
-- (household active, child not archived, enrollment open, actual date inside the window).
--
-- Child row lock (Root R65 / queued batch-2 notes): teka_learning_lock_child(hid, cid)
-- takes SELECT ... FOR SHARE on the child row for the CURRENT context adult when that adult
-- may record for the child. A caregiver cannot lock the row itself (its only UPDATE policy
-- on child_profile is the owner's), so the helper owner teka_authz gets a lock-only
-- column privilege and a purpose-specific UPDATE policy whose WITH CHECK is false: no
-- actual update can ever pass through it. Owner archive and enrollment change already take
-- the child row FOR UPDATE, so every learning write serialises with them.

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
-- again at the end of this migration (section 9).
GRANT USAGE, CREATE ON SCHEMA public TO teka_authz;
--> statement-breakpoint

-- 1. Strictly disposable database and the test clock -------------------------------------
-- Same rule as src/server/config/local-guards.ts (DISPOSABLE_DB_NAME). Canonical teka_dev,
-- teka_ci and any other name are NOT disposable.
CREATE FUNCTION public.teka_is_disposable_database() RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT pg_catalog.current_database() ~ '^teka_(test|e2e)_[a-z0-9_]{6,48}$'
$$;
--> statement-breakpoint

-- A fixed "today" for tests (plan §6, Root Q3): one row, writable only by a privileged
-- fixture of a strictly disposable database (the runtime role has no privilege at all on
-- it), read only by teka_learning_today(), which ignores it anywhere else. Not part of the
-- Drizzle schema (test infrastructure). The application additionally refuses a fixed clock
-- unless TEKA_ENV is test or ci (src/server/services/learning.ts).
CREATE TABLE public.learning_test_clock (
  id smallint PRIMARY KEY CHECK (id = 1),
  today date NOT NULL,
  set_at timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE FUNCTION public.teka_learning_test_clock_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NOT public.teka_is_disposable_database() THEN
    RAISE EXCEPTION 'a fixed learning clock exists only in a strictly disposable database' USING ERRCODE = '42501';
  END IF;
  IF TG_OP <> 'DELETE' THEN
    NEW.set_at := pg_catalog.statement_timestamp();
    RETURN NEW;
  END IF;
  RETURN OLD;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER learning_test_clock_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.learning_test_clock
  FOR EACH ROW EXECUTE FUNCTION public.teka_learning_test_clock_guard();
--> statement-breakpoint

-- The business date (Africa/Kinshasa) of the current statement, or the fixed test date of a
-- strictly disposable database. Ingestion times always use the real clock (UTC).
CREATE FUNCTION public.teka_learning_today() RETURNS date
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  fixed date;
BEGIN
  IF public.teka_is_disposable_database() THEN
    SELECT c.today INTO fixed FROM public.learning_test_clock c WHERE c.id = 1;
    IF fixed IS NOT NULL THEN
      RETURN fixed;
    END IF;
  END IF;
  RETURN (pg_catalog.statement_timestamp() AT TIME ZONE 'Africa/Kinshasa')::date;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.teka_learning_clock_is_fixed() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT public.teka_is_disposable_database() AND EXISTS (SELECT 1 FROM public.learning_test_clock c WHERE c.id = 1)
$$;
--> statement-breakpoint

-- 2. Publication contracts: immutable, hash-bound, scope-checked ----------------------------
CREATE FUNCTION public.teka_content_immutable() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  RAISE EXCEPTION 'publication content rows are immutable (%)', TG_TABLE_NAME USING ERRCODE = '42501';
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.teka_jsonb_sha256(doc jsonb) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(doc::text, 'UTF8')), 'hex')
$$;
--> statement-breakpoint

CREATE FUNCTION public.teka_monthly_package_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NEW.content_origin = 'fictional_fixture' THEN
    IF NOT public.teka_is_disposable_database() THEN
      RAISE EXCEPTION 'fictional fixture content exists only in a strictly disposable database' USING ERRCODE = '42501';
    END IF;
    IF NEW.id !~ '-FICTIF$' THEN
      RAISE EXCEPTION 'a fictional fixture package id ends with -FICTIF' USING ERRCODE = '23514';
    END IF;
  ELSIF NEW.id ~ 'FICTIF' THEN
    RAISE EXCEPTION 'a canonical package id never carries the fixture label' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.curriculum_revision r WHERE r.id = NEW.curriculum_revision_id AND r.academic_year_id = NEW.academic_year_id AND r.sealed) THEN
    RAISE EXCEPTION 'a package refers to a sealed curriculum revision of its academic year' USING ERRCODE = '23514';
  END IF;
  NEW.created_at := pg_catalog.statement_timestamp();
  RETURN NEW;
END;
$$;
--> statement-breakpoint

-- The manifest names the package, its revision number, origin, curriculum revision, month,
-- levels and every lesson (level, date, content SHA-256) of the revision, once each.
CREATE FUNCTION public.teka_package_revision_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  pkg record;
  bad int;
BEGIN
  SELECT p.month, p.levels INTO pkg FROM public.monthly_package p WHERE p.id = NEW.package_id;
  IF NEW.manifest_sha256 IS DISTINCT FROM public.teka_jsonb_sha256(NEW.manifest) THEN
    RAISE EXCEPTION 'package revision manifest SHA-256 mismatch' USING ERRCODE = '23514', CONSTRAINT = 'package_revision_manifest_sha_bound';
  END IF;
  IF NEW.manifest->>'packageId' IS DISTINCT FROM NEW.package_id
     OR NEW.manifest->>'revisionNo' IS DISTINCT FROM NEW.revision_no::text
     OR NEW.manifest->>'contentOrigin' IS DISTINCT FROM NEW.content_origin
     OR NEW.manifest->>'curriculumRevisionId' IS DISTINCT FROM NEW.curriculum_revision_id
     OR NEW.manifest->>'month' IS DISTINCT FROM pkg.month
     OR NEW.manifest->'levels' IS DISTINCT FROM pg_catalog.to_jsonb(pkg.levels)
     OR pg_catalog.jsonb_typeof(NEW.manifest->'lessons') IS DISTINCT FROM 'array'
     OR pg_catalog.jsonb_array_length(NEW.manifest->'lessons') = 0 THEN
    RAISE EXCEPTION 'package revision manifest does not describe this revision' USING ERRCODE = '23514', CONSTRAINT = 'package_revision_manifest_scope';
  END IF;
  SELECT count(*) INTO bad FROM pg_catalog.jsonb_array_elements(NEW.manifest->'lessons') e
   WHERE pg_catalog.jsonb_typeof(e) <> 'object'
      OR NOT (e->>'level' = ANY (pkg.levels))
      OR e->>'date' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      OR pg_catalog.substr(e->>'date', 1, 7) <> pkg.month
      OR e->>'contentSha256' !~ '^[0-9a-f]{64}$';
  IF bad > 0 OR (SELECT count(*) FROM pg_catalog.jsonb_array_elements(NEW.manifest->'lessons') e)
               <> (SELECT count(DISTINCT (e->>'level', e->>'date')) FROM pg_catalog.jsonb_array_elements(NEW.manifest->'lessons') e) THEN
    RAISE EXCEPTION 'package revision manifest lessons are outside the package scope or repeated' USING ERRCODE = '23514', CONSTRAINT = 'package_revision_manifest_scope';
  END IF;
  IF NEW.revision_no <> 1 + coalesce((SELECT max(r.revision_no) FROM public.package_revision r WHERE r.package_id = NEW.package_id), 0) THEN
    RAISE EXCEPTION 'package revisions are numbered consecutively' USING ERRCODE = '23514';
  END IF;
  NEW.created_at := pg_catalog.statement_timestamp();
  RETURN NEW;
END;
$$;
--> statement-breakpoint

-- At commit: every lesson of the manifest exists as a lesson revision of this package
-- revision (no partial revision can be committed).
CREATE FUNCTION public.teka_package_revision_complete_at_commit() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF (SELECT pg_catalog.jsonb_array_length(r.manifest->'lessons') FROM public.package_revision r WHERE r.id = NEW.id)
     <> (SELECT count(*) FROM public.lesson_revision l WHERE l.package_revision_id = NEW.id) THEN
    RAISE EXCEPTION 'a package revision is committed with every lesson of its manifest'
      USING ERRCODE = '23514', CONSTRAINT = 'package_revision_complete_at_commit';
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint

CREATE FUNCTION public.teka_lesson_revision_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  pkg record;
BEGIN
  SELECT p.month, p.levels INTO pkg FROM public.monthly_package p WHERE p.id = NEW.package_id;
  IF NEW.content_sha256 IS DISTINCT FROM public.teka_jsonb_sha256(NEW.content) THEN
    RAISE EXCEPTION 'lesson revision content SHA-256 mismatch' USING ERRCODE = '23514', CONSTRAINT = 'lesson_revision_content_sha_bound';
  END IF;
  IF NEW.content->>'schema' IS DISTINCT FROM 'teka-lesson/1'
     OR NEW.content->>'level' IS DISTINCT FROM NEW.level
     OR NEW.content->>'date' IS DISTINCT FROM NEW.lesson_date::text
     OR NEW.content->>'academicYear' IS DISTINCT FROM NEW.academic_year_id
     OR NEW.content->>'contentOrigin' IS DISTINCT FROM NEW.content_origin
     OR pg_catalog.jsonb_typeof(NEW.content->'activities') IS DISTINCT FROM 'array'
     OR NEW.activity_count <> pg_catalog.jsonb_array_length(NEW.content->'activities') THEN
    RAISE EXCEPTION 'lesson revision content does not describe this lesson' USING ERRCODE = '23514', CONSTRAINT = 'lesson_revision_content_scope';
  END IF;
  IF pg_catalog.to_char(NEW.lesson_date, 'YYYY-MM') <> pkg.month OR NOT (NEW.level = ANY (pkg.levels)) THEN
    RAISE EXCEPTION 'a lesson belongs to the month and levels of its package' USING ERRCODE = '23514', CONSTRAINT = 'lesson_revision_package_scope';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.package_revision r, pg_catalog.jsonb_array_elements(r.manifest->'lessons') e
     WHERE r.id = NEW.package_revision_id AND e->>'level' = NEW.level AND e->>'date' = NEW.lesson_date::text AND e->>'contentSha256' = NEW.content_sha256
  ) THEN
    RAISE EXCEPTION 'a lesson revision is listed with its content SHA-256 in its package manifest' USING ERRCODE = '23514', CONSTRAINT = 'lesson_revision_manifest_bound';
  END IF;
  -- Data-level provenance (R9): a fixture is labelled in its title and carries its notice;
  -- canonical content never carries the fixture label.
  IF NEW.content_origin = 'fictional_fixture' THEN
    IF NEW.content->>'title' !~ '^\[FICTIF\] ' OR coalesce(pg_catalog.btrim(NEW.content->>'fixtureNotice'), '') = '' THEN
      RAISE EXCEPTION 'a fictional fixture lesson is labelled [FICTIF] and carries its notice' USING ERRCODE = '23514', CONSTRAINT = 'lesson_revision_fixture_label';
    END IF;
  ELSIF NEW.content->>'title' ~ 'FICTIF' OR NEW.content ? 'fixtureNotice' THEN
    RAISE EXCEPTION 'canonical content never carries the fixture label' USING ERRCODE = '23514', CONSTRAINT = 'lesson_revision_fixture_label';
  END IF;
  NEW.created_at := pg_catalog.statement_timestamp();
  RETURN NEW;
END;
$$;
--> statement-breakpoint

-- At commit: the activities and links of the content all exist, and the links cover EXACTLY
-- the planned tags of the slot (DAILY §1 rule 2: the lesson implements exactly its row).
CREATE FUNCTION public.teka_lesson_revision_complete_at_commit() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  l record;
BEGIN
  SELECT x.id, x.curriculum_revision_id, x.level, x.lesson_date, x.activity_count, x.content INTO l FROM public.lesson_revision x WHERE x.id = NEW.id;
  IF (SELECT count(*) FROM public.lesson_activity a WHERE a.lesson_revision_id = l.id) <> l.activity_count THEN
    RAISE EXCEPTION 'a lesson revision is committed with all its activities' USING ERRCODE = '23514', CONSTRAINT = 'lesson_revision_complete_at_commit';
  END IF;
  IF (SELECT count(*) FROM public.lesson_activity_competency c WHERE c.lesson_revision_id = l.id)
     <> (SELECT count(*) FROM pg_catalog.jsonb_array_elements(l.content->'activities') a, pg_catalog.jsonb_array_elements(a->'competencies') c) THEN
    RAISE EXCEPTION 'a lesson revision is committed with all its activity links' USING ERRCODE = '23514', CONSTRAINT = 'lesson_revision_complete_at_commit';
  END IF;
  IF EXISTS (
    SELECT t.kind, t.competency_id FROM public.lesson_slot_tag t
     WHERE t.curriculum_revision_id = l.curriculum_revision_id AND t.level = l.level AND t.date = l.lesson_date
    EXCEPT
    SELECT c.tag_kind, c.competency_id FROM public.lesson_activity_competency c WHERE c.lesson_revision_id = l.id
  ) THEN
    RAISE EXCEPTION 'every planned tag of the slot is served by an activity' USING ERRCODE = '23514', CONSTRAINT = 'lesson_revision_matrix_exact';
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint

-- One activity row per content activity, identical; level-shaped kinds (PS: micro-blocks,
-- play/creation, story, never optional; GS: blocks, only Block 4 optional).
CREATE FUNCTION public.teka_lesson_activity_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  l record;
  a jsonb;
BEGIN
  SELECT x.level, x.content, x.activity_count INTO l FROM public.lesson_revision x WHERE x.id = NEW.lesson_revision_id;
  a := l.content->'activities'->(NEW.activity_index - 1);
  IF NEW.activity_index > l.activity_count OR a IS NULL
     OR a->>'index' IS DISTINCT FROM NEW.activity_index::text OR a->>'kind' IS DISTINCT FROM NEW.kind
     OR a->>'optional' IS DISTINCT FROM NEW.optional::text OR a->>'minutes' IS DISTINCT FROM NEW.minutes::text THEN
    RAISE EXCEPTION 'a lesson activity is identical to its content activity' USING ERRCODE = '23514', CONSTRAINT = 'lesson_activity_content_bound';
  END IF;
  IF (l.level = 'PS') = (NEW.kind = 'block') OR (NEW.optional AND NOT (l.level = 'GS' AND NEW.activity_index = 4)) THEN
    RAISE EXCEPTION 'activity kind or optional flag does not fit the level' USING ERRCODE = '23514', CONSTRAINT = 'lesson_activity_level_shape';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.teka_lesson_activity_competency_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.lesson_revision x, pg_catalog.jsonb_array_elements(x.content->'activities'->(NEW.activity_index - 1)->'competencies') c
     WHERE x.id = NEW.lesson_revision_id AND c->>'tagKind' = NEW.tag_kind AND c->>'competencyId' = NEW.competency_id
  ) THEN
    RAISE EXCEPTION 'an activity link is listed in the content activity' USING ERRCODE = '23514', CONSTRAINT = 'lesson_activity_competency_content_bound';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint

-- The decision is bound to the exact manifest presented; a subset lists lessons of it; a
-- fixture authorisation is labelled; no owner acceptance is ever written in a disposable
-- (test) database: no test or fixture imitates the owner.
CREATE FUNCTION public.teka_owner_decision_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  rev record;
BEGIN
  SELECT r.manifest_sha256, r.manifest INTO rev FROM public.package_revision r WHERE r.id = NEW.package_revision_id;
  IF NEW.decision_kind = 'owner_acceptance' AND public.teka_is_disposable_database() THEN
    RAISE EXCEPTION 'no test or fixture records an owner acceptance' USING ERRCODE = '42501';
  END IF;
  IF NEW.content_origin = 'fictional_fixture' THEN
    IF NOT public.teka_is_disposable_database() THEN
      RAISE EXCEPTION 'fictional fixture content exists only in a strictly disposable database' USING ERRCODE = '42501';
    END IF;
    IF NEW.owner_words !~ '^\[FICTIF\] ' OR NEW.recorded_by_label !~ '^fixture:' THEN
      RAISE EXCEPTION 'a fixture authorisation is labelled as such' USING ERRCODE = '23514', CONSTRAINT = 'owner_decision_fixture_label';
    END IF;
  END IF;
  IF NEW.bound_manifest_sha256 IS DISTINCT FROM rev.manifest_sha256 THEN
    RAISE EXCEPTION 'the decision is bound to the manifest SHA-256 of its revision' USING ERRCODE = '23514', CONSTRAINT = 'owner_decision_manifest_bound';
  END IF;
  IF NEW.accepted_scope IS NOT NULL AND EXISTS (
    SELECT 1 FROM pg_catalog.jsonb_array_elements(NEW.accepted_scope) s
     WHERE NOT EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(rev.manifest->'lessons') e WHERE e->>'level' = s->>'level' AND e->>'date' = s->>'date')
  ) THEN
    RAISE EXCEPTION 'an accepted subset lists lessons of the manifest only' USING ERRCODE = '23514', CONSTRAINT = 'owner_decision_scope_bound';
  END IF;
  NEW.recorded_at := pg_catalog.statement_timestamp();
  RETURN NEW;
END;
$$;
--> statement-breakpoint

-- Availability (plan §4): a lesson revision may be started only while its revision is the
-- package's LATEST, with an accepted (or accepted-subset including it), family-visible
-- decision bound to the same manifest, both hashes still verifying, and the provenance
-- allowed here (a fixture only in a strictly disposable database). An annual slot alone
-- never makes a lesson available. Started sessions do not depend on this (they pin their
-- revision): it only gates NEW starts and catch-up sources.
CREATE FUNCTION public.teka_lesson_revision_is_publishable(rev uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.lesson_revision l
      JOIN public.package_revision pr ON pr.id = l.package_revision_id
      JOIN public.owner_decision d ON d.package_revision_id = pr.id
      JOIN public.curriculum_revision cr ON cr.id = l.curriculum_revision_id AND cr.sealed
     WHERE l.id = rev
       AND d.visibility_scope = 'family_app'
       AND d.bound_manifest_sha256 = pr.manifest_sha256
       AND (d.decision = 'accepted'
            OR (d.decision = 'accepted_subset' AND EXISTS (
                  SELECT 1 FROM pg_catalog.jsonb_array_elements(d.accepted_scope) s WHERE s->>'level' = l.level AND s->>'date' = l.lesson_date::text)))
       AND ((l.content_origin = 'canonical' AND d.decision_kind = 'owner_acceptance')
            OR (l.content_origin = 'fictional_fixture' AND d.decision_kind = 'fixture_authorization' AND public.teka_is_disposable_database()))
       AND NOT EXISTS (SELECT 1 FROM public.package_revision newer WHERE newer.package_id = pr.package_id AND newer.revision_no > pr.revision_no)
       AND l.content_sha256 = public.teka_jsonb_sha256(l.content)
       AND pr.manifest_sha256 = public.teka_jsonb_sha256(pr.manifest)
  )
$$;
--> statement-breakpoint
CREATE FUNCTION public.teka_current_lesson(yr text, lvl text, d date) RETURNS uuid
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT p.lesson_revision_id FROM public.published_lesson p
   WHERE p.academic_year_id = yr AND p.level = lvl AND p.lesson_date = d
     AND public.teka_lesson_revision_is_publishable(p.lesson_revision_id)
$$;
--> statement-breakpoint
CREATE FUNCTION public.teka_published_lesson_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  IF NEW.content_origin = 'fictional_fixture' AND NOT public.teka_is_disposable_database() THEN
    RAISE EXCEPTION 'fictional fixture content exists only in a strictly disposable database' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.owner_decision d WHERE d.id = NEW.owner_decision_id AND d.package_revision_id = NEW.package_revision_id)
     OR NOT public.teka_lesson_revision_is_publishable(NEW.lesson_revision_id) THEN
    RAISE EXCEPTION 'only an accepted, family-visible, hash-bound current revision is published' USING ERRCODE = '23514', CONSTRAINT = 'published_lesson_publishable';
  END IF;
  NEW.published_at := pg_catalog.statement_timestamp();
  RETURN NEW;
END;
$$;
--> statement-breakpoint

CREATE TRIGGER monthly_package_guard BEFORE INSERT ON public.monthly_package FOR EACH ROW EXECUTE FUNCTION public.teka_monthly_package_guard();
--> statement-breakpoint
CREATE TRIGGER package_revision_guard BEFORE INSERT ON public.package_revision FOR EACH ROW EXECUTE FUNCTION public.teka_package_revision_guard();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER package_revision_complete_at_commit AFTER INSERT ON public.package_revision
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.teka_package_revision_complete_at_commit();
--> statement-breakpoint
CREATE TRIGGER lesson_revision_guard BEFORE INSERT ON public.lesson_revision FOR EACH ROW EXECUTE FUNCTION public.teka_lesson_revision_guard();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER lesson_revision_complete_at_commit AFTER INSERT ON public.lesson_revision
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.teka_lesson_revision_complete_at_commit();
--> statement-breakpoint
CREATE TRIGGER lesson_activity_guard BEFORE INSERT ON public.lesson_activity FOR EACH ROW EXECUTE FUNCTION public.teka_lesson_activity_guard();
--> statement-breakpoint
CREATE TRIGGER lesson_activity_competency_guard BEFORE INSERT ON public.lesson_activity_competency FOR EACH ROW EXECUTE FUNCTION public.teka_lesson_activity_competency_guard();
--> statement-breakpoint
CREATE TRIGGER owner_decision_guard BEFORE INSERT ON public.owner_decision FOR EACH ROW EXECUTE FUNCTION public.teka_owner_decision_guard();
--> statement-breakpoint
CREATE TRIGGER published_lesson_guard BEFORE INSERT OR UPDATE OR DELETE ON public.published_lesson FOR EACH ROW EXECUTE FUNCTION public.teka_published_lesson_guard();
--> statement-breakpoint
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['monthly_package', 'package_revision', 'lesson_revision', 'lesson_activity', 'lesson_activity_competency', 'owner_decision'] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.teka_content_immutable()', t || '_immutable', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE TRUNCATE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION public.teka_content_immutable()', t || '_no_truncate', t);
  END LOOP;
  EXECUTE 'CREATE TRIGGER published_lesson_no_truncate BEFORE TRUNCATE ON public.published_lesson FOR EACH STATEMENT EXECUTE FUNCTION public.teka_content_immutable()';
END;
$$;
--> statement-breakpoint

-- 3. Learning sessions, day bindings, activity events ----------------------------------------
-- 3a. Row-only guards (SECURITY INVOKER: NEW/OLD and global reference data only).
CREATE FUNCTION public.teka_learning_session_row_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'in_progress' OR NEW.version <> 1 OR NEW.closed_local_date IS NOT NULL OR NEW.self_reported_minutes IS NOT NULL THEN
      RAISE EXCEPTION 'a learning session starts in progress at version 1' USING ERRCODE = '23514';
    END IF;
    IF NEW.activity_count IS DISTINCT FROM (SELECT l.activity_count FROM public.lesson_revision l WHERE l.id = NEW.planned_lesson_revision_id) THEN
      RAISE EXCEPTION 'a session has the activity count of its pinned revision' USING ERRCODE = '23514';
    END IF;
    -- Server-derived (LATE_START §2 rule 4b): an earlier lesson used INSTEAD OF the lesson of
    -- the actual start date, when that date is itself an eligible slot of this level.
    NEW.used_instead_of_date := CASE
      WHEN NEW.started_on > NEW.planned_date AND EXISTS (
        SELECT 1 FROM public.lesson_revision l JOIN public.lesson_slot s ON s.curriculum_revision_id = l.curriculum_revision_id
         WHERE l.id = NEW.planned_lesson_revision_id AND s.level = NEW.level AND s.date = NEW.started_on)
      THEN NEW.started_on ELSE NULL END;
    NEW.created_at := pg_catalog.statement_timestamp();
    NEW.updated_at := NEW.created_at;
    RETURN NEW;
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.household_id IS DISTINCT FROM OLD.household_id OR NEW.child_id IS DISTINCT FROM OLD.child_id
     OR NEW.enrollment_id IS DISTINCT FROM OLD.enrollment_id OR NEW.level IS DISTINCT FROM OLD.level OR NEW.academic_year_id IS DISTINCT FROM OLD.academic_year_id
     OR NEW.planned_lesson_revision_id IS DISTINCT FROM OLD.planned_lesson_revision_id OR NEW.planned_date IS DISTINCT FROM OLD.planned_date
     OR NEW.content_origin IS DISTINCT FROM OLD.content_origin OR NEW.started_on IS DISTINCT FROM OLD.started_on
     OR NEW.used_instead_of_date IS DISTINCT FROM OLD.used_instead_of_date OR NEW.activity_count IS DISTINCT FROM OLD.activity_count
     OR NEW.created_by_user_id IS DISTINCT FROM OLD.created_by_user_id OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'learning_session identity, pinned lesson and dates are immutable' USING ERRCODE = '23514';
  END IF;
  IF OLD.status IN ('completed', 'ended_partial') THEN
    RAISE EXCEPTION 'a closed learning session is immutable' USING ERRCODE = '23514', CONSTRAINT = 'learning_session_open';
  END IF;
  IF NEW.version IS DISTINCT FROM OLD.version + 1 THEN
    RAISE EXCEPTION 'every learning session change increments its version by exactly one' USING ERRCODE = '23514';
  END IF;
  NEW.updated_at := pg_catalog.statement_timestamp();
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.teka_learning_append_only() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  RAISE EXCEPTION '% rows are append-only', TG_TABLE_NAME USING ERRCODE = '42501';
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.teka_learning_stamp() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  -- The real database clock (UTC instant), never a client value.
  IF TG_TABLE_NAME = 'activity_event' THEN
    NEW.ingested_at := pg_catalog.statement_timestamp();
  ELSE
    NEW.bound_at := pg_catalog.statement_timestamp();
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint

-- 3b. Dated-write re-validation, run by the definer triggers below (as teka_authz, so it
-- sees the facts whatever the caller's visibility). AFTER ROW triggers only ever see rows
-- that already passed the policies, CHECKs and composite foreign keys (as in 0004).
-- Not a SECURITY DEFINER function: only teka_authz may execute it.
CREATE FUNCTION public.teka_learning_assert_writable(hid uuid, cid uuid, eid uuid, d date) RETURNS void
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  e record;
  today date := public.teka_learning_today();
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.household h WHERE h.id = hid AND h.status = 'active') THEN
    RAISE EXCEPTION 'learning records need an active household' USING ERRCODE = '23514', CONSTRAINT = 'learning_household_active';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.child_profile c WHERE c.id = cid AND c.household_id = hid AND c.archived_at IS NULL) THEN
    RAISE EXCEPTION 'an archived child receives no learning record' USING ERRCODE = '23514', CONSTRAINT = 'learning_child_active';
  END IF;
  SELECT x.closed_at, x.opened_at, x.year_start, x.year_end INTO e FROM public.child_enrollment x WHERE x.id = eid AND x.child_id = cid AND x.household_id = hid;
  IF NOT FOUND OR e.closed_at IS NOT NULL THEN
    RAISE EXCEPTION 'learning records belong to the open enrollment' USING ERRCODE = '23514', CONSTRAINT = 'learning_enrollment_open';
  END IF;
  -- Not in the future, at most 14 days back (STATS §1.6), inside the enrollment (Root Q9:
  -- local date of opened_at or the year start, whichever is later, up to the year end).
  IF d IS NOT NULL AND (d > today OR d < today - 14 OR d < greatest((e.opened_at AT TIME ZONE 'Africa/Kinshasa')::date, e.year_start) OR d > e.year_end) THEN
    RAISE EXCEPTION 'actual date outside the recording window' USING ERRCODE = '23514', CONSTRAINT = 'learning_actual_date_window';
  END IF;
END;
$$;
--> statement-breakpoint

CREATE FUNCTION public.teka_learning_session_after() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  missing boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.teka_learning_assert_writable(NEW.household_id, NEW.child_id, NEW.enrollment_id, NEW.started_on);
    -- A NEW start uses the CURRENT valid publication of its planned (level, date).
    IF public.teka_current_lesson(NEW.academic_year_id, NEW.level, NEW.planned_date) IS DISTINCT FROM NEW.planned_lesson_revision_id THEN
      RAISE EXCEPTION 'the planned lesson is not available' USING ERRCODE = '23514', CONSTRAINT = 'learning_session_lesson_available';
    END IF;
    RETURN NULL;
  END IF;
  IF NEW.status IN ('completed', 'ended_partial') THEN
    PERFORM public.teka_learning_assert_writable(NEW.household_id, NEW.child_id, NEW.enrollment_id, NEW.closed_local_date);
    -- R3: completed iff every REQUIRED (non-optional) activity has its activity_done.
    missing := EXISTS (
      SELECT 1 FROM public.lesson_activity a
       WHERE a.lesson_revision_id = NEW.planned_lesson_revision_id AND NOT a.optional
         AND NOT EXISTS (SELECT 1 FROM public.activity_event e WHERE e.session_id = NEW.id AND e.kind = 'activity_done' AND e.activity_index = a.activity_index));
    IF (NEW.status = 'completed') = missing THEN
      RAISE EXCEPTION 'the closing status follows the required activities' USING ERRCODE = '23514', CONSTRAINT = 'learning_session_close_status';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.activity_event e WHERE e.session_id = NEW.id AND e.kind = 'session_closed' AND e.actual_local_date = NEW.closed_local_date) THEN
      RAISE EXCEPTION 'a session is closed by its dated session_closed event' USING ERRCODE = '23514', CONSTRAINT = 'learning_session_close_event';
    END IF;
  ELSE
    PERFORM public.teka_learning_assert_writable(NEW.household_id, NEW.child_id, NEW.enrollment_id, NULL);
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint

CREATE FUNCTION public.teka_learning_binding_after() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  s record;
BEGIN
  SELECT x.status, x.enrollment_id, x.started_on INTO s FROM public.learning_session x WHERE x.id = NEW.session_id AND x.child_id = NEW.child_id AND x.household_id = NEW.household_id;
  IF s.status NOT IN ('in_progress', 'paused') THEN
    RAISE EXCEPTION 'a closed session binds no further day' USING ERRCODE = '23514', CONSTRAINT = 'learning_session_open';
  END IF;
  PERFORM public.teka_learning_assert_writable(NEW.household_id, NEW.child_id, s.enrollment_id, NEW.actual_local_date);
  IF NEW.actual_local_date < s.started_on THEN
    RAISE EXCEPTION 'a session binds no day before its start' USING ERRCODE = '23514', CONSTRAINT = 'learning_actual_date_window';
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint

CREATE FUNCTION public.teka_learning_event_after() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  s record;
  src record;
  target_minutes int;
  src_minutes int;
BEGIN
  SELECT x.status, x.enrollment_id, x.started_on, x.planned_date, x.level, x.academic_year_id, x.planned_lesson_revision_id INTO s
    FROM public.learning_session x WHERE x.id = NEW.session_id AND x.child_id = NEW.child_id AND x.household_id = NEW.household_id;
  IF s.status NOT IN ('in_progress', 'paused') THEN
    RAISE EXCEPTION 'a closed session receives no further event' USING ERRCODE = '23514', CONSTRAINT = 'learning_session_open';
  END IF;
  PERFORM public.teka_learning_assert_writable(NEW.household_id, NEW.child_id, s.enrollment_id, NEW.actual_local_date);
  IF NEW.actual_local_date < s.started_on THEN
    RAISE EXCEPTION 'a session event is not dated before its start' USING ERRCODE = '23514', CONSTRAINT = 'learning_actual_date_window';
  END IF;
  IF NEW.kind = 'session_started' AND NEW.actual_local_date <> s.started_on THEN
    RAISE EXCEPTION 'session_started is dated on the start date' USING ERRCODE = '23514', CONSTRAINT = 'learning_event_shape';
  END IF;
  IF NEW.kind = 'activity_skipped' AND NOT EXISTS (
    SELECT 1 FROM public.lesson_activity a WHERE a.lesson_revision_id = NEW.planned_lesson_revision_id AND a.activity_index = NEW.activity_index AND a.optional
  ) THEN
    RAISE EXCEPTION 'only an optional activity is skipped' USING ERRCODE = '23514', CONSTRAINT = 'learning_event_skip_optional';
  END IF;
  IF NEW.source_lesson_revision_id IS NOT NULL THEN
    -- LATE_START §2 rule 4c / §5: ONE replacement block in TODAY's lesson (the session's
    -- planned date is the actual date), taken from an EARLIER lesson of the same level and
    -- year that is currently available, short (PS 3-5 / GS 5-10 min) and not longer than the
    -- block it replaces, and not an item already due as a revisit in today's lesson.
    SELECT l.level, l.academic_year_id, l.lesson_date INTO src FROM public.lesson_revision l WHERE l.id = NEW.source_lesson_revision_id;
    SELECT a.minutes INTO target_minutes FROM public.lesson_activity a WHERE a.lesson_revision_id = NEW.planned_lesson_revision_id AND a.activity_index = NEW.activity_index;
    SELECT a.minutes INTO src_minutes FROM public.lesson_activity a WHERE a.lesson_revision_id = NEW.source_lesson_revision_id AND a.activity_index = NEW.source_activity_index;
    IF NEW.actual_local_date <> s.planned_date
       OR src.level IS DISTINCT FROM s.level OR src.academic_year_id IS DISTINCT FROM s.academic_year_id
       OR src.lesson_date >= s.planned_date
       OR public.teka_current_lesson(src.academic_year_id, src.level, src.lesson_date) IS DISTINCT FROM NEW.source_lesson_revision_id
       OR src_minutes > target_minutes
       OR (s.level = 'PS' AND src_minutes NOT BETWEEN 3 AND 5)
       OR (s.level = 'GS' AND src_minutes NOT BETWEEN 5 AND 10)
       OR EXISTS (
         SELECT 1 FROM public.lesson_activity_competency c
           JOIN public.lesson_activity_competency today_c ON today_c.lesson_revision_id = NEW.planned_lesson_revision_id
                AND today_c.tag_kind = 'review' AND today_c.competency_id = c.competency_id
          WHERE c.lesson_revision_id = NEW.source_lesson_revision_id AND c.activity_index = NEW.source_activity_index) THEN
      RAISE EXCEPTION 'catch-up block outside the catch-up policy' USING ERRCODE = '23514', CONSTRAINT = 'learning_event_catch_up_policy';
    END IF;
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint

CREATE TRIGGER learning_session_row_guard BEFORE INSERT OR UPDATE ON public.learning_session FOR EACH ROW EXECUTE FUNCTION public.teka_learning_session_row_guard();
--> statement-breakpoint
CREATE TRIGGER learning_session_after AFTER INSERT OR UPDATE ON public.learning_session FOR EACH ROW EXECUTE FUNCTION public.teka_learning_session_after();
--> statement-breakpoint
CREATE TRIGGER learning_session_no_delete BEFORE DELETE ON public.learning_session FOR EACH ROW EXECUTE FUNCTION public.teka_learning_append_only();
--> statement-breakpoint
CREATE TRIGGER learning_session_no_truncate BEFORE TRUNCATE ON public.learning_session FOR EACH STATEMENT EXECUTE FUNCTION public.teka_learning_append_only();
--> statement-breakpoint
CREATE TRIGGER session_day_binding_stamp BEFORE INSERT ON public.session_day_binding FOR EACH ROW EXECUTE FUNCTION public.teka_learning_stamp();
--> statement-breakpoint
CREATE TRIGGER session_day_binding_after AFTER INSERT ON public.session_day_binding FOR EACH ROW EXECUTE FUNCTION public.teka_learning_binding_after();
--> statement-breakpoint
CREATE TRIGGER session_day_binding_append_only BEFORE UPDATE OR DELETE ON public.session_day_binding FOR EACH ROW EXECUTE FUNCTION public.teka_learning_append_only();
--> statement-breakpoint
CREATE TRIGGER session_day_binding_no_truncate BEFORE TRUNCATE ON public.session_day_binding FOR EACH STATEMENT EXECUTE FUNCTION public.teka_learning_append_only();
--> statement-breakpoint
CREATE TRIGGER activity_event_stamp BEFORE INSERT ON public.activity_event FOR EACH ROW EXECUTE FUNCTION public.teka_learning_stamp();
--> statement-breakpoint
CREATE TRIGGER activity_event_after AFTER INSERT ON public.activity_event FOR EACH ROW EXECUTE FUNCTION public.teka_learning_event_after();
--> statement-breakpoint
CREATE TRIGGER activity_event_append_only BEFORE UPDATE OR DELETE ON public.activity_event FOR EACH ROW EXECUTE FUNCTION public.teka_learning_append_only();
--> statement-breakpoint
CREATE TRIGGER activity_event_no_truncate BEFORE TRUNCATE ON public.activity_event FOR EACH STATEMENT EXECUTE FUNCTION public.teka_learning_append_only();
--> statement-breakpoint

-- 4. Purpose-specific child row lock --------------------------------------------------------
-- For the CURRENT context adult only (never an adult id argument): NULL when that adult may
-- not record for the child (no context, no membership/grant, read-only grant, inactive
-- household, unknown child); otherwise the child row is locked FOR SHARE until the end of
-- the request transaction and its archive state is returned AFTER any wait ('active' /
-- 'archived'). FOR SHARE conflicts with the owner's FOR UPDATE (archive, restore, edits,
-- enrollment change) and with nothing taken by other learning writes.
CREATE FUNCTION public.teka_learning_lock_child(hid uuid, cid uuid) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  archived timestamp with time zone;
BEGIN
  IF public.teka_ctx_user() IS NULL OR NOT public.teka_rls_can_record_child(hid, cid) THEN
    RETURN NULL;
  END IF;
  SELECT c.archived_at INTO archived FROM public.child_profile c WHERE c.id = cid AND c.household_id = hid FOR SHARE;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  -- A later statement (fresh snapshot after any wait): still allowed?
  IF NOT public.teka_rls_can_record_child(hid, cid) THEN
    RETURN NULL;
  END IF;
  RETURN CASE WHEN archived IS NULL THEN 'active' ELSE 'archived' END;
END;
$$;
--> statement-breakpoint

-- 5. Function ACLs and ownership --------------------------------------------------------------
REVOKE ALL ON FUNCTION public.teka_is_disposable_database(), public.teka_learning_test_clock_guard(), public.teka_learning_today(), public.teka_learning_clock_is_fixed(),
  public.teka_content_immutable(), public.teka_jsonb_sha256(jsonb), public.teka_monthly_package_guard(), public.teka_package_revision_guard(),
  public.teka_package_revision_complete_at_commit(), public.teka_lesson_revision_guard(), public.teka_lesson_revision_complete_at_commit(),
  public.teka_lesson_activity_guard(), public.teka_lesson_activity_competency_guard(), public.teka_owner_decision_guard(),
  public.teka_lesson_revision_is_publishable(uuid), public.teka_current_lesson(text, text, date), public.teka_published_lesson_guard(),
  public.teka_learning_session_row_guard(), public.teka_learning_append_only(), public.teka_learning_stamp(),
  public.teka_learning_assert_writable(uuid, uuid, uuid, date), public.teka_learning_session_after(), public.teka_learning_binding_after(),
  public.teka_learning_event_after(), public.teka_learning_lock_child(uuid, uuid) FROM PUBLIC;
--> statement-breakpoint
-- Runtime: the clock, the availability helpers (they read global data only) and the lock.
GRANT EXECUTE ON FUNCTION public.teka_is_disposable_database(), public.teka_learning_today(), public.teka_learning_clock_is_fixed(), public.teka_jsonb_sha256(jsonb),
  public.teka_lesson_revision_is_publishable(uuid), public.teka_current_lesson(text, text, date), public.teka_learning_lock_child(uuid, uuid) TO teka_app;
--> statement-breakpoint
-- Helper owner: what its definer functions call.
GRANT EXECUTE ON FUNCTION public.teka_is_disposable_database(), public.teka_jsonb_sha256(jsonb), public.teka_lesson_revision_is_publishable(uuid),
  public.teka_current_lesson(text, text, date), public.teka_learning_assert_writable(uuid, uuid, uuid, date) TO teka_authz;
--> statement-breakpoint
ALTER FUNCTION public.teka_learning_today() OWNER TO teka_authz;
--> statement-breakpoint
ALTER FUNCTION public.teka_learning_clock_is_fixed() OWNER TO teka_authz;
--> statement-breakpoint
ALTER FUNCTION public.teka_learning_session_after() OWNER TO teka_authz;
--> statement-breakpoint
ALTER FUNCTION public.teka_learning_binding_after() OWNER TO teka_authz;
--> statement-breakpoint
ALTER FUNCTION public.teka_learning_event_after() OWNER TO teka_authz;
--> statement-breakpoint
ALTER FUNCTION public.teka_learning_lock_child(uuid, uuid) OWNER TO teka_authz;
--> statement-breakpoint

-- Read-only column privileges of the helper owner (dates, states and keys; never a name,
-- a note or content text beyond what the availability check hashes).
GRANT SELECT (id, today) ON public.learning_test_clock TO teka_authz;
--> statement-breakpoint
GRANT SELECT (id, household_id, child_id, opened_at, closed_at, year_start, year_end) ON public.child_enrollment TO teka_authz;
--> statement-breakpoint
GRANT SELECT (id, academic_year_id, sealed) ON public.curriculum_revision TO teka_authz;
--> statement-breakpoint
GRANT SELECT (id, package_id, revision_no, manifest, manifest_sha256) ON public.package_revision TO teka_authz;
--> statement-breakpoint
GRANT SELECT (id, package_revision_id, curriculum_revision_id, academic_year_id, level, lesson_date, content_origin, content, content_sha256) ON public.lesson_revision TO teka_authz;
--> statement-breakpoint
GRANT SELECT (lesson_revision_id, activity_index, optional, minutes) ON public.lesson_activity TO teka_authz;
--> statement-breakpoint
GRANT SELECT (lesson_revision_id, activity_index, tag_kind, competency_id) ON public.lesson_activity_competency TO teka_authz;
--> statement-breakpoint
GRANT SELECT (id, package_revision_id, decision_kind, decision, accepted_scope, bound_manifest_sha256, visibility_scope) ON public.owner_decision TO teka_authz;
--> statement-breakpoint
GRANT SELECT (academic_year_id, level, lesson_date, lesson_revision_id) ON public.published_lesson TO teka_authz;
--> statement-breakpoint
GRANT SELECT (id, household_id, child_id, enrollment_id, level, academic_year_id, planned_lesson_revision_id, planned_date, started_on, status) ON public.learning_session TO teka_authz;
--> statement-breakpoint
GRANT SELECT (session_id, kind, activity_index, actual_local_date) ON public.activity_event TO teka_authz;
--> statement-breakpoint
-- The ONLY write-shaped privilege of teka_authz: one column, so that the lock helper may
-- take a row lock (SELECT ... FOR SHARE needs an UPDATE privilege). The policy below makes
-- every actual UPDATE fail (WITH CHECK false), and the child_profile guard trigger would
-- refuse it too (version must change).
GRANT UPDATE (updated_at) ON public.child_profile TO teka_authz;
--> statement-breakpoint

-- 6. Row-level security of the learning tables ---------------------------------------------
ALTER TABLE public.learning_session ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.learning_session FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.session_day_binding ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.session_day_binding FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.activity_event ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.activity_event FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY learning_session_ctx_required ON public.learning_session AS RESTRICTIVE FOR ALL TO teka_app
  USING (public.teka_ctx_user() IS NOT NULL) WITH CHECK (public.teka_ctx_user() IS NOT NULL);
--> statement-breakpoint
CREATE POLICY session_day_binding_ctx_required ON public.session_day_binding AS RESTRICTIVE FOR ALL TO teka_app
  USING (public.teka_ctx_user() IS NOT NULL) WITH CHECK (public.teka_ctx_user() IS NOT NULL);
--> statement-breakpoint
CREATE POLICY activity_event_ctx_required ON public.activity_event AS RESTRICTIVE FOR ALL TO teka_app
  USING (public.teka_ctx_user() IS NOT NULL) WITH CHECK (public.teka_ctx_user() IS NOT NULL);
--> statement-breakpoint
-- Readers of the child read; recorders of the child write as themselves.
CREATE POLICY learning_session_read ON public.learning_session FOR SELECT TO teka_app
  USING (public.teka_rls_can_read_child(household_id, child_id));
--> statement-breakpoint
CREATE POLICY learning_session_record_insert ON public.learning_session FOR INSERT TO teka_app
  WITH CHECK (public.teka_rls_can_record_child(household_id, child_id) AND created_by_user_id = public.teka_ctx_user());
--> statement-breakpoint
CREATE POLICY learning_session_record_update ON public.learning_session FOR UPDATE TO teka_app
  USING (public.teka_rls_can_record_child(household_id, child_id)) WITH CHECK (public.teka_rls_can_record_child(household_id, child_id));
--> statement-breakpoint
CREATE POLICY session_day_binding_read ON public.session_day_binding FOR SELECT TO teka_app
  USING (public.teka_rls_can_read_child(household_id, child_id));
--> statement-breakpoint
CREATE POLICY session_day_binding_record_insert ON public.session_day_binding FOR INSERT TO teka_app
  WITH CHECK (public.teka_rls_can_record_child(household_id, child_id));
--> statement-breakpoint
CREATE POLICY activity_event_read ON public.activity_event FOR SELECT TO teka_app
  USING (public.teka_rls_can_read_child(household_id, child_id));
--> statement-breakpoint
CREATE POLICY activity_event_record_insert ON public.activity_event FOR INSERT TO teka_app
  WITH CHECK (public.teka_rls_can_record_child(household_id, child_id) AND recorded_by_user_id = public.teka_ctx_user());
--> statement-breakpoint
-- Helper owner: plain SELECT visibility for its definer triggers (no function call, no recursion).
CREATE POLICY learning_session_authz_select ON public.learning_session FOR SELECT TO teka_authz USING (true);
--> statement-breakpoint
CREATE POLICY activity_event_authz_select ON public.activity_event FOR SELECT TO teka_authz USING (true);
--> statement-breakpoint
CREATE POLICY child_enrollment_authz_select ON public.child_enrollment FOR SELECT TO teka_authz USING (true);
--> statement-breakpoint
-- The lock-only policy: the helper owner may LOCK a child row that the CURRENT context adult
-- may record for, and can never write one (WITH CHECK false).
CREATE POLICY child_profile_authz_learning_lock ON public.child_profile FOR UPDATE TO teka_authz
  USING (public.teka_rls_can_record_child(household_id, id)) WITH CHECK (false);
--> statement-breakpoint

-- 7. Runtime privileges ---------------------------------------------------------------------
GRANT SELECT ON public.monthly_package, public.package_revision, public.lesson_revision, public.lesson_activity, public.lesson_activity_competency,
  public.owner_decision, public.published_lesson TO teka_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON public.learning_session, public.session_day_binding, public.activity_event TO teka_app;
--> statement-breakpoint
GRANT UPDATE (status, version, closed_local_date, self_reported_minutes, updated_at) ON public.learning_session TO teka_app;
--> statement-breakpoint

-- 8. Close the temporary schema privilege and self-check. ---------------------------------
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
  -- The runtime role reads the publication contracts and the clock not at all / only.
  IF EXISTS (
    SELECT 1 FROM unnest(ARRAY['monthly_package', 'package_revision', 'lesson_revision', 'lesson_activity', 'lesson_activity_competency', 'owner_decision', 'published_lesson']) AS t(name)
      CROSS JOIN unnest(ARRAY['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) AS p(priv)
     WHERE pg_catalog.has_table_privilege('teka_app', 'public.' || t.name, p.priv)
        OR pg_catalog.has_any_column_privilege('teka_app', 'public.' || t.name, 'UPDATE')
  ) OR pg_catalog.has_table_privilege('teka_app', 'public.learning_test_clock', 'SELECT')
    OR pg_catalog.has_any_column_privilege('teka_app', 'public.learning_test_clock', 'INSERT')
    OR pg_catalog.has_any_column_privilege('teka_app', 'public.learning_test_clock', 'UPDATE') THEN
    RAISE EXCEPTION 'teka_app must read the publication contracts only and have no access to the test clock';
  END IF;
  -- No runtime UPDATE or DELETE on day bindings and events; no DELETE on sessions.
  IF pg_catalog.has_any_column_privilege('teka_app', 'public.session_day_binding', 'UPDATE')
     OR pg_catalog.has_any_column_privilege('teka_app', 'public.activity_event', 'UPDATE')
     OR pg_catalog.has_table_privilege('teka_app', 'public.session_day_binding', 'DELETE')
     OR pg_catalog.has_table_privilege('teka_app', 'public.activity_event', 'DELETE')
     OR pg_catalog.has_table_privilege('teka_app', 'public.learning_session', 'DELETE') THEN
    RAISE EXCEPTION 'learning bindings and events are append-only for the runtime role';
  END IF;
END
$$;
