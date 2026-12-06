-- Migration 0027 rehearsal: the DB rule itself (as teka_migrator, the table owner: RLS does not apply, the guard
-- triggers do). Everything runs in ONE transaction that is ROLLED BACK: the clone keeps no test row.
\set ON_ERROR_STOP 1
\pset footer off
BEGIN;
CREATE TEMP TABLE outcome (n serial, what text, result text);
CREATE FUNCTION pg_temp.try_edition(p_what text, p_key text, p_cal uuid, p_day date, p_slot int) RETURNS void LANGUAGE plpgsql AS $$
DECLARE st text; cn text;
BEGIN
  BEGIN
    INSERT INTO teka_v2_pilot.lesson_edition (lesson_key, version_no, grade_code, academic_year_id, year_start, year_end, calendar_profile_version_id,
      assignment_date, slot, source_release_id, base_lesson_version_id, objective_version_id, content_origin, template_ref, schema_ref, content,
      content_sha256, activity_count, created_by_user_id)
    SELECT p_key, 1, e.grade_code, c.academic_year_id, c.year_start, c.year_end, c.id, p_day, p_slot, e.source_release_id, e.base_lesson_version_id,
      e.objective_version_id, e.content_origin, e.template_ref, e.schema_ref, e.content, e.content_sha256, e.activity_count, e.created_by_user_id
      FROM teka_v2_pilot.lesson_edition e, teka_v2.calendar_profile_version c
     WHERE e.lesson_key = (SELECT min(lesson_key) FROM teka_v2_pilot.lesson_edition WHERE grade_code = 'PS' AND assignment_date >= '2026-12-01') AND c.id = p_cal;
    INSERT INTO pg_temp.outcome (what, result) VALUES (p_what, 'ACCEPTED');
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS st = RETURNED_SQLSTATE, cn = CONSTRAINT_NAME;
    INSERT INTO pg_temp.outcome (what, result) VALUES (p_what, 'REFUSED ' || st || ' ' || coalesce(nullif(cn, ''), '-') || ' : ' || left(SQLERRM, 110));
  END;
END $$;
SELECT id AS v1 FROM teka_v2.calendar_profile_version WHERE profile_id = 'drc-preschool-2026-2027' AND version_no = 1 \gset
-- Edition dates on the reviewed v1 calendar.
SELECT pg_temp.try_edition('v1 2026-12-25 (Christmas, statutory)', 'm27.bad.1225', :'v1', '2026-12-25', 2);
SELECT pg_temp.try_edition('v1 2026-12-26 (Saturday)', 'm27.bad.1226', :'v1', '2026-12-26', 2);
SELECT pg_temp.try_edition('v1 2026-09-05 (Saturday, September)', 'm27.bad.0905', :'v1', '2026-09-05', 2);
SELECT pg_temp.try_edition('v1 2027-01-01 (New Year, statutory)', 'm27.bad.0101', :'v1', '2027-01-01', 2);
SELECT pg_temp.try_edition('v1 2027-01-04 (Martyrs, statutory Monday)', 'm27.bad.0104', :'v1', '2027-01-04', 2);
SELECT pg_temp.try_edition('v1 2027-07-05 (after year end 2027-07-02)', 'm27.bad.0705', :'v1', '2027-07-05', 2);
SELECT pg_temp.try_edition('v1 2026-08-31 (before year start)', 'm27.bad.0831', :'v1', '2026-08-31', 2);
SELECT pg_temp.try_edition('v1 2026-12-24 (vacation weekday, recommend policy)', 'm27.ok.1224', :'v1', '2026-12-24', 2);
SELECT pg_temp.try_edition('v1 2027-03-15 (ordinary Monday, March)', 'm27.ok.0315', :'v1', '2027-03-15', 2);
SELECT pg_temp.try_edition('v1 2026-12-08 (ordinary Tuesday)', 'm27.ok.1208', :'v1', '2026-12-08', 2);
-- A second reviewed calendar version (new draft release of the same year, one extra holiday 2026-12-08 and the
-- "exclude" vacation policy), published through the 0024 boundary.
SELECT teka_v2.create_draft_release('m27-rehearsal-r2', '2026-2027', 'Rehearsal 0027 calendar v2');
INSERT INTO teka_v2.calendar_profile_version (profile_id, version_no, release_id, academic_year_id, year_start, year_end, effective_from, settings, settings_sha256)
SELECT c.profile_id, 2, 'm27-rehearsal-r2', c.academic_year_id, c.year_start, c.year_end, c.effective_from, s.settings, public.teka_jsonb_sha256(s.settings)
  FROM teka_v2.calendar_profile_version c,
       LATERAL (SELECT jsonb_set(jsonb_set(jsonb_set(c.settings, '{version}', '2'), '{defaultVacationPolicy}', '"exclude"'),
                                 '{holidays}', (c.settings->'holidays') || '[{"kind": "statutory", "date": "2026-12-08", "key": "jour-rehearsal"}]'::jsonb) AS settings) s
 WHERE c.id = :'v1';
-- A calendar version whose settings name another academic year than its row (fresh-context review finding 4).
INSERT INTO teka_v2.calendar_profile (id, academic_year_id, label) VALUES ('m27-mismatch', '2026-2027', 'Rehearsal year mismatch');
INSERT INTO teka_v2.calendar_profile_version (profile_id, version_no, release_id, academic_year_id, year_start, year_end, effective_from, settings, settings_sha256)
SELECT 'm27-mismatch', 1, 'm27-rehearsal-r2', c.academic_year_id, c.year_start, c.year_end, c.effective_from, s.settings, public.teka_jsonb_sha256(s.settings)
  FROM teka_v2.calendar_profile_version c, LATERAL (SELECT jsonb_set(c.settings, '{academicYear}', '"2027-2028"') AS settings) s WHERE c.id = :'v1';
-- Phase 02 daily assignment rule (same function), while the release is still a draft.
CREATE FUNCTION pg_temp.try_assignment(p_what text, p_day date) RETURNS void LANGUAGE plpgsql AS $$
DECLARE st text; cn text;
BEGIN
  BEGIN
    INSERT INTO teka_v2.lesson (id, grade_code) VALUES ('TK-M27-' || to_char(p_day, 'YYYYMMDD'), 'PS');
    INSERT INTO teka_v2.lesson_version (lesson_id, grade_code, version_no, release_id, template_ref, schema_ref, content, content_sha256)
      VALUES ('TK-M27-' || to_char(p_day, 'YYYYMMDD'), 'PS', 1, 'm27-rehearsal-r2', 'teka-lesson-template/1', 'teka-lesson/2', '{"schema":"teka-lesson/2","title":"[FICTIF]"}', public.teka_jsonb_sha256('{"schema":"teka-lesson/2","title":"[FICTIF]"}'));
    INSERT INTO teka_v2.daily_assignment (release_id, calendar_profile_version_id, academic_year_id, year_start, year_end, grade_code, assignment_date, lesson_version_id)
      SELECT 'm27-rehearsal-r2', c.id, c.academic_year_id, c.year_start, c.year_end, 'PS', p_day, l.id
        FROM teka_v2.calendar_profile_version c, teka_v2.lesson_version l
       WHERE c.release_id = 'm27-rehearsal-r2' AND c.profile_id = 'drc-preschool-2026-2027' AND l.lesson_id = 'TK-M27-' || to_char(p_day, 'YYYYMMDD');
    INSERT INTO pg_temp.outcome (what, result) VALUES (p_what, 'ACCEPTED');
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS st = RETURNED_SQLSTATE, cn = CONSTRAINT_NAME;
    INSERT INTO pg_temp.outcome (what, result) VALUES (p_what, 'REFUSED ' || st || ' ' || coalesce(nullif(cn, ''), '-') || ' : ' || left(SQLERRM, 110));
  END;
END $$;
SELECT pg_temp.try_assignment('daily_assignment v2 2026-12-08 (v2 holiday)', '2026-12-08');
SELECT pg_temp.try_assignment('daily_assignment v2 2026-12-24 (vacation, v2 exclude policy)', '2026-12-24');
SELECT pg_temp.try_assignment('daily_assignment v2 2027-01-16 (Saturday)', '2027-01-16');
SELECT pg_temp.try_assignment('daily_assignment v2 2026-12-09 (ordinary Wednesday)', '2026-12-09');
SELECT teka_v2.publish_release('m27-rehearsal-r2') IS NOT NULL AS v2_published;
SELECT id AS v2 FROM teka_v2.calendar_profile_version WHERE profile_id = 'drc-preschool-2026-2027' AND version_no = 2 \gset
SELECT pg_temp.try_edition('v2 2026-12-08 (holiday of calendar v2 only)', 'm27.v2.1208', :'v2', '2026-12-08', 2);
SELECT pg_temp.try_edition('v2 2026-12-23 (vacation weekday, v2 exclude policy)', 'm27.v2.1223', :'v2', '2026-12-23', 2);
SELECT pg_temp.try_edition('v2 2026-12-09 (ordinary Wednesday)', 'm27.v2.1209', :'v2', '2026-12-09', 2);
SELECT id AS vmis FROM teka_v2.calendar_profile_version WHERE profile_id = 'm27-mismatch' \gset
SELECT pg_temp.try_edition('settings academicYear 2027-2028 on a 2026-2027 version, 2026-12-09', 'm27.mis.1209', :'vmis', '2026-12-09', 2);
-- An edition never moves: UPDATE is refused by the 0025 guard before the 0027 trigger.
CREATE FUNCTION pg_temp.try_update() RETURNS void LANGUAGE plpgsql AS $$
DECLARE st text; cn text;
BEGIN
  BEGIN
    UPDATE teka_v2_pilot.lesson_edition SET assignment_date = '2026-12-25' WHERE lesson_key = 'm27.ok.1208';
    INSERT INTO pg_temp.outcome (what, result) VALUES ('UPDATE an edition to 2026-12-25', 'ACCEPTED');
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS st = RETURNED_SQLSTATE, cn = CONSTRAINT_NAME;
    INSERT INTO pg_temp.outcome (what, result) VALUES ('UPDATE an edition to 2026-12-25', 'REFUSED ' || st || ' ' || coalesce(nullif(cn, ''), '-') || ' : ' || left(SQLERRM, 110));
  END;
END $$;
SELECT pg_temp.try_update();
SELECT n, what, result FROM pg_temp.outcome ORDER BY n;
ROLLBACK;
SELECT count(*) AS rows_left_by_this_script FROM teka_v2_pilot.lesson_edition WHERE lesson_key LIKE 'm27.bad.%' OR lesson_key LIKE 'm27.ok.%' OR lesson_key LIKE 'm27.v2.%' OR lesson_key LIKE 'm27.mis.%';
SELECT count(*) AS calendar_versions FROM teka_v2.calendar_profile_version;
