-- TEKA V2 Phase 06 forward migration 0027 (hand-written). AUTHORED AND REHEARSED ON DISPOSABLE LOCAL DATABASES ONLY.
-- Production application needs a separate, explicit owner authorization (owner, 2026-12-06: development and
-- isolated testing authorized; application to the production database NOT authorized).
-- docs/v2-phase06/MIGRATION-0027.md is the design and rehearsal record.
--
-- WHAT IT CHANGES: the month-based rule of 0025/0026 (CHECK lesson_edition_pilot_window: fixture editions in
-- September only, canonical editions anywhere in the year) is replaced by ONE calendar-driven rule for every
-- lesson edition (fixture AND canonical) and every Phase 02 daily assignment:
--   the assignment date is a learning day of the calendar profile version the row already references, i.e.
--   inside the version's configured range, an eligible ISO weekday, not a statutory or observed holiday;
--   vacation days stay eligible under the default "recommend" policy and are excluded under "exclude".
-- The rule reads the version's immutable `settings` (teka-v2-calendar/1, digest-bound by settings_sha256 since
-- 0024), so a new month, a new academic year or a corrected calendar needs reviewed calendar configuration (a new
-- calendar profile version in a published release), never another migration.
--
-- WHAT IT KEEPS: lesson_edition_date_in_year, the edition guard (published references, effective date, immutable
-- versions), the 0026 origin / approval / household guards and policies, the release switches, the readiness
-- marker ('0023_production_purpose'). Nothing is granted to teka_app; no table, column or policy is added.
-- Reads of past editions and attempts (history, late enrollment, catch-up) are untouched: the rule fires only
-- when an edition or an assignment row is written.
--
-- OBJECTS:
--   * teka_v2.calendar_day_refusal(jsonb, date)  IMMUTABLE, SECURITY INVOKER, EXECUTE for the owner only: NULL for a
--     learning day, otherwise the first exclusion reason (the order of src/server/v2/planning/calendar.ts).
--   * teka_v2.assignment_learning_day()   trigger (SECURITY INVOKER; only the migrator writes daily_assignment).
--   * teka_v2_pilot.edition_learning_day() trigger, SECURITY DEFINER like the 0025 edition guard (a staff caller
--     may not see the calendar version under the teka_v2 read policies; the rule must).
-- Rollback: forward only (docs/v2-phase05c/PRODUCTION-RUNBOOK.md § 4; stance in docs/v2-phase06/MIGRATION-0027.md § 3).
-- The emergency down script docs/v2-phase06/rollback-0027.sql drops the objects above and re-adds the 0026 CHECK; it is
-- rehearsed on disposable clones only and runs only on an explicit owner authorization.

-- 0. Preconditions ---------------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = current_user AND (rolsuper OR rolbypassrls)) THEN
    RAISE EXCEPTION 'migrations must run as the non-superuser, non-BYPASSRLS migrator role';
  END IF;
  IF pg_catalog.to_regnamespace('teka_v2_release') IS NULL OR pg_catalog.to_regclass('teka_v2_pilot.lesson_edition') IS NULL
     OR pg_catalog.to_regclass('teka_v2.daily_assignment') IS NULL OR pg_catalog.to_regclass('teka_v2.calendar_profile_version') IS NULL
     OR pg_catalog.to_regprocedure('public.teka_jsonb_sha256(jsonb)') IS NULL
     OR pg_catalog.to_regprocedure('teka_v2.calendar_day_refusal(jsonb,date)') IS NOT NULL THEN
    RAISE EXCEPTION 'migration 0027 applies on top of 0026 exactly once';
  END IF;
  -- Separate statement: the regclass cast below runs only once the relation is known to exist.
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint WHERE conrelid = pg_catalog.to_regclass('teka_v2_pilot.lesson_edition') AND conname = 'lesson_edition_pilot_window') THEN
    RAISE EXCEPTION 'migration 0027 applies on top of 0026 exactly once';
  END IF;
  IF public.teka_schema_release() IS DISTINCT FROM '0023_production_purpose' THEN
    RAISE EXCEPTION 'migration 0027 expects the 0023 readiness marker (unchanged by 0024-0026)';
  END IF;
END
$$;
--> statement-breakpoint

-- 1. The learning-day rule over one calendar version's settings ---------------------------------------
-- Pure function of its arguments (IMMUTABLE: every date is checked to be strict ISO YYYY-MM-DD before its cast, so
-- DateStyle and special inputs such as 'today' never matter). Fail-closed: an unknown schema, a missing or non-ISO date
-- anywhere in the settings, a malformed holiday / vacation entry or weekday list refuses every day.
CREATE FUNCTION teka_v2.calendar_day_refusal(p_settings jsonb, p_day date) RETURNS text
LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  v_dow integer;
  v_n integer;
BEGIN
  IF p_day IS NULL THEN
    RETURN 'date_missing';
  END IF;
  IF p_settings IS NULL OR pg_catalog.jsonb_typeof(p_settings) IS DISTINCT FROM 'object'
     OR p_settings->>'schema' IS DISTINCT FROM 'teka-v2-calendar/1'
     OR pg_catalog.jsonb_typeof(p_settings->'range') IS DISTINCT FROM 'object'
     OR pg_catalog.jsonb_typeof(p_settings->'eligibleWeekdays') IS DISTINCT FROM 'array'
     OR pg_catalog.jsonb_typeof(p_settings->'holidays') IS DISTINCT FROM 'array'
     OR pg_catalog.jsonb_typeof(p_settings->'vacations') IS DISTINCT FROM 'array'
     OR (p_settings->>'defaultVacationPolicy') IS NULL OR (p_settings->>'defaultVacationPolicy') NOT IN ('recommend', 'exclude')
     OR pg_catalog.jsonb_typeof(p_settings#>'{range,start}') IS DISTINCT FROM 'string'
     OR pg_catalog.jsonb_typeof(p_settings#>'{range,end}') IS DISTINCT FROM 'string'
     OR (p_settings#>>'{range,start}') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR (p_settings#>>'{range,end}') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
     OR pg_catalog.jsonb_array_length(p_settings->'eligibleWeekdays') = 0
     OR EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(p_settings->'eligibleWeekdays') w
                 WHERE pg_catalog.jsonb_typeof(w) IS DISTINCT FROM 'number' OR w::text !~ '^[1-7]$')
     OR EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(p_settings->'holidays') h
                 WHERE pg_catalog.jsonb_typeof(h) IS DISTINCT FROM 'object' OR h->>'kind' IS NULL OR h->>'kind' NOT IN ('statutory', 'observed')
                    OR pg_catalog.jsonb_typeof(h->'date') IS DISTINCT FROM 'string' OR (h->>'date') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$')
     OR EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(p_settings->'vacations') v
                 WHERE pg_catalog.jsonb_typeof(v) IS DISTINCT FROM 'object'
                    OR pg_catalog.jsonb_typeof(v->'start') IS DISTINCT FROM 'string' OR (v->>'start') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
                    OR pg_catalog.jsonb_typeof(v->'end') IS DISTINCT FROM 'string' OR (v->>'end') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$') THEN
    RETURN 'calendar_settings_invalid';
  END IF;
  BEGIN
    -- Every holiday and vacation date is cast up front, whatever the day and the vacation policy (review R-09): an
    -- ISO-shaped but impossible date anywhere refuses every day (the filter forces each cast to be evaluated).
    SELECT count(*) INTO v_n FROM (
      SELECT (h->>'date')::date AS d FROM pg_catalog.jsonb_array_elements(p_settings->'holidays') h
      UNION ALL SELECT (v->>'start')::date FROM pg_catalog.jsonb_array_elements(p_settings->'vacations') v
      UNION ALL SELECT (v->>'end')::date FROM pg_catalog.jsonb_array_elements(p_settings->'vacations') v
    ) x WHERE x.d IS NULL;
    -- Inverted intervals are malformed settings too (second review R5): never a silent empty range or vacation.
    IF (p_settings#>>'{range,start}')::date > (p_settings#>>'{range,end}')::date
       OR EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(p_settings->'vacations') v WHERE (v->>'end')::date < (v->>'start')::date) THEN
      RETURN 'calendar_settings_invalid';
    END IF;
    IF p_day < (p_settings#>>'{range,start}')::date OR p_day > (p_settings#>>'{range,end}')::date THEN
      RETURN 'outside_calendar';
    END IF;
    v_dow := pg_catalog.date_part('isodow', p_day)::integer;
    IF NOT (p_settings->'eligibleWeekdays') @> pg_catalog.to_jsonb(v_dow) THEN
      RETURN CASE WHEN v_dow >= 6 THEN 'weekend' ELSE 'weekday_not_eligible' END;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(p_settings->'holidays') h
                WHERE h->>'kind' = 'statutory' AND (h->>'date')::date = p_day) THEN
      RETURN 'statutory_holiday';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(p_settings->'holidays') h
                WHERE h->>'kind' = 'observed' AND (h->>'date')::date = p_day) THEN
      RETURN 'observed_holiday';
    END IF;
    IF p_settings->>'defaultVacationPolicy' = 'exclude'
       AND EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(p_settings->'vacations') v
                    WHERE p_day BETWEEN (v->>'start')::date AND (v->>'end')::date) THEN
      RETURN 'vacation';
    END IF;
  EXCEPTION WHEN data_exception THEN
    -- An ISO-shaped but impossible date (e.g. 2026-02-30) inside the settings: never a silent pass.
    RETURN 'calendar_settings_invalid';
  END;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
-- 2. Enforcement on write ------------------------------------------------------------------------------
-- 2a. Lesson editions (fixture and canonical). Fires after lesson_edition_guard (trigger names run in order), so an
-- unknown or unpublished calendar version has already been refused there. The digest of the settings is re-checked.
CREATE FUNCTION teka_v2_pilot.edition_learning_day() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  cal record;
  v_reason text;
BEGIN
  SELECT c.settings, c.settings_sha256, c.academic_year_id INTO cal FROM teka_v2.calendar_profile_version c WHERE c.id = NEW.calendar_profile_version_id;
  IF NOT FOUND OR cal.settings_sha256 IS DISTINCT FROM public.teka_jsonb_sha256(cal.settings) THEN
    v_reason := 'calendar_unreadable';
  ELSIF cal.settings->>'academicYear' IS DISTINCT FROM cal.academic_year_id THEN
    v_reason := 'calendar_year_mismatch';
  ELSE
    v_reason := teka_v2.calendar_day_refusal(cal.settings, NEW.assignment_date);
  END IF;
  IF v_reason IS NOT NULL THEN
    RAISE EXCEPTION 'assignment date % is not a learning day of its calendar version (%)', NEW.assignment_date, v_reason
      USING ERRCODE = '23514', CONSTRAINT = 'lesson_edition_learning_day';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER lesson_edition_learning_day BEFORE INSERT OR UPDATE OF assignment_date, calendar_profile_version_id ON teka_v2_pilot.lesson_edition
  FOR EACH ROW EXECUTE FUNCTION teka_v2_pilot.edition_learning_day();
--> statement-breakpoint
-- 2b. Phase 02 daily assignments (written by the migrator only; fires after daily_assignment_content_guard).
CREATE FUNCTION teka_v2.assignment_learning_day() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  cal record;
  v_reason text;
BEGIN
  SELECT c.settings, c.settings_sha256, c.academic_year_id INTO cal FROM teka_v2.calendar_profile_version c WHERE c.id = NEW.calendar_profile_version_id;
  IF NOT FOUND OR cal.settings_sha256 IS DISTINCT FROM public.teka_jsonb_sha256(cal.settings) THEN
    v_reason := 'calendar_unreadable';
  ELSIF cal.settings->>'academicYear' IS DISTINCT FROM cal.academic_year_id THEN
    v_reason := 'calendar_year_mismatch';
  ELSE
    v_reason := teka_v2.calendar_day_refusal(cal.settings, NEW.assignment_date);
  END IF;
  IF v_reason IS NOT NULL THEN
    RAISE EXCEPTION 'assignment date % is not a learning day of its calendar version (%)', NEW.assignment_date, v_reason
      USING ERRCODE = '23514', CONSTRAINT = 'daily_assignment_learning_day';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER daily_assignment_learning_day BEFORE INSERT OR UPDATE OF assignment_date, calendar_profile_version_id ON teka_v2.daily_assignment
  FOR EACH ROW EXECUTE FUNCTION teka_v2.assignment_learning_day();
--> statement-breakpoint
REVOKE ALL ON FUNCTION teka_v2.calendar_day_refusal(jsonb, date), teka_v2.assignment_learning_day(), teka_v2_pilot.edition_learning_day() FROM PUBLIC;
--> statement-breakpoint
-- 3. Existing rows: every stored edition and assignment must already satisfy the rule; otherwise the whole
-- migration (one transaction) fails and the database is left exactly as it was.
DO $$
DECLARE
  bad_editions integer;
  bad_assignments integer;
BEGIN
  SELECT count(*) INTO bad_editions FROM teka_v2_pilot.lesson_edition e
    LEFT JOIN teka_v2.calendar_profile_version c ON c.id = e.calendar_profile_version_id
   WHERE c.id IS NULL OR c.settings_sha256 IS DISTINCT FROM public.teka_jsonb_sha256(c.settings)
      OR c.settings->>'academicYear' IS DISTINCT FROM c.academic_year_id
      OR teka_v2.calendar_day_refusal(c.settings, e.assignment_date) IS NOT NULL;
  SELECT count(*) INTO bad_assignments FROM teka_v2.daily_assignment a
    LEFT JOIN teka_v2.calendar_profile_version c ON c.id = a.calendar_profile_version_id
   WHERE c.id IS NULL OR c.settings_sha256 IS DISTINCT FROM public.teka_jsonb_sha256(c.settings)
      OR c.settings->>'academicYear' IS DISTINCT FROM c.academic_year_id
      OR teka_v2.calendar_day_refusal(c.settings, a.assignment_date) IS NOT NULL;
  IF bad_editions > 0 OR bad_assignments > 0 THEN
    RAISE EXCEPTION 'migration 0027 refused: % lesson edition(s) and % daily assignment(s) are not on a learning day of their calendar version',
      bad_editions, bad_assignments USING ERRCODE = '23514';
  END IF;
END
$$;
--> statement-breakpoint
-- 4. The month window is gone; the calendar rule above replaces it for both origins.
ALTER TABLE teka_v2_pilot.lesson_edition DROP CONSTRAINT lesson_edition_pilot_window;
--> statement-breakpoint
COMMENT ON TABLE teka_v2_pilot.lesson_edition IS 'Immutable lesson editorial versions; one route (calendar profile version, grade, learning day of that version, slot) per lesson_key (0027).';
--> statement-breakpoint
COMMENT ON FUNCTION teka_v2.calendar_day_refusal(jsonb, date) IS 'NULL when the date is a learning day of a teka-v2-calendar/1 settings object (default vacation policy), else the first exclusion reason. Mirrors src/server/v2/planning/calendar.ts (0027).';
