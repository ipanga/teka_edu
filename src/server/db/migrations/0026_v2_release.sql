-- TEKA V2 Phase 05-B forward migration 0026 (hand-written). AUTHORED, NOT APPLIED to production: review this exact
-- SQL first. Production application needs a separate owner authorization. docs/v2-phase05b/application.md
--
-- Adds the canonical (invited households) track on top of the 0025 pilot tables. Everything stays CLOSED after
-- migrating: the release switches are false and no household is invited. Only the migrator (operator) writes
-- the switches, the invitations and the approvals; teka_app gains SELECT only.
-- Canonical database classes: canonical_production, and canonical_rehearsal (disposable test databases).
-- public.teka_schema_release() is unchanged.
CREATE SCHEMA teka_v2_release;
--> statement-breakpoint
REVOKE ALL ON SCHEMA teka_v2_release FROM PUBLIC;
--> statement-breakpoint
CREATE TABLE teka_v2_release.runtime_toggle (
  id smallint PRIMARY KEY DEFAULT 1,
  family_read boolean DEFAULT false NOT NULL,
  family_progress boolean DEFAULT false NOT NULL,
  CONSTRAINT release_toggle_singleton CHECK (id = 1)
);
--> statement-breakpoint
INSERT INTO teka_v2_release.runtime_toggle (id) VALUES (1);
--> statement-breakpoint
CREATE TABLE teka_v2_release.pilot_household (
  household_id uuid PRIMARY KEY REFERENCES public.household (id) ON DELETE CASCADE,
  time_zone text NOT NULL,
  invited_at timestamp with time zone DEFAULT now() NOT NULL,
  revoked_at timestamp with time zone,
  CONSTRAINT pilot_household_zone_check CHECK (time_zone in ('Africa/Kinshasa', 'Africa/Lubumbashi'))
);
--> statement-breakpoint
CREATE TABLE teka_v2_release.edition_approval (
  edition_id uuid PRIMARY KEY REFERENCES teka_v2_pilot.lesson_edition (id) ON DELETE RESTRICT,
  content_sha256 text NOT NULL,
  media_manifest_sha256 text NOT NULL,
  approved_by text NOT NULL,
  approval_reference text NOT NULL,
  recorded_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT edition_approval_content_check CHECK (content_sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT edition_approval_media_check CHECK (media_manifest_sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT edition_approval_by_check CHECK (char_length(btrim(approved_by)) between 1 and 120),
  CONSTRAINT edition_approval_reference_check CHECK (char_length(btrim(approval_reference)) between 1 and 300)
);
--> statement-breakpoint
CREATE FUNCTION teka_v2_release.canonical_db() RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT coalesce(public.teka_database_purpose_class() IN ('canonical_production', 'canonical_rehearsal'), false)
$$;
--> statement-breakpoint
-- Invited and not revoked. Under teka_app the table's RLS shows only the context adult's own households.
CREATE FUNCTION teka_v2_release.household_admitted(p_household uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM teka_v2_release.pilot_household h WHERE h.household_id = p_household AND h.revoked_at IS NULL)
$$;
--> statement-breakpoint
-- At most five households are admitted at once; an invitation never changes household.
CREATE FUNCTION teka_v2_release.household_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('teka.v2release.households', 0));
  -- A real write to the singleton row: under REPEATABLE READ / SERIALIZABLE a snapshot older than an earlier
  -- admission's commit hits that row's newer version and fails (40001) instead of counting stale data; under
  -- READ COMMITTED the count below runs after the lock with a fresh snapshot. A missing singleton refuses.
  UPDATE teka_v2_release.runtime_toggle SET id = id WHERE id = 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'the release switch row is missing' USING ERRCODE = '23514', CONSTRAINT = 'pilot_household_toggle_missing';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.household_id IS DISTINCT FROM OLD.household_id THEN
    RAISE EXCEPTION 'an invitation never changes household' USING ERRCODE = '23514', CONSTRAINT = 'pilot_household_identity';
  END IF;
  IF NEW.revoked_at IS NULL AND (SELECT count(*) FROM teka_v2_release.pilot_household h
                                  WHERE h.revoked_at IS NULL AND h.household_id <> NEW.household_id) >= 5 THEN
    RAISE EXCEPTION 'the pilot admits at most five households' USING ERRCODE = '23514', CONSTRAINT = 'pilot_household_limit';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER pilot_household_guard BEFORE INSERT OR UPDATE ON teka_v2_release.pilot_household FOR EACH ROW EXECUTE FUNCTION teka_v2_release.household_guard();
--> statement-breakpoint
CREATE TRIGGER edition_approval_immutable BEFORE UPDATE OR DELETE ON teka_v2_release.edition_approval FOR EACH ROW EXECUTE FUNCTION teka_v2_pilot.refuse_change();
--> statement-breakpoint
ALTER TABLE teka_v2_pilot.lesson_edition DROP CONSTRAINT lesson_edition_origin_check;
--> statement-breakpoint
ALTER TABLE teka_v2_pilot.lesson_edition ADD CONSTRAINT lesson_edition_origin_check CHECK (content_origin in ('fictional_fixture', 'canonical'));
--> statement-breakpoint
ALTER TABLE teka_v2_pilot.lesson_edition DROP CONSTRAINT lesson_edition_pilot_window;
--> statement-breakpoint
-- Fixture editions stay September only; canonical ones are bounded by lesson_edition_date_in_year.
ALTER TABLE teka_v2_pilot.lesson_edition ADD CONSTRAINT lesson_edition_pilot_window CHECK (content_origin = 'canonical' or extract(month from assignment_date) = 9);
--> statement-breakpoint
-- Content origin and database class match both ways: no fixture in a canonical database, no canonical elsewhere.
CREATE FUNCTION teka_v2_release.origin_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF (NEW.content_origin = 'canonical') IS DISTINCT FROM teka_v2_release.canonical_db() THEN
    RAISE EXCEPTION 'content origin does not match the database purpose' USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_release_origin';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER lesson_edition_release_origin BEFORE INSERT ON teka_v2_pilot.lesson_edition FOR EACH ROW EXECUTE FUNCTION teka_v2_release.origin_guard();
--> statement-breakpoint
-- A canonical edition is published only with a recorded approval of exactly its content.
CREATE FUNCTION teka_v2_release.publication_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NEW.kind = 'published' AND teka_v2_release.canonical_db()
     AND NOT EXISTS (SELECT 1 FROM teka_v2_release.edition_approval a WHERE a.edition_id = NEW.edition_id AND a.content_sha256 = NEW.content_sha256) THEN
    RAISE EXCEPTION 'a canonical publication needs a recorded approval' USING ERRCODE = '23514', CONSTRAINT = 'teka_v2_release_unapproved';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER edition_event_release_approval BEFORE INSERT ON teka_v2_pilot.edition_event FOR EACH ROW EXECUTE FUNCTION teka_v2_release.publication_guard();
--> statement-breakpoint
-- The 0025 family gate: the fixture branch is unchanged; the canonical branch uses the release switches.
-- Household admission is enforced per row by the restrictive policies below. Staff predicates are unchanged.
CREATE OR REPLACE FUNCTION teka_v2_pilot.family_open(p_write boolean) RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT CASE
    WHEN public.teka_database_purpose_class() IS NOT DISTINCT FROM 'fictional_fixture' THEN
      coalesce((SELECT g.family_read AND (NOT p_write OR g.family_progress) FROM teka_v2_pilot.runtime_toggle g WHERE g.id = 1), false)
    WHEN teka_v2_release.canonical_db() THEN
      coalesce((SELECT g.family_read AND (NOT p_write OR g.family_progress) FROM teka_v2_release.runtime_toggle g WHERE g.id = 1), false)
    ELSE false
  END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION teka_v2_release.canonical_db(), teka_v2_release.household_admitted(uuid), teka_v2_release.household_guard(),
  teka_v2_release.origin_guard(), teka_v2_release.publication_guard() FROM PUBLIC;
--> statement-breakpoint
GRANT USAGE ON SCHEMA teka_v2_release TO teka_app;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION teka_v2_release.canonical_db(), teka_v2_release.household_admitted(uuid) TO teka_app;
--> statement-breakpoint
GRANT SELECT ON teka_v2_release.runtime_toggle, teka_v2_release.pilot_household TO teka_app;
--> statement-breakpoint
GRANT SELECT (edition_id, content_sha256, media_manifest_sha256) ON teka_v2_release.edition_approval TO teka_app;
--> statement-breakpoint
ALTER TABLE teka_v2_release.pilot_household ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY pilot_household_member_read ON teka_v2_release.pilot_household FOR SELECT TO teka_app
  USING (EXISTS (SELECT 1 FROM public.household h WHERE h.id = pilot_household.household_id));
--> statement-breakpoint
-- Restrictive policies only narrow what 0024 / 0025 already allow (no effect outside canonical databases).
CREATE POLICY child_grade_enrollment_release_insert ON teka_v2.child_grade_enrollment AS RESTRICTIVE FOR INSERT TO teka_app
  WITH CHECK (NOT teka_v2_release.canonical_db()
    OR (teka_v2_pilot.family_open(true) AND teka_v2_release.household_admitted(household_id)));
--> statement-breakpoint
CREATE POLICY child_grade_enrollment_release_update ON teka_v2.child_grade_enrollment AS RESTRICTIVE FOR UPDATE TO teka_app
  USING (NOT teka_v2_release.canonical_db()
    OR (teka_v2_pilot.family_open(true) AND teka_v2_release.household_admitted(household_id)))
  WITH CHECK (NOT teka_v2_release.canonical_db()
    OR (teka_v2_pilot.family_open(true) AND teka_v2_release.household_admitted(household_id)));
--> statement-breakpoint
CREATE POLICY lesson_attempt_release_household ON teka_v2_pilot.lesson_attempt AS RESTRICTIVE FOR ALL TO teka_app
  USING (NOT teka_v2_release.canonical_db() OR teka_v2_release.household_admitted(household_id))
  WITH CHECK (NOT teka_v2_release.canonical_db() OR teka_v2_release.household_admitted(household_id));
--> statement-breakpoint
CREATE POLICY attempt_event_release_household ON teka_v2_pilot.attempt_event AS RESTRICTIVE FOR ALL TO teka_app
  USING (NOT teka_v2_release.canonical_db() OR teka_v2_release.household_admitted(household_id))
  WITH CHECK (NOT teka_v2_release.canonical_db() OR teka_v2_release.household_admitted(household_id));
--> statement-breakpoint
CREATE POLICY visible_edition_release_household ON teka_v2_pilot.visible_edition AS RESTRICTIVE FOR SELECT TO teka_app
  USING (NOT teka_v2_release.canonical_db()
    OR EXISTS (SELECT 1 FROM teka_v2.child_grade_enrollment e
                WHERE e.closed_at IS NULL AND e.grade_code = visible_edition.grade_code
                  AND e.calendar_profile_version_id = visible_edition.calendar_profile_version_id
                  AND teka_v2_release.household_admitted(e.household_id)));
--> statement-breakpoint
CREATE POLICY lesson_edition_release_household ON teka_v2_pilot.lesson_edition AS RESTRICTIVE FOR SELECT TO teka_app
  USING (NOT teka_v2_release.canonical_db()
    OR EXISTS (SELECT 1 FROM teka_v2.child_grade_enrollment e
                WHERE e.closed_at IS NULL AND e.grade_code = lesson_edition.grade_code
                  AND e.calendar_profile_version_id = lesson_edition.calendar_profile_version_id
                  AND teka_v2_release.household_admitted(e.household_id))
    OR EXISTS (SELECT 1 FROM teka_v2_pilot.lesson_attempt a WHERE a.edition_id = lesson_edition.id));
--> statement-breakpoint
-- History after a grade change (canonical only): an edition one of the adult's readable children has an attempt
-- on stays readable. The attempt subquery runs under lesson_attempt's own policies (including admission).
CREATE POLICY lesson_edition_release_history ON teka_v2_pilot.lesson_edition FOR SELECT TO teka_app
  USING ((SELECT teka_v2_release.canonical_db()) AND (SELECT teka_v2_pilot.family_open(false))
    AND EXISTS (SELECT 1 FROM teka_v2_pilot.lesson_attempt a WHERE a.edition_id = lesson_edition.id));
