-- Phase 3E E1 forward migration 0020 (hand-written; the snapshot is 0019's with new ids): the
-- versioned lesson-validation rules `teka-lesson-rules/2` of the pedagogical addendum
-- TK-PED-ADD-0001 v1 (docs/phase3e/CONSOLIDATION_OBSERVATION_ADDENDUM.md). Applied by
-- scripts/db/migrate.ts as teka_migrator inside the single migrator transaction.
-- AUTHORED, NOT APPLIED: Root reviews this exact SQL before it is executed anywhere (including a
-- rolled-back compile). 0000-0019 and their snapshots are FROZEN and stay byte-identical.
--
-- WHY (R81 / D2-F1). 19 of the 426 accepted matrix rows (17 PS, 2 GS) are consolidation
-- sessions: their trusted slot tags are all `review` (no focus, no observe id). The accepted
-- rule (0018 teka_editorial_lesson_issues, mirrored by validateLesson rules/1) takes the 1-2
-- observation priorities among the observe ids or a focus id, so no canonical lesson can exist
-- on those dates. Its only accommodation is the Phase 3D fictional-fixture fallback in a
-- disposable database, which stays exactly as it is.
--
-- CHANGE (additive, leaf only). ONE new invoker helper: the FIVE-argument overload
-- public.teka_editorial_lesson_issues(c, crev, lvl, d, rules). `rules` is REQUIRED (no default),
-- so every existing four-argument call (0018 technical report, 0018 import) still binds to the
-- frozen 0018 helper unchanged; nothing calls the new helper yet. The integration of rules/2
-- into the effective import, the technical report and its evidence stamp is a later, separately
-- reviewed step (E2); this migration activates nothing.
--   - Only `teka-lesson-rules/2` is accepted; any other value (including rules/1 and NULL)
--     answers exactly '{lesson_rules_version}'. Rules/1 stays reachable ONLY through the frozen
--     four-argument helper (the historical control), never through this one.
--   - Every legacy issue is kept (strict key sets, types, matrix fidelity, readiness checks, one
--     embedded revisit per review id, success indicators, budgets and level shapes, fixture
--     labelling, lesson id, illustrations); an ill-typed document ('schema_types') is answered
--     exactly as the legacy helper answers it.
--   - Root gate 03 (finding E-A-MULTIPLICITY, R92; correction of this never-applied file): the
--     legacy helper compares the one-per-id records as SETS, so a duplicate passes it. Rules/2
--     ENFORCES the exact multiplicity the accepted rules already require, under the same codes
--     (at most one occurrence each), against the TRUSTED slot tags (lesson_slot_tag):
--     'matrix_links_not_exact' (focus / review / observe links), 'readiness_checks_not_exact'
--     (one per readiness id), 'embedded_revision_not_one_per_review' (one per review id),
--     'success_indicators_not_one_per_focus' (one group per focus id). Order stays free; the
--     served tags stay a set (one competency may serve several activities); no new
--     requirement. The frozen four-argument helper keeps the set comparison.
--   - The legacy observation-membership result is replaced by the approved rule:
--       consolidation := the trusted sealed slot tags (lesson_slot_tag) are non-empty and all
--                        'review';
--       eligible      := consolidation ? the slot's review ids : the slot's focus and observe ids;
--       'observation_count'       unless 1 <= |observation| <= 2 (every slot; the legacy SQL
--                                 checked membership only: finding N00-SQL-OBS-CARDINALITY);
--       'observation_duplicate'   if a priority repeats (every slot);
--       'observation_not_planned' if a priority is not eligible.
--     Eligibility comes from the trusted slot tags, never from the document's own links, and
--     does not depend on the content origin or the database name: no fixture-only exception.
--
-- OWNERSHIP AND PRIVILEGES. Same as the frozen four-argument helper (0018 sections 7-8): created
-- by the migrator (its owner), SECURITY INVOKER, STABLE, pinned search_path, schema-qualified
-- objects, no PUBLIC EXECUTE, EXECUTE for teka_editor only (the owner of the definers that E2 will
-- point at it; it already reads lesson_slot_tag), never for teka_app. No new role, no SECURITY
-- DEFINER, no table, column, trigger, grant on a relation or schema privilege; no other function
-- is created or replaced. The self-check below fails the whole migration otherwise.

CREATE FUNCTION public.teka_editorial_lesson_issues(c jsonb, crev text, lvl text, d date, rules text) RETURNS text[]
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  legacy text[];
  issues text[];
  links jsonb;
  kinds text[];
  eligible text[];
  ids text[];
BEGIN
  IF rules IS DISTINCT FROM 'teka-lesson-rules/2' THEN
    RETURN ARRAY['lesson_rules_version'];
  END IF;
  legacy := public.teka_editorial_lesson_issues(c, crev, lvl, d);
  -- An ill-typed document stops where the legacy helper stops (no cast below can fail).
  IF 'schema_types' = ANY (legacy) THEN
    RETURN legacy;
  END IF;
  -- Every legacy issue except its observation-membership result.
  issues := pg_catalog.array_remove(legacy, 'observation_not_planned');
  -- Exact one-per-id multiplicity (Root finding E-A-MULTIPLICITY): the four records compared with
  -- the TRUSTED slot tags as MULTISETS (sorted lists; order stays free); a code the legacy set
  -- comparison already answered is not repeated. The served tags stay a set (legacy).
  links := c->'competencyLinks';
  IF NOT 'matrix_links_not_exact' = ANY (issues)
     AND ARRAY(SELECT s.x FROM (SELECT t.kind || ':' || t.competency_id AS x FROM public.lesson_slot_tag t
                                 WHERE t.curriculum_revision_id = crev AND t.level = lvl AND t.date = d) s ORDER BY s.x COLLATE "C")
         IS DISTINCT FROM
         ARRAY(SELECT s.x FROM (SELECT 'focus:' || e.v AS x FROM pg_catalog.jsonb_array_elements_text(links->'focus') AS e(v)
                                UNION ALL SELECT 'review:' || e.v FROM pg_catalog.jsonb_array_elements_text(links->'review') AS e(v)
                                UNION ALL SELECT 'observe:' || e.v FROM pg_catalog.jsonb_array_elements_text(links->'observe') AS e(v)) s ORDER BY s.x COLLATE "C") THEN
    issues := issues || 'matrix_links_not_exact'::text;
  END IF;
  IF NOT 'readiness_checks_not_exact' = ANY (issues)
     AND ARRAY(SELECT s.x FROM (SELECT t.competency_id AS x FROM public.lesson_slot_tag t
                                 WHERE t.curriculum_revision_id = crev AND t.level = lvl AND t.date = d AND t.readiness_check) s ORDER BY s.x COLLATE "C")
         IS DISTINCT FROM
         ARRAY(SELECT s.x FROM (SELECT r->>'competencyId' AS x FROM pg_catalog.jsonb_array_elements(links->'readinessChecks') r) s ORDER BY s.x COLLATE "C") THEN
    issues := issues || 'readiness_checks_not_exact'::text;
  END IF;
  IF NOT 'embedded_revision_not_one_per_review' = ANY (issues)
     AND ARRAY(SELECT s.x FROM (SELECT t.competency_id AS x FROM public.lesson_slot_tag t
                                 WHERE t.curriculum_revision_id = crev AND t.level = lvl AND t.date = d AND t.kind = 'review') s ORDER BY s.x COLLATE "C")
         IS DISTINCT FROM
         ARRAY(SELECT s.x FROM (SELECT r->>'competencyId' AS x FROM pg_catalog.jsonb_array_elements(c->'embeddedRevision') r) s ORDER BY s.x COLLATE "C") THEN
    issues := issues || 'embedded_revision_not_one_per_review'::text;
  END IF;
  IF NOT 'success_indicators_not_one_per_focus' = ANY (issues)
     AND ARRAY(SELECT s.x FROM (SELECT t.competency_id AS x FROM public.lesson_slot_tag t
                                 WHERE t.curriculum_revision_id = crev AND t.level = lvl AND t.date = d AND t.kind = 'focus') s ORDER BY s.x COLLATE "C")
         IS DISTINCT FROM
         ARRAY(SELECT s.x FROM (SELECT r->>'competencyId' AS x FROM pg_catalog.jsonb_array_elements(c->'successIndicators') r) s ORDER BY s.x COLLATE "C") THEN
    issues := issues || 'success_indicators_not_one_per_focus'::text;
  END IF;
  kinds := ARRAY(SELECT DISTINCT t.kind FROM public.lesson_slot_tag t WHERE t.curriculum_revision_id = crev AND t.level = lvl AND t.date = d);
  IF kinds = ARRAY['review']::text[] THEN
    eligible := ARRAY(SELECT t.competency_id FROM public.lesson_slot_tag t
                       WHERE t.curriculum_revision_id = crev AND t.level = lvl AND t.date = d AND t.kind = 'review');
  ELSE
    eligible := ARRAY(SELECT t.competency_id FROM public.lesson_slot_tag t
                       WHERE t.curriculum_revision_id = crev AND t.level = lvl AND t.date = d AND t.kind IN ('focus', 'observe'));
  END IF;
  ids := ARRAY(SELECT coalesce(r->>'competencyId', '') FROM pg_catalog.jsonb_array_elements(c->'observation') r);
  IF pg_catalog.cardinality(ids) NOT BETWEEN 1 AND 2 THEN
    issues := issues || 'observation_count'::text;
  END IF;
  IF pg_catalog.cardinality(ids) <> (SELECT count(DISTINCT x)::integer FROM pg_catalog.unnest(ids) x) THEN
    issues := issues || 'observation_duplicate'::text;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.unnest(ids) x WHERE NOT x = ANY (eligible)) THEN
    issues := issues || 'observation_not_planned'::text;
  END IF;
  RETURN issues;
END;
$$;
--> statement-breakpoint
COMMENT ON FUNCTION public.teka_editorial_lesson_issues(jsonb, text, text, date, text) IS
  'teka-lesson-rules/2 (TK-PED-ADD-0001 v1): the frozen 0018 rules with the consolidation-session observation priorities and exact one-per-id multiplicity; internal helper, not yet called (Phase 3E E1, corrected at Root gate 03, authored for Root review)';
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.teka_editorial_lesson_issues(jsonb, text, text, date, text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.teka_editorial_lesson_issues(jsonb, text, text, date, text) TO teka_editor;
--> statement-breakpoint

-- Self-check: exact ACLs and ownership of both helpers; the definer inventory and every other
-- 0018 invariant this migration could touch are unchanged.
DO $$
DECLARE
  v2 oid := 'public.teka_editorial_lesson_issues(jsonb, text, text, date, text)'::regprocedure::oid;
  v1 oid := 'public.teka_editorial_lesson_issues(jsonb, text, text, date)'::regprocedure::oid;
  bad int;
BEGIN
  -- The new helper: an invoker, STABLE, pinned search_path, owned like the frozen helper.
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_proc p WHERE p.oid = v2
               AND (p.prosecdef OR p.provolatile <> 's' OR p.proconfig IS NULL OR NOT ('search_path=pg_catalog, pg_temp' = ANY (p.proconfig))))
     OR (SELECT p.proowner FROM pg_catalog.pg_proc p WHERE p.oid = v2) IS DISTINCT FROM (SELECT p.proowner FROM pg_catalog.pg_proc p WHERE p.oid = v1) THEN
    RAISE EXCEPTION 'teka_editorial_lesson_issues (rules) shape or owner check failed';
  END IF;
  -- Both helpers: no PUBLIC and no runtime EXECUTE; EXECUTE for teka_editor.
  IF pg_catalog.has_function_privilege('public', v2, 'EXECUTE') OR pg_catalog.has_function_privilege('teka_app', v2, 'EXECUTE')
     OR NOT pg_catalog.has_function_privilege('teka_editor', v2, 'EXECUTE')
     OR pg_catalog.has_function_privilege('public', v1, 'EXECUTE') OR pg_catalog.has_function_privilege('teka_app', v1, 'EXECUTE')
     OR NOT pg_catalog.has_function_privilege('teka_editor', v1, 'EXECUTE') THEN
    RAISE EXCEPTION 'teka_editorial_lesson_issues ACL check failed';
  END IF;
  -- Exactly the two overloads exist.
  SELECT count(*) INTO bad FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.proname = 'teka_editorial_lesson_issues';
  IF bad <> 2 THEN
    RAISE EXCEPTION 'teka_editorial_lesson_issues overload inventory check failed (% function(s))', bad;
  END IF;
  -- No new SECURITY DEFINER: teka_editor still owns exactly the thirteen reviewed definers, and
  -- every definer still has a reviewed owner, a pinned search_path and no PUBLIC EXECUTE.
  SELECT count(*) INTO bad FROM pg_catalog.pg_proc p WHERE pg_catalog.pg_get_userbyid(p.proowner) = 'teka_editor';
  IF bad <> 13 OR EXISTS (SELECT 1 FROM pg_catalog.pg_proc p WHERE pg_catalog.pg_get_userbyid(p.proowner) = 'teka_editor'
                           AND (NOT p.prosecdef OR p.proname !~ '^teka_editorial_' OR NOT pg_catalog.has_function_privilege('teka_app', p.oid, 'EXECUTE'))) THEN
    RAISE EXCEPTION 'teka_editor function inventory check failed';
  END IF;
  SELECT count(*) INTO bad
  FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.prosecdef
    AND (pg_catalog.pg_get_userbyid(p.proowner) NOT IN ('teka_authz', 'teka_editor')
         OR p.proconfig IS NULL OR NOT ('search_path=pg_catalog, pg_temp' = ANY (p.proconfig))
         OR pg_catalog.has_function_privilege('public', p.oid, 'EXECUTE'));
  IF bad <> 0 THEN
    RAISE EXCEPTION 'SECURITY DEFINER inventory check failed (% function(s))', bad;
  END IF;
  -- No internal editorial helper is executable by the runtime role.
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname = 'public' AND p.proname LIKE 'teka\_editorial\_%' AND NOT p.prosecdef AND pg_catalog.has_function_privilege('teka_app', p.oid, 'EXECUTE')) THEN
    RAISE EXCEPTION 'an internal editorial helper is executable by teka_app';
  END IF;
  IF pg_catalog.has_schema_privilege('teka_editor', 'public', 'CREATE') OR pg_catalog.has_schema_privilege('teka_authz', 'public', 'CREATE') THEN
    RAISE EXCEPTION 'teka_editor / teka_authz must not hold CREATE on schema public';
  END IF;
END
$$;
