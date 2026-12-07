\pset footer off
-- Historical progress fingerprint (read only): row count + md5 of every row, per table, plus V1 learning tables.
select 'teka_v2_pilot.lesson_attempt' t, count(*) n, md5(coalesce(string_agg(a::text, '|' order by a.id), '')) from teka_v2_pilot.lesson_attempt a
union all select 'teka_v2_pilot.attempt_event', count(*), md5(coalesce(string_agg(x::text, '|' order by x.attempt_id, x.revision), '')) from teka_v2_pilot.attempt_event x
union all select 'teka_v2_pilot.lesson_edition', count(*), md5(coalesce(string_agg(e::text, '|' order by e.id), '')) from teka_v2_pilot.lesson_edition e
union all select 'teka_v2_pilot.visible_edition', count(*), md5(coalesce(string_agg(v::text, '|' order by v.calendar_profile_version_id, v.grade_code, v.assignment_date, v.slot), '')) from teka_v2_pilot.visible_edition v
union all select 'teka_v2_pilot.edition_event', count(*), md5(coalesce(string_agg(x::text, '|' order by x::text), '')) from teka_v2_pilot.edition_event x
union all select 'teka_v2.daily_assignment', count(*), md5(coalesce(string_agg(x::text, '|' order by x::text), '')) from teka_v2.daily_assignment x
union all select 'teka_v2.child_grade_enrollment', count(*), md5(coalesce(string_agg(x::text, '|' order by x::text), '')) from teka_v2.child_grade_enrollment x
union all select 'public.learning_session', count(*), md5(coalesce(string_agg(x::text, '|' order by x::text), '')) from public.learning_session x
union all select 'public.activity_event', count(*), md5(coalesce(string_agg(x::text, '|' order by x::text), '')) from public.activity_event x
union all select 'public.observation', count(*), md5(coalesce(string_agg(x::text, '|' order by x::text), '')) from public.observation x;
