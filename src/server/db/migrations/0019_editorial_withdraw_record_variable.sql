-- Phase 3D.2 forward migration 0019 (hand-written; the snapshot is 0018's with new ids): the
-- correction of R86 / D2-SAFETY-WITHDRAWAL-RECORD-ALIAS-COLLISION. Applied by scripts/db/migrate.ts
-- as teka_migrator inside the single migrator transaction.
-- AUTHORED, NOT APPLIED: Root reviews this exact SQL before it is executed anywhere (including a
-- rolled-back compile). 0017 and 0018 are FROZEN (applied in a disposable database during 08) and
-- stay byte-identical; the 0018 body of teka_editorial_withdraw remains in history, replaced here.
--
-- DEFECT. 0018 teka_editorial_withdraw declares the loop record `l` and its listed-lesson check
-- aliases public.lesson_revision as `l` too: PL/pgSQL binds `l.id`, `l.level`, ... of that
-- subquery to the not-yet-assigned record (55000 "record \"l\" is not assigned yet"). The binding
-- happens when the IF expression is prepared, BEFORE `p_lessons IS NOT NULL AND ...` can
-- short-circuit, so EVERY 0018 withdrawal fails (HTTP 500): an explicit lesson list AND a NULL
-- (whole-revision) list alike (Root's read-only DO reproductions on PostgreSQL 17.11).
--
-- CHANGE (minimal). ONLY the loop record is renamed `wl` (its declaration, the FOR target and its
-- four field references in the VALUES list); this fixes both scopes. Every other byte of the
-- 0018 body is unchanged: the subquery alias `l`, the lock order, the actor / proof checks, the
-- refusals, the history rows and the answer. Same signature, return type, VOLATILE, SECURITY
-- DEFINER and pinned search_path.
--
-- OWNERSHIP. CREATE OR REPLACE keeps the function's owner (teka_editor) and its ACL (no PUBLIC
-- EXECUTE; EXECUTE for teka_app only, 0018 section 7). Only its owner may replace it: the migrator
-- may SET ROLE to teka_editor (scripts/db/roles.ts: INHERIT FALSE, SET TRUE) and does so for this
-- one statement, as 0008 section 9 did for teka_authz. CREATE on schema public is granted to
-- teka_editor for that statement only and revoked before the self-check (0018 section 9).
-- No grant, role, table, other function or privilege changes.

GRANT CREATE ON SCHEMA public TO teka_editor;
--> statement-breakpoint
SET LOCAL ROLE teka_editor;
--> statement-breakpoint
-- SAFETY WITHDRAWAL (pedagogical admin or editorial owner, fresh proof, a reason): appends
-- 'withdrawn' events for lessons currently published by THIS revision (all, or the listed ones);
-- they stop being available for new starts at once. Historical sessions are never touched.
-- Allowed on a superseded revision too (its pointers may still exist).
CREATE OR REPLACE FUNCTION public.teka_editorial_withdraw(p_rev uuid, p_sha text, p_lessons jsonb, p_reason text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  a record;
  t record;
  pkg text;
  dec_id uuid;
  op uuid := pg_catalog.gen_random_uuid();
  n integer := 0;
  wl record;
BEGIN
  PERFORM public.teka_editorial_lock_actor(true);
  IF p_reason IS NULL OR pg_catalog.char_length(pg_catalog.btrim(p_reason)) NOT BETWEEN 1 AND 1000 THEN
    PERFORM public.teka_editorial_refuse('editorial_invalid_request');
  END IF;
  PERFORM public.teka_editorial_check_lessons(p_lessons);
  SELECT r.package_id INTO pkg FROM public.package_revision r WHERE r.id = p_rev;
  IF NOT FOUND THEN
    PERFORM public.teka_editorial_refuse('editorial_not_found');
  END IF;
  PERFORM public.teka_editorial_lock_key('package:' || pkg);
  SELECT * INTO a FROM public.teka_editorial_actor(ARRAY['pedagogical_admin', 'editorial_owner'], true);
  SELECT * INTO t FROM public.teka_editorial_target(p_rev, p_sha, false);
  SELECT x.id INTO dec_id FROM public.owner_decision x WHERE x.package_revision_id = p_rev;
  -- Every listed lesson must be currently published by this revision and not withdrawn.
  IF p_lessons IS NOT NULL AND EXISTS (
       SELECT 1 FROM pg_catalog.jsonb_array_elements(p_lessons) s
        WHERE NOT EXISTS (SELECT 1 FROM public.published_lesson p JOIN public.lesson_revision l ON l.id = p.lesson_revision_id
                           WHERE l.package_revision_id = p_rev AND l.level = s->>'level' AND l.lesson_date::text = s->>'date'
                             AND NOT public.teka_editorial_lesson_withdrawn(l.id))) THEN
    PERFORM public.teka_editorial_refuse('editorial_lesson_not_published');
  END IF;
  FOR wl IN
    SELECT x.id, x.level, x.lesson_date, x.academic_year_id
      FROM public.published_lesson p JOIN public.lesson_revision x ON x.id = p.lesson_revision_id
     WHERE x.package_revision_id = p_rev AND NOT public.teka_editorial_lesson_withdrawn(x.id)
       AND (p_lessons IS NULL OR EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(p_lessons) s WHERE s->>'level' = x.level AND s->>'date' = x.lesson_date::text))
     ORDER BY x.level, x.lesson_date
  LOOP
    INSERT INTO public.editorial_publication_event (operation_id, kind, package_revision_id, owner_decision_id, lesson_revision_id, academic_year_id, level, lesson_date,
                                                    reason, actor_user_id, actor_role, session_id, step_up_id)
    VALUES (op, 'withdrawn', p_rev, dec_id, wl.id, wl.academic_year_id, wl.level, wl.lesson_date, p_reason, a.a_user, a.a_role, a.a_session, a.a_step_up);
    n := n + 1;
  END LOOP;
  IF n = 0 THEN
    PERFORM public.teka_editorial_refuse('editorial_lesson_not_published');
  END IF;
  RETURN pg_catalog.jsonb_build_object('packageRevisionId', p_rev, 'withdrawnLessons', n, 'operationId', op, 'superseded', t.t_revision_no IS NOT NULL
                                       AND EXISTS (SELECT 1 FROM public.package_revision r WHERE r.package_id = t.t_package AND r.revision_no > t.t_revision_no));
END;
$$;
--> statement-breakpoint
RESET ROLE;
--> statement-breakpoint
REVOKE CREATE ON SCHEMA public FROM teka_editor;
--> statement-breakpoint
-- Self-check (as the migrator again): the replaced function and the 0018 inventory are exactly as reviewed.
DO $$
DECLARE
  bad int;
BEGIN
  IF current_user <> session_user THEN
    RAISE EXCEPTION 'the migration must end the replacement as the session role';
  END IF;
  IF pg_catalog.has_schema_privilege('teka_editor', 'public', 'CREATE') OR pg_catalog.has_schema_privilege('teka_authz', 'public', 'CREATE') THEN
    RAISE EXCEPTION 'teka_editor / teka_authz must not keep CREATE on schema public';
  END IF;
  -- The replaced function: same owner, SECURITY DEFINER, pinned search_path, EXECUTE for teka_app only, and no record named l.
  IF NOT EXISTS (
       SELECT 1 FROM pg_catalog.pg_proc p
        WHERE p.oid = 'public.teka_editorial_withdraw(uuid, text, jsonb, text)'::pg_catalog.regprocedure
          AND pg_catalog.pg_get_userbyid(p.proowner) = 'teka_editor' AND p.prosecdef AND p.provolatile = 'v'
          AND p.prorettype = 'pg_catalog.jsonb'::pg_catalog.regtype
          AND p.proconfig = ARRAY['search_path=pg_catalog, pg_temp']
          AND NOT pg_catalog.has_function_privilege('public', p.oid, 'EXECUTE')
          AND pg_catalog.has_function_privilege('teka_app', p.oid, 'EXECUTE')
          AND p.prosrc !~ '\ml\s+record\s*;' AND p.prosrc ~ '\mwl\s+record\s*;') THEN
    RAISE EXCEPTION 'teka_editorial_withdraw replacement check failed';
  END IF;
  IF (SELECT count(*) FROM pg_catalog.pg_proc p WHERE p.proname = 'teka_editorial_withdraw') <> 1 THEN
    RAISE EXCEPTION 'teka_editorial_withdraw must have exactly one signature';
  END IF;
  -- The 0018 inventory is unchanged: every SECURITY DEFINER function has a reviewed owner, a
  -- pinned search_path and no PUBLIC execute; teka_editor owns exactly the thirteen definers.
  SELECT count(*) INTO bad
  FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.prosecdef
    AND (pg_catalog.pg_get_userbyid(p.proowner) NOT IN ('teka_authz', 'teka_editor')
         OR p.proconfig IS NULL OR NOT ('search_path=pg_catalog, pg_temp' = ANY (p.proconfig))
         OR pg_catalog.has_function_privilege('public', p.oid, 'EXECUTE'));
  IF bad <> 0 THEN
    RAISE EXCEPTION 'SECURITY DEFINER inventory check failed (% function(s))', bad;
  END IF;
  SELECT count(*) INTO bad FROM pg_catalog.pg_proc p WHERE pg_catalog.pg_get_userbyid(p.proowner) = 'teka_editor';
  IF bad <> 13 OR EXISTS (SELECT 1 FROM pg_catalog.pg_proc p WHERE pg_catalog.pg_get_userbyid(p.proowner) = 'teka_editor'
                           AND (NOT p.prosecdef OR p.proname !~ '^teka_editorial_' OR NOT pg_catalog.has_function_privilege('teka_app', p.oid, 'EXECUTE'))) THEN
    RAISE EXCEPTION 'teka_editor function inventory check failed';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname = 'public' AND p.proname LIKE 'teka\_editorial\_%' AND NOT p.prosecdef AND pg_catalog.has_function_privilege('teka_app', p.oid, 'EXECUTE')) THEN
    RAISE EXCEPTION 'an internal editorial helper is executable by teka_app';
  END IF;
END
$$;
