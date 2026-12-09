-- Phase 08 (gate R10): FICTIONAL V2 learner rows for the upgrade rig (upgrade.sh), written AFTER `migrate` to 0031 on the
-- rig's sealed teka_production, so the exact V1 image can be run on a database that holds V2 learner data.
-- HOW: as the rig's superuser, in ONE transaction, with session_replication_role = replica (row triggers OFF: the V2
-- guards, which need a signed release / request context, and the FK triggers). It is NOT the V2 application's write path.
-- The chain is FK-consistent by construction; upgrade.sh checks every FK by anti-join afterwards (v2_seed_fk_consistent).
-- CHECK constraints stay enforced. psql variables: hid, cid, uid = the household, child and adult of the synthetic family
-- that V1 itself created on the rig (family A); family B is the V1 fixture household d...01 / child f...01
-- (deploy/ovh/backup/tests/fixtures/recovery_source_data.sql); the edition's author is the fixture staff a...04.
-- Rows: 1 release chain (release, source, objective, calendar, lesson, edition, published event, visible pointer),
-- 2 pilot invitations (A, B), 2 enrollments (A, B), family A: a completed run and an in-progress replay (events), with
-- 1 not-assessed side row on the replay.
begin;
set local session_replication_role = replica;
insert into teka_v2.curriculum_release (id, academic_year_id, year_start, year_end, label, status, published_at)
  select 'p08-r10-r1', id, start_date, end_date, 'R10 rig release (fictional)', 'published', now() from teka_v2.academic_year where id = '2026-2027';
insert into teka_v2.source_edition (id, release_id, title, publisher) values ('SRC.p08r10', 'p08-r10-r1', 'Programme (fictif)', 'R10 rig');
insert into teka_v2.source_reference (id, release_id, source_edition_id, locator) values ('REF.p08r10', 'p08-r10-r1', 'SRC.p08r10', 'p. 1');
insert into teka_v2.objective (id, grade_code) values ('LAN.VOC.PS.98', 'PS');
insert into teka_v2.objective_version (id, objective_id, grade_code, version_no, release_id, source_reference_id, family, statement)
  values ('a8000000-0000-4000-8000-000000000001', 'LAN.VOC.PS.98', 'PS', 1, 'p08-r10-r1', 'REF.p08r10', 'LAN.VOC', 'R10 rig objective (fictional)');
insert into teka_v2.calendar_profile (id, academic_year_id, label) values ('drc-p08-r10', '2026-2027', 'R10 rig calendar');
insert into teka_v2.calendar_profile_version (id, profile_id, version_no, release_id, academic_year_id, year_start, year_end, effective_from, settings, settings_sha256)
  select 'a8000000-0000-4000-8000-000000000002', 'drc-p08-r10', 1, r.id, r.academic_year_id, r.year_start, r.year_end, r.year_start,
         '{"schema":"teka-calendar/1"}'::jsonb, public.teka_jsonb_sha256('{"schema":"teka-calendar/1"}'::jsonb)
    from teka_v2.curriculum_release r where r.id = 'p08-r10-r1';
insert into teka_v2_pilot.lesson_edition (id, lesson_key, version_no, grade_code, academic_year_id, year_start, year_end, calendar_profile_version_id,
    assignment_date, slot, source_release_id, objective_version_id, content_origin, template_ref, schema_ref, content, content_sha256, activity_count, created_by_user_id)
  select 'a8000000-0000-4000-8000-000000000003', 'TK-P08-R10-PS-0910', 1, 'PS', r.academic_year_id, r.year_start, r.year_end,
         'a8000000-0000-4000-8000-000000000002', '2026-09-10', 1, r.id, 'a8000000-0000-4000-8000-000000000001', 'canonical',
         'teka-lesson-template/1', 'teka-lesson/2', '{"schema":"teka-lesson/2","title":"R10 rig (fictional)"}'::jsonb,
         public.teka_jsonb_sha256('{"schema":"teka-lesson/2","title":"R10 rig (fictional)"}'::jsonb), 2, 'a0000000-0000-4000-8000-000000000004'
    from teka_v2.curriculum_release r where r.id = 'p08-r10-r1';
insert into teka_v2_pilot.edition_event (id, edition_id, seq, kind, content_sha256, actor_user_id, actor_role)
  select 'a8000000-0000-4000-8000-000000000004', e.id, 1, 'published', e.content_sha256, 'a0000000-0000-4000-8000-000000000004', 'editorial_owner'
    from teka_v2_pilot.lesson_edition e where e.id = 'a8000000-0000-4000-8000-000000000003';
insert into teka_v2_pilot.visible_edition (calendar_profile_version_id, grade_code, assignment_date, slot, edition_id, published_event_id, published_at)
  values ('a8000000-0000-4000-8000-000000000002', 'PS', '2026-09-10', 1, 'a8000000-0000-4000-8000-000000000003', 'a8000000-0000-4000-8000-000000000004', now());
-- The pilot invitations (allow-list rows) of families A and B.
insert into teka_v2_release.pilot_household (household_id, time_zone) values (:'hid', 'Africa/Kinshasa'), ('d0000000-0000-4000-8000-000000000001', 'Africa/Lubumbashi');
-- Enrollments: family A's child, family B's child f...01.
insert into teka_v2.child_grade_enrollment (id, household_id, child_id, grade_code, calendar_profile_version_id, academic_year_id, year_start, year_end, created_by_user_id)
  select x.id::uuid, x.hh::uuid, x.child::uuid, 'PS', c.id, c.academic_year_id, c.year_start, c.year_end, x.adult::uuid
    from teka_v2.calendar_profile_version c,
         (values ('a8000000-0000-4000-8000-000000000011', :'hid', :'cid', :'uid'),
                 ('a8000000-0000-4000-8000-000000000012', 'd0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001')) as x(id, hh, child, adult)
   where c.id = 'a8000000-0000-4000-8000-000000000002';
-- Family A's child: a completed run (3 revisions), then an in-progress replay (2 revisions) with one not-assessed activity.
insert into teka_v2_pilot.lesson_attempt (id, household_id, child_id, enrollment_id, edition_id, grade_code, calendar_profile_version_id, assignment_date, slot,
    start_key, revision, state, cursor, progress, summary, last_mutation_key, last_mutation_sha256, created_by_user_id, last_updated_by_user_id, finished_at) values
  ('a8000000-0000-4000-8000-000000000021', :'hid', :'cid', 'a8000000-0000-4000-8000-000000000011',
   'a8000000-0000-4000-8000-000000000003', 'PS', 'a8000000-0000-4000-8000-000000000002', '2026-09-10', 1, 'p08r10startkeyA001', 3, 'completed', 2,
   '{"schema":"teka-v2-pilot-progress/1","cursor":2}', '{"schema":"teka-v2-pilot-summary/1"}', 'p08r10mutationA003', repeat('a', 64),
   :'uid', :'uid', now()),
  ('a8000000-0000-4000-8000-000000000022', :'hid', :'cid', 'a8000000-0000-4000-8000-000000000011',
   'a8000000-0000-4000-8000-000000000003', 'PS', 'a8000000-0000-4000-8000-000000000002', '2026-09-10', 1, 'p08r10startkeyB001', 2, 'in_progress', 1,
   '{"schema":"teka-v2-pilot-progress/1","cursor":1}', null, 'p08r10mutationB002', repeat('b', 64),
   :'uid', :'uid', null);
insert into teka_v2_pilot.attempt_event (attempt_id, household_id, child_id, revision, kind, state, cursor, mutation_key, payload_sha256, recorded_by_user_id) values
  ('a8000000-0000-4000-8000-000000000021', :'hid', :'cid', 1, 'started', 'in_progress', 0, 'p08r10startkeyA001', repeat('1', 64), :'uid'),
  ('a8000000-0000-4000-8000-000000000021', :'hid', :'cid', 2, 'progressed', 'in_progress', 1, 'p08r10mutationA002', repeat('2', 64), :'uid'),
  ('a8000000-0000-4000-8000-000000000021', :'hid', :'cid', 3, 'finished', 'completed', 2, 'p08r10mutationA003', repeat('a', 64), :'uid'),
  ('a8000000-0000-4000-8000-000000000022', :'hid', :'cid', 1, 'started', 'in_progress', 0, 'p08r10startkeyB001', repeat('3', 64), :'uid'),
  ('a8000000-0000-4000-8000-000000000022', :'hid', :'cid', 2, 'progressed', 'in_progress', 1, 'p08r10mutationB002', repeat('b', 64), :'uid');
insert into teka_v2_pilot.attempt_not_assessed (attempt_id, household_id, child_id, activity_index, activity_key, sequence, revision, reason, recorded_by_user_id) values
  ('a8000000-0000-4000-8000-000000000022', :'hid', :'cid', 0, 'p08-r10-sound', 1, 2, 'audio_unavailable', :'uid');
commit;
