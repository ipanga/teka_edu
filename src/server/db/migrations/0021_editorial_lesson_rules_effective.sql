-- Phase 3E A2 forward migration 0021 (hand-written; the snapshot is 0020's with new ids): the
-- EFFECTIVE lesson-validation policy of every NEW editorial revision is `teka-lesson-rules/2`
-- (TK-PED-ADD-0001 v1, docs/phase3e/CONSOLIDATION_OBSERVATION_ADDENDUM.md), persisted in the
-- revision's immutable manifest, and the computed technical report and every new presentation
-- state the policy of THAT revision. Applied by scripts/db/migrate.ts as teka_migrator inside the
-- single migrator transaction.
-- AUTHORED, NOT APPLIED: Root reviews this exact SQL before it is executed anywhere (including a
-- rolled-back compile). 0000-0020 and their snapshots are FROZEN and stay byte-identical.
--
-- WHAT CHANGES (Root decision, gate 02 item 3: the version describes the immutable revision and
-- its evidence, not merely today's global validator; the manifest SHA-256 binds it; nobody types it):
--   1. NEW invoker helper public.teka_editorial_manifest_rules(m jsonb): the effective policy of a
--      stored manifest. 'lessonRules' = the string 'teka-lesson-rules/2' -> rules/2; no
--      'lessonRules' key on a FICTIONAL fixture manifest -> rules/1 (the honest historical control:
--      every manifest written before this migration, and the test-only seeder's); anything else
--      (another value or type, explicit rules/1, a CANONICAL manifest without the key) FAILS CLOSED
--      (23514 package_revision_lesson_rules). Never an unknown silently read as 1 or 2.
--   2. NEW guard: BEFORE INSERT trigger package_revision_lesson_rules_guard on public.package_revision
--      (invoker trigger function teka_editorial_manifest_rules_guard): every new manifest has a
--      supported policy, and a CANONICAL revision requires teka-lesson-rules/2 (there is no genuine
--      historical canonical content). Existing rows are immutable (0012) and not re-read.
--   3. teka_editorial_technical_report(rev) (invoker, owner = the migrator, as in 0018): the policy
--      of the revision's own manifest selects the validator - rules/2: the five-argument helper of
--      0020; legacy rules/1: the frozen four-argument helper (so a recomputation on an old fixture
--      revision keeps its historical rule) - and the report states it ('lessonRules',
--      'lessonRulesSource' = 'manifest' | 'legacy_default'). Stored reports are never rewritten.
--   4. teka_editorial_import_revision (SECURITY DEFINER, owner teka_editor): validates every lesson
--      with the five-argument helper and teka-lesson-rules/2 (a constant: no caller or body chooses
--      the version) and writes 'lessonRules': 'teka-lesson-rules/2' into the manifest it builds.
--   5. teka_editorial_present (SECURITY DEFINER, owner teka_editor): the summary states
--      'lessonRules' / 'lessonRulesSource' of the exact stored manifest (legacy fallback explicit).
-- Every other byte of the three replaced bodies is the 0018 text (exact deltas in the Phase 3E
-- delivery and pinned by tests/unit/lesson-rules.test.ts). Unchanged: the canonical refusal of
-- create / import, every mode / capability / proof / lock / manifest / month / pin rule, the lesson
-- JSON schema and the sealed curriculum projection. No canonical activation (a later, distinct gate).
--
-- OWNERSHIP AND PRIVILEGES. The new helper, the trigger function and the technical report are
-- created / replaced by the migrator (their owner, like every 0018 invoker helper): no PUBLIC
-- EXECUTE; EXECUTE on the helper for teka_editor only (it already executes the technical report),
-- never teka_app; the trigger function is granted to nobody (as every 0018 guard). The two
-- definers keep their owner (teka_editor) and ACL (no PUBLIC EXECUTE; EXECUTE for teka_app only):
-- only their owner may replace them, so the migrator SET ROLEs to teka_editor (scripts/db/roles.ts:
-- INHERIT FALSE, SET TRUE) for these two statements, exactly as 0019 did; CREATE on schema public is
-- granted to teka_editor for them only and revoked before the self-check. No role, table, column,
-- other trigger, grant on a relation, new SECURITY DEFINER or bootstrap privilege. The self-check
-- below fails the whole migration otherwise.

CREATE FUNCTION public.teka_editorial_manifest_rules(m jsonb) RETURNS text
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF m IS NULL OR pg_catalog.jsonb_typeof(m) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'a package revision manifest states a supported lesson rules version' USING ERRCODE = '23514', CONSTRAINT = 'package_revision_lesson_rules';
  END IF;
  IF NOT (m ? 'lessonRules') THEN
    -- Legacy: every manifest written before 0021 (fictional fixtures only: canonical imports were refused).
    IF m->>'contentOrigin' = 'fictional_fixture' THEN
      RETURN 'teka-lesson-rules/1';
    END IF;
    RAISE EXCEPTION 'a canonical package revision manifest states teka-lesson-rules/2' USING ERRCODE = '23514', CONSTRAINT = 'package_revision_lesson_rules';
  END IF;
  IF pg_catalog.jsonb_typeof(m->'lessonRules') = 'string' AND m->>'lessonRules' = 'teka-lesson-rules/2' THEN
    RETURN 'teka-lesson-rules/2';
  END IF;
  RAISE EXCEPTION 'a package revision manifest states a supported lesson rules version' USING ERRCODE = '23514', CONSTRAINT = 'package_revision_lesson_rules';
END;
$$;
--> statement-breakpoint
COMMENT ON FUNCTION public.teka_editorial_manifest_rules(jsonb) IS
  'Effective lesson rules of a stored manifest: lessonRules = teka-lesson-rules/2, or no key on a fictional fixture manifest = teka-lesson-rules/1 (legacy); anything else fails closed (Phase 3E A2, migration 0021)';
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.teka_editorial_manifest_rules(jsonb) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.teka_editorial_manifest_rules(jsonb) TO teka_editor;
--> statement-breakpoint
COMMENT ON FUNCTION public.teka_editorial_lesson_issues(jsonb, text, text, date, text) IS
  'teka-lesson-rules/2 (TK-PED-ADD-0001 v1): the frozen 0018 rules with the consolidation-session observation priorities; called by the import and by the technical report of every revision whose manifest states teka-lesson-rules/2 (migration 0021)';
--> statement-breakpoint

-- The guard of every NEW package revision (BEFORE INSERT; the 0012 guard, which fires first by
-- name, has already bound manifest.contentOrigin to the row's content_origin).
CREATE FUNCTION public.teka_editorial_manifest_rules_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF public.teka_editorial_manifest_rules(NEW.manifest) IS DISTINCT FROM 'teka-lesson-rules/2' AND NEW.content_origin IS DISTINCT FROM 'fictional_fixture' THEN
    RAISE EXCEPTION 'a canonical package revision manifest states teka-lesson-rules/2' USING ERRCODE = '23514', CONSTRAINT = 'package_revision_lesson_rules';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.teka_editorial_manifest_rules_guard() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER package_revision_lesson_rules_guard BEFORE INSERT ON public.package_revision FOR EACH ROW EXECUTE FUNCTION public.teka_editorial_manifest_rules_guard();
--> statement-breakpoint

-- The technical gate, COMPUTED from the immutable revision (never declared by a client):
-- coverage of every eligible slot of the month per level from the sealed projection, every
-- lesson's structural rules under the policy of the revision's OWN manifest
-- (teka_editorial_manifest_rules), the stored hashes, and the assets (bindings = manifest, media
-- bytes re-hashed, illustrations bound).
CREATE OR REPLACE FUNCTION public.teka_editorial_technical_report(rev uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  pr record;
  expected jsonb;
  present jsonb;
  missing jsonb;
  lesson_issues jsonb;
  hash_issues jsonb;
  asset_issues jsonb;
  rules text;
BEGIN
  SELECT r.id, r.package_id, r.manifest, r.manifest_sha256, r.curriculum_revision_id, p.month, p.levels
    INTO pr FROM public.package_revision r JOIN public.monthly_package p ON p.id = r.package_id WHERE r.id = rev;
  rules := public.teka_editorial_manifest_rules(pr.manifest);
  SELECT coalesce(pg_catalog.jsonb_object_agg(x.level, x.n), '{}'::jsonb) INTO expected
    FROM (SELECT s.level, count(*) AS n FROM public.lesson_slot s
           WHERE s.curriculum_revision_id = pr.curriculum_revision_id AND s.month = pr.month AND s.level = ANY (pr.levels) GROUP BY s.level) x;
  SELECT coalesce(pg_catalog.jsonb_object_agg(x.level, x.n), '{}'::jsonb) INTO present
    FROM (SELECT l.level, count(*) AS n FROM public.lesson_revision l WHERE l.package_revision_id = rev GROUP BY l.level) x;
  SELECT coalesce(pg_catalog.jsonb_agg(s.level || ':' || s.date::text ORDER BY s.level, s.date), '[]'::jsonb) INTO missing
    FROM public.lesson_slot s
   WHERE s.curriculum_revision_id = pr.curriculum_revision_id AND s.month = pr.month AND s.level = ANY (pr.levels)
     AND NOT EXISTS (SELECT 1 FROM public.lesson_revision l WHERE l.package_revision_id = rev AND l.level = s.level AND l.lesson_date = s.date);
  SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('lesson', x.k, 'issues', pg_catalog.to_jsonb(x.issues)) ORDER BY x.k), '[]'::jsonb) INTO lesson_issues
    FROM (SELECT l.level || ':' || l.lesson_date::text AS k,
                 CASE WHEN rules = 'teka-lesson-rules/2' THEN public.teka_editorial_lesson_issues(l.content, l.curriculum_revision_id, l.level, l.lesson_date, rules)
                      ELSE public.teka_editorial_lesson_issues(l.content, l.curriculum_revision_id, l.level, l.lesson_date) END AS issues
            FROM public.lesson_revision l WHERE l.package_revision_id = rev) x
   WHERE cardinality(x.issues) > 0;
  SELECT coalesce(pg_catalog.jsonb_agg(x.k ORDER BY x.k), '[]'::jsonb) INTO hash_issues
    FROM (SELECT 'lesson:' || l.level || ':' || l.lesson_date::text AS k FROM public.lesson_revision l
           WHERE l.package_revision_id = rev AND l.content_sha256 <> public.teka_jsonb_sha256(l.content)
          UNION ALL
          SELECT 'manifest' WHERE pr.manifest_sha256 <> public.teka_jsonb_sha256(pr.manifest)) x;
  SELECT coalesce(pg_catalog.jsonb_agg(x.k ORDER BY x.k), '[]'::jsonb) INTO asset_issues
    FROM (SELECT 'media:' || m.sha256 AS k FROM public.editorial_revision_asset a JOIN public.editorial_media m ON m.sha256 = a.media_sha256
           WHERE a.package_revision_id = rev AND m.sha256 <> pg_catalog.encode(pg_catalog.sha256(m.bytes), 'hex')
          UNION ALL
          SELECT 'illustration:' || l.level || ':' || l.lesson_date::text || ':' || (i->>'mediaSha256')
            FROM public.lesson_revision l, pg_catalog.jsonb_array_elements(coalesce(l.content->'illustrations', '[]'::jsonb)) i
           WHERE l.package_revision_id = rev
             AND NOT EXISTS (SELECT 1 FROM public.editorial_revision_asset a WHERE a.package_revision_id = rev AND a.media_sha256 = i->>'mediaSha256')) x;
  RETURN pg_catalog.jsonb_build_object(
    'schema', 'teka-technical-gate/1',
    'packageId', pr.package_id,
    'manifestSha256', pr.manifest_sha256,
    'curriculumRevisionId', pr.curriculum_revision_id,
    'month', pr.month,
    'levels', pg_catalog.to_jsonb(pr.levels),
    'lessonRules', rules,
    'lessonRulesSource', CASE WHEN pr.manifest ? 'lessonRules' THEN 'manifest' ELSE 'legacy_default' END,
    'expectedPerLevel', expected,
    'presentPerLevel', present,
    'missing', missing,
    'lessonIssues', lesson_issues,
    'hashIssues', hash_issues,
    'assetIssues', asset_issues,
    'pass', pg_catalog.jsonb_array_length(missing) = 0 AND pg_catalog.jsonb_array_length(lesson_issues) = 0
            AND pg_catalog.jsonb_array_length(hash_issues) = 0 AND pg_catalog.jsonb_array_length(asset_issues) = 0
            AND expected = present);
END;
$$;
--> statement-breakpoint

GRANT CREATE ON SCHEMA public TO teka_editor;
--> statement-breakpoint
SET LOCAL ROLE teka_editor;
--> statement-breakpoint
-- Import ONE new immutable revision of a package (pedagogical admin): strict, bounded input;
-- the server decides the origin; the expected latest revision number guards against stale
-- supersession (a newer revision immediately stops NEW starts of an older published one: the
-- UI warns before, D3); assets re-hashed and header-checked; the manifest built by SQL; the
-- technical gate computed and recorded.
CREATE OR REPLACE FUNCTION public.teka_editorial_import_revision(p_package_id text, p_expected_latest integer, p_lessons jsonb, p_assets jsonb) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  a record;
  pkg record;
  origin text;
  latest integer;
  rev_no integer;
  x jsonb;
  l jsonb;
  act jsonb;
  link jsonb;
  b bytea;
  dims integer[];
  agg bigint := 0;
  media_set text[] := ARRAY[]::text[];
  desc_sha text;
  desc_shas text[] := ARRAY[]::text[];
  assets_m jsonb := '[]'::jsonb;
  lessons_m jsonb := '[]'::jsonb;
  manifest jsonb;
  sha text;
  pr_id uuid;
  lr_id uuid;
  report jsonb;
  declaration text;
  rules constant text := 'teka-lesson-rules/2';
BEGIN
  PERFORM public.teka_editorial_lock_actor(false);
  IF p_package_id IS NULL OR p_package_id !~ '^TK-PKG-[0-9]{4}-(0[1-9]|1[0-2])(-[A-Z0-9]+)*$' THEN
    PERFORM public.teka_editorial_refuse('editorial_invalid_request');
  END IF;
  PERFORM public.teka_editorial_lock_key('package:' || p_package_id);
  -- Another package importing the same bytes is waited for HERE, before the fresh clock: the
  -- actor's session lifetime is judged after that wait, and no later statement waits again.
  PERFORM public.teka_editorial_lock_media(p_assets);
  SELECT * INTO a FROM public.teka_editorial_actor(ARRAY['pedagogical_admin'], false);
  origin := CASE WHEN public.teka_is_disposable_database() THEN 'fictional_fixture' ELSE 'canonical' END;
  IF origin = 'canonical' THEN
    PERFORM public.teka_editorial_refuse('editorial_canonical_import_refused');
  END IF;
  SELECT p.id, p.academic_year_id, p.curriculum_revision_id, p.month, p.levels, p.content_origin INTO pkg FROM public.monthly_package p WHERE p.id = p_package_id;
  IF NOT FOUND OR pkg.content_origin <> origin THEN
    PERFORM public.teka_editorial_refuse('editorial_not_found');
  END IF;
  IF NOT public.teka_editorial_previous_month_accepted(origin, pkg.academic_year_id, pkg.curriculum_revision_id, pkg.month, pkg.levels) THEN
    PERFORM public.teka_editorial_refuse('editorial_month_not_started');
  END IF;
  SELECT coalesce(max(r.revision_no), 0) INTO latest FROM public.package_revision r WHERE r.package_id = p_package_id;
  IF p_expected_latest IS DISTINCT FROM latest THEN
    PERFORM public.teka_editorial_refuse('editorial_revision_not_latest');
  END IF;
  rev_no := latest + 1;
  IF pg_catalog.jsonb_typeof(p_lessons) IS DISTINCT FROM 'array' OR pg_catalog.jsonb_array_length(p_lessons) NOT BETWEEN 1 AND 64
     OR pg_catalog.jsonb_typeof(p_assets) IS DISTINCT FROM 'array' OR pg_catalog.jsonb_array_length(p_assets) > 8 THEN
    PERFORM public.teka_editorial_refuse('editorial_import_invalid');
  END IF;
  -- Assets first: <= 8, <= 512 KiB each, <= 2 MiB together, the hash of the ACTUAL bytes, a
  -- well-formed single-frame header of the declared type and size; FICTIF labels for fixtures.
  FOR x IN SELECT e FROM pg_catalog.jsonb_array_elements(p_assets) e LOOP
    IF (CASE WHEN pg_catalog.jsonb_typeof(x) = 'object'
            THEN (SELECT pg_catalog.array_agg(k ORDER BY k) FROM pg_catalog.jsonb_object_keys(x) k)
                 IS DISTINCT FROM ARRAY['altFr', 'bytesBase64', 'height', 'licence', 'mediaSha256', 'mediaType', 'provenanceKind', 'provenanceReference', 'width']
            ELSE true END)
       OR coalesce(x->>'bytesBase64', '') !~ '^[A-Za-z0-9+/]+={0,2}$' OR pg_catalog.length(x->>'bytesBase64') > 700000
       OR coalesce(x->>'width', '') !~ '^[0-9]{1,4}$' OR coalesce(x->>'height', '') !~ '^[0-9]{1,4}$'
       OR coalesce(x->>'mediaType', '') NOT IN ('image/png', 'image/jpeg', 'image/webp')
       OR pg_catalog.jsonb_typeof(x->'altFr') IS DISTINCT FROM 'string' OR pg_catalog.jsonb_typeof(x->'provenanceReference') IS DISTINCT FROM 'string'
       OR coalesce(x->>'provenanceKind', '') NOT IN ('codex_generated', 'licensed')
       OR pg_catalog.jsonb_typeof(x->'licence') NOT IN ('string', 'null') THEN
      PERFORM public.teka_editorial_refuse('editorial_asset_invalid');
    END IF;
    b := pg_catalog.decode(x->>'bytesBase64', 'base64');
    agg := agg + pg_catalog.octet_length(b);
    IF pg_catalog.octet_length(b) > 524288 OR agg > 2097152 THEN
      PERFORM public.teka_editorial_refuse('editorial_asset_too_large');
    END IF;
    IF pg_catalog.encode(pg_catalog.sha256(b), 'hex') IS DISTINCT FROM x->>'mediaSha256' OR (x->>'mediaSha256') = ANY (media_set) THEN
      PERFORM public.teka_editorial_refuse('editorial_asset_invalid');
    END IF;
    dims := public.teka_editorial_raster_dims(b, x->>'mediaType');
    IF dims IS NULL OR dims[1] <> (x->>'width')::integer OR dims[2] <> (x->>'height')::integer
       OR dims[1] > 2048 OR dims[2] > 2048 OR dims[1]::bigint * dims[2] > 4194304 THEN
      PERFORM public.teka_editorial_refuse('editorial_asset_invalid');
    END IF;
    media_set := media_set || (x->>'mediaSha256');
    -- Its media key is held (teka_editorial_lock_media): this conflict never waits.
    INSERT INTO public.editorial_media (sha256, media_type, byte_size, width, height, bytes)
    VALUES (x->>'mediaSha256', x->>'mediaType', pg_catalog.octet_length(b), dims[1], dims[2], b)
    ON CONFLICT (sha256) DO NOTHING;
    IF NOT EXISTS (SELECT 1 FROM public.editorial_media m WHERE m.sha256 = x->>'mediaSha256' AND m.media_type = x->>'mediaType') THEN
      PERFORM public.teka_editorial_refuse('editorial_asset_invalid');
    END IF;
    IF origin = 'fictional_fixture' AND ((x->>'altFr') !~ '^\[FICTIF\] ' OR (x->>'provenanceReference') !~ '^\[FICTIF\] ') THEN
      PERFORM public.teka_editorial_refuse('editorial_fixture_label_required');
    END IF;
    IF pg_catalog.char_length(pg_catalog.btrim(x->>'altFr')) NOT BETWEEN 1 AND 300 OR pg_catalog.char_length(pg_catalog.btrim(x->>'provenanceReference')) NOT BETWEEN 1 AND 300
       OR ((x->>'provenanceKind') = 'licensed') <> (x->>'licence' IS NOT NULL)
       OR (x->>'licence' IS NOT NULL AND pg_catalog.char_length(pg_catalog.btrim(x->>'licence')) NOT BETWEEN 1 AND 300) THEN
      PERFORM public.teka_editorial_refuse('editorial_asset_invalid');
    END IF;
    desc_sha := public.teka_jsonb_sha256(public.teka_editorial_descriptor_doc(x->>'mediaSha256', x->>'mediaType', origin, x->>'altFr', x->>'provenanceKind',
                                                                             x->>'provenanceReference', x->>'licence'));
    INSERT INTO public.editorial_asset_descriptor (media_sha256, media_type, content_origin, alt_fr, provenance_kind, provenance_reference, licence, descriptor_sha256, created_by_user_id)
    VALUES (x->>'mediaSha256', x->>'mediaType', origin, x->>'altFr', x->>'provenanceKind', x->>'provenanceReference', x->>'licence', desc_sha, a.a_user)
    ON CONFLICT (descriptor_sha256) DO NOTHING;
    desc_shas := desc_shas || desc_sha;
    assets_m := assets_m || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('descriptorSha256', desc_sha, 'mediaSha256', x->>'mediaSha256'));
  END LOOP;
  -- Lessons: of this package's month and levels, an eligible slot of its sealed projection,
  -- the server's origin and year, every structural rule, illustrations among these assets.
  FOR l IN SELECT e FROM pg_catalog.jsonb_array_elements(p_lessons) e LOOP
    IF pg_catalog.jsonb_typeof(l) IS DISTINCT FROM 'object' OR NOT coalesce(l->>'level', '') = ANY (pkg.levels)
       OR coalesce(l->>'date', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR pg_catalog.substr(l->>'date', 1, 7) <> pkg.month
       OR l->>'contentOrigin' IS DISTINCT FROM origin OR l->>'academicYear' IS DISTINCT FROM pkg.academic_year_id THEN
      PERFORM public.teka_editorial_refuse('editorial_import_invalid');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.lesson_slot s WHERE s.curriculum_revision_id = pkg.curriculum_revision_id AND s.level = l->>'level' AND s.date::text = l->>'date') THEN
      PERFORM public.teka_editorial_refuse('editorial_import_invalid');
    END IF;
    IF cardinality(public.teka_editorial_lesson_issues(l, pkg.curriculum_revision_id, l->>'level', (l->>'date')::date, rules)) > 0
       OR EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(coalesce(l->'illustrations', '[]'::jsonb)) i WHERE NOT (i->>'mediaSha256') = ANY (media_set)) THEN
      PERFORM public.teka_editorial_refuse('editorial_import_invalid');
    END IF;
    lessons_m := lessons_m || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('level', l->>'level', 'date', l->>'date', 'contentSha256', public.teka_jsonb_sha256(l)));
  END LOOP;
  IF (SELECT count(*) FROM pg_catalog.jsonb_array_elements(lessons_m)) <> (SELECT count(DISTINCT (e->>'level', e->>'date')) FROM pg_catalog.jsonb_array_elements(lessons_m) e) THEN
    PERFORM public.teka_editorial_refuse('editorial_import_invalid');
  END IF;
  manifest := pg_catalog.jsonb_build_object(
    'packageId', p_package_id, 'revisionNo', rev_no, 'contentOrigin', origin, 'curriculumRevisionId', pkg.curriculum_revision_id,
    'month', pkg.month, 'levels', pg_catalog.to_jsonb(pkg.levels), 'lessonRules', rules,
    'lessons', (SELECT pg_catalog.jsonb_agg(e ORDER BY e->>'level', e->>'date') FROM pg_catalog.jsonb_array_elements(lessons_m) e),
    'assets', (SELECT coalesce(pg_catalog.jsonb_agg(e ORDER BY e->>'descriptorSha256'), '[]'::jsonb) FROM pg_catalog.jsonb_array_elements(assets_m) e));
  sha := public.teka_jsonb_sha256(manifest);
  INSERT INTO public.package_revision (package_id, content_origin, curriculum_revision_id, academic_year_id, revision_no, manifest, manifest_sha256)
  VALUES (p_package_id, origin, pkg.curriculum_revision_id, pkg.academic_year_id, rev_no, manifest, sha)
  RETURNING id INTO pr_id;
  INSERT INTO public.editorial_revision_asset (package_revision_id, descriptor_id, descriptor_sha256, media_sha256)
  SELECT pr_id, d.id, d.descriptor_sha256, d.media_sha256 FROM public.editorial_asset_descriptor d WHERE d.descriptor_sha256 = ANY (desc_shas);
  FOR l IN SELECT e FROM pg_catalog.jsonb_array_elements(p_lessons) e ORDER BY e->>'level', e->>'date' LOOP
    INSERT INTO public.lesson_revision (package_revision_id, package_id, content_origin, curriculum_revision_id, academic_year_id, level, lesson_date, content, content_sha256, activity_count)
    VALUES (pr_id, p_package_id, origin, pkg.curriculum_revision_id, pkg.academic_year_id, l->>'level', (l->>'date')::date, l, public.teka_jsonb_sha256(l),
            pg_catalog.jsonb_array_length(l->'activities'))
    RETURNING id INTO lr_id;
    FOR act IN SELECT e FROM pg_catalog.jsonb_array_elements(l->'activities') e LOOP
      INSERT INTO public.lesson_activity (lesson_revision_id, activity_index, kind, optional, minutes)
      VALUES (lr_id, (act->>'index')::smallint, act->>'kind', (act->>'optional')::boolean, (act->>'minutes')::smallint);
      FOR link IN SELECT e FROM pg_catalog.jsonb_array_elements(act->'competencies') e LOOP
        INSERT INTO public.lesson_activity_competency (lesson_revision_id, activity_index, curriculum_revision_id, level, lesson_date, tag_kind, competency_id)
        VALUES (lr_id, (act->>'index')::smallint, pkg.curriculum_revision_id, l->>'level', (l->>'date')::date, link->>'tagKind', link->>'competencyId');
      END LOOP;
    END LOOP;
  END LOOP;
  INSERT INTO public.editorial_workflow_event (package_revision_id, from_state, to_state, manifest_sha256, actor_user_id, actor_role)
  VALUES (pr_id, NULL, 'draft', sha, a.a_user, a.a_role);
  report := public.teka_editorial_technical_report(pr_id);
  declaration := CASE WHEN origin = 'fictional_fixture' THEN '[FICTIF] ' ELSE '' END
    || 'Rapport technique calculé par la base de données (schéma, couverture, empreintes, médias) ; ce n’est pas une validation pédagogique.';
  INSERT INTO public.editorial_qa_gate (package_revision_id, manifest_sha256, gate, outcome, method, evidence_sha256, evidence_reference, declaration, report, actor_user_id, actor_role)
  VALUES (pr_id, sha, 'technical', CASE WHEN report->>'pass' = 'true' THEN 'pass' ELSE 'fail' END, 'computed', public.teka_jsonb_sha256(report),
          'computed:teka_editorial_technical_report/1', declaration, report, a.a_user, a.a_role);
  RETURN pg_catalog.jsonb_build_object('packageId', p_package_id, 'packageRevisionId', pr_id, 'revisionNo', rev_no, 'manifestSha256', sha,
                                       'contentOrigin', origin, 'lessonCount', pg_catalog.jsonb_array_length(lessons_m),
                                       'assetCount', pg_catalog.jsonb_array_length(assets_m), 'technicalGate', report->>'pass' = 'true',
                                       'supersededRevisionNo', CASE WHEN latest > 0 THEN latest END);
END;
$$;
--> statement-breakpoint
-- The decision view (editorial owner): the server computes and stores WHAT is shown, bound to
-- the exact manifest, the owner and the session; the decision must cite it. The findings shown
-- are the revision's LINEAGE (earlier revisions' findings and their resolutions included), and
-- the summary carries the digest of the whole review evidence (gates, lineage findings,
-- resolutions) that the decision re-computes, and the lesson rules of the exact stored manifest.
CREATE OR REPLACE FUNCTION public.teka_editorial_present(p_rev uuid, p_sha text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  a record;
  t record;
  pkg text;
  evidence jsonb;
  summary jsonb;
  pid uuid;
  rules text;
BEGIN
  PERFORM public.teka_editorial_lock_actor(false);
  SELECT r.package_id INTO pkg FROM public.package_revision r WHERE r.id = p_rev;
  IF NOT FOUND THEN
    PERFORM public.teka_editorial_refuse('editorial_not_found');
  END IF;
  PERFORM public.teka_editorial_lock_key('package:' || pkg);
  SELECT * INTO a FROM public.teka_editorial_actor(ARRAY['editorial_owner'], false);
  SELECT * INTO t FROM public.teka_editorial_target(p_rev, p_sha, true);
  IF t.t_state IS DISTINCT FROM 'ready_for_owner' THEN
    PERFORM public.teka_editorial_refuse('editorial_state_conflict');
  END IF;
  evidence := public.teka_editorial_review_evidence(p_rev);
  rules := public.teka_editorial_manifest_rules(t.t_manifest);
  summary := pg_catalog.jsonb_build_object(
    'schema', 'teka-presentation/1',
    'packageId', t.t_package, 'packageRevisionId', p_rev, 'revisionNo', t.t_revision_no, 'month', t.t_month, 'levels', pg_catalog.to_jsonb(t.t_levels),
    'contentOrigin', t.t_origin, 'fixture', t.t_origin = 'fictional_fixture', 'manifestSha256', t.t_sha,
    'lessonRules', rules, 'lessonRulesSource', CASE WHEN t.t_manifest ? 'lessonRules' THEN 'manifest' ELSE 'legacy_default' END,
    'datesPerLevel', (SELECT coalesce(pg_catalog.jsonb_object_agg(x.level, x.dates), '{}'::jsonb)
                        FROM (SELECT l.level, pg_catalog.jsonb_agg(l.lesson_date::text ORDER BY l.lesson_date) AS dates
                                FROM public.lesson_revision l WHERE l.package_revision_id = p_rev GROUP BY l.level) x),
    'lessonCount', (SELECT count(*) FROM public.lesson_revision l WHERE l.package_revision_id = p_rev),
    'gates', (SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('gate', q.gate, 'outcome', q.outcome, 'method', q.method, 'evidenceSha256', q.evidence_sha256,
                                                                                  'evidenceReference', q.evidence_reference, 'actorRole', q.actor_role) ORDER BY q.gate), '[]'::jsonb)
                FROM (SELECT DISTINCT ON (g.gate) g.* FROM public.editorial_qa_gate g WHERE g.package_revision_id = p_rev ORDER BY g.gate, g.id DESC) q),
    'findings', (SELECT pg_catalog.jsonb_build_object('total', count(*), 'open', count(*) FILTER (WHERE l.is_open),
                          'openBlocking', count(*) FILTER (WHERE l.severity = 'blocking' AND l.is_open),
                          'fromEarlierRevisions', count(*) FILTER (WHERE l.finding_revision_id <> p_rev))
                   FROM public.teka_editorial_lineage_findings(p_rev) l),
    'lineageFindings', evidence->'findings',
    'reviewEvidenceSha256', public.teka_jsonb_sha256(evidence),
    'assets', (SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('mediaSha256', d.media_sha256, 'descriptorSha256', d.descriptor_sha256, 'altFr', d.alt_fr,
                                                                                   'provenanceKind', d.provenance_kind, 'provenanceReference', d.provenance_reference, 'licence', d.licence)
                                                   ORDER BY d.descriptor_sha256), '[]'::jsonb)
                 FROM public.editorial_revision_asset ra JOIN public.editorial_asset_descriptor d ON d.id = ra.descriptor_id WHERE ra.package_revision_id = p_rev),
    'presentedAt', a.a_now);
  INSERT INTO public.editorial_presentation (package_revision_id, manifest_sha256, presented_to_user_id, session_id, summary, summary_sha256)
  VALUES (p_rev, t.t_sha, a.a_user, a.a_session, summary, public.teka_jsonb_sha256(summary))
  RETURNING id INTO pid;
  RETURN summary || pg_catalog.jsonb_build_object('presentationId', pid, 'summarySha256', public.teka_jsonb_sha256(summary));
END;
$$;
--> statement-breakpoint
RESET ROLE;
--> statement-breakpoint
REVOKE CREATE ON SCHEMA public FROM teka_editor;
--> statement-breakpoint

-- Self-check (as the migrator again): the replaced functions, the new helper, the guard and the
-- 0018 inventory are exactly as reviewed.
DO $$
DECLARE
  imp oid := 'public.teka_editorial_import_revision(text, integer, jsonb, jsonb)'::pg_catalog.regprocedure::oid;
  pre oid := 'public.teka_editorial_present(uuid, text)'::pg_catalog.regprocedure::oid;
  rep oid := 'public.teka_editorial_technical_report(uuid)'::pg_catalog.regprocedure::oid;
  mr oid := 'public.teka_editorial_manifest_rules(jsonb)'::pg_catalog.regprocedure::oid;
  gd oid := 'public.teka_editorial_manifest_rules_guard()'::pg_catalog.regprocedure::oid;
  v1 oid := 'public.teka_editorial_lesson_issues(jsonb, text, text, date)'::pg_catalog.regprocedure::oid;
  v2 oid := 'public.teka_editorial_lesson_issues(jsonb, text, text, date, text)'::pg_catalog.regprocedure::oid;
  helper_owner oid;
  bad int;
BEGIN
  IF current_user <> session_user THEN
    RAISE EXCEPTION 'the migration must end the replacement as the session role';
  END IF;
  IF pg_catalog.has_schema_privilege('teka_editor', 'public', 'CREATE') OR pg_catalog.has_schema_privilege('teka_authz', 'public', 'CREATE') THEN
    RAISE EXCEPTION 'teka_editor / teka_authz must not keep CREATE on schema public';
  END IF;
  -- The two replaced definers: owner teka_editor, SECURITY DEFINER, VOLATILE, jsonb, pinned search_path, EXECUTE for teka_app only.
  SELECT count(*) INTO bad FROM pg_catalog.pg_proc p
   WHERE p.oid IN (imp, pre) AND pg_catalog.pg_get_userbyid(p.proowner) = 'teka_editor' AND p.prosecdef AND p.provolatile = 'v'
     AND p.prorettype = 'pg_catalog.jsonb'::pg_catalog.regtype AND p.proconfig = ARRAY['search_path=pg_catalog, pg_temp']
     AND NOT pg_catalog.has_function_privilege('public', p.oid, 'EXECUTE') AND pg_catalog.has_function_privilege('teka_app', p.oid, 'EXECUTE');
  IF bad <> 2 THEN
    RAISE EXCEPTION 'replaced editorial definer check failed';
  END IF;
  -- The import validates with the constant teka-lesson-rules/2 (one helper call: the five-argument one) and states it in the manifest.
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc p WHERE p.oid = imp
                   AND pg_catalog.strpos(p.prosrc, 'rules constant text := ''teka-lesson-rules/2'';') > 0
                   AND pg_catalog.strpos(p.prosrc, 'public.teka_editorial_lesson_issues(l, pkg.curriculum_revision_id, l->>''level'', (l->>''date'')::date, rules)') > 0
                   AND pg_catalog.strpos(p.prosrc, '''lessonRules'', rules,') > 0
                   AND (pg_catalog.length(p.prosrc) - pg_catalog.length(pg_catalog.replace(p.prosrc, 'teka_editorial_lesson_issues(', ''))) = pg_catalog.length('teka_editorial_lesson_issues(')) THEN
    RAISE EXCEPTION 'teka_editorial_import_revision lesson rules check failed';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc p WHERE p.oid = pre
                   AND pg_catalog.strpos(p.prosrc, 'rules := public.teka_editorial_manifest_rules(t.t_manifest);') > 0
                   AND pg_catalog.strpos(p.prosrc, '''lessonRules'', rules,') > 0) THEN
    RAISE EXCEPTION 'teka_editorial_present lesson rules check failed';
  END IF;
  -- The invoker helpers (technical report, manifest rules, both lesson-issue overloads): owned by
  -- the same migrator, STABLE, pinned search_path, EXECUTE for teka_editor, never teka_app or PUBLIC.
  SELECT p.proowner INTO helper_owner FROM pg_catalog.pg_proc p WHERE p.oid = v1;
  SELECT count(*) INTO bad FROM pg_catalog.pg_proc p
   WHERE p.oid IN (rep, mr, v1, v2) AND p.proowner = helper_owner AND NOT p.prosecdef AND p.provolatile = 's'
     AND p.proconfig = ARRAY['search_path=pg_catalog, pg_temp']
     AND pg_catalog.has_function_privilege('teka_editor', p.oid, 'EXECUTE')
     AND NOT pg_catalog.has_function_privilege('teka_app', p.oid, 'EXECUTE') AND NOT pg_catalog.has_function_privilege('public', p.oid, 'EXECUTE');
  IF bad <> 4 THEN
    RAISE EXCEPTION 'editorial invoker helper check failed';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc p WHERE p.oid = rep
                   AND pg_catalog.strpos(p.prosrc, 'rules := public.teka_editorial_manifest_rules(pr.manifest);') > 0
                   AND pg_catalog.strpos(p.prosrc, 'l.lesson_date, rules)') > 0
                   AND pg_catalog.strpos(p.prosrc, '''lessonRules'', rules,') > 0) THEN
    RAISE EXCEPTION 'teka_editorial_technical_report lesson rules check failed';
  END IF;
  -- The guard: an invoker trigger function of the same owner, granted to nobody, fired BEFORE INSERT FOR EACH ROW on package_revision.
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc p WHERE p.oid = gd AND p.proowner = helper_owner AND NOT p.prosecdef
                   AND p.prorettype = 'pg_catalog.trigger'::pg_catalog.regtype AND p.proconfig = ARRAY['search_path=pg_catalog, pg_temp']
                   AND NOT pg_catalog.has_function_privilege('public', p.oid, 'EXECUTE')
                   AND NOT pg_catalog.has_function_privilege('teka_app', p.oid, 'EXECUTE')
                   AND NOT pg_catalog.has_function_privilege('teka_editor', p.oid, 'EXECUTE'))
     OR (SELECT count(*) FROM pg_catalog.pg_trigger g
          WHERE g.tgrelid = 'public.package_revision'::pg_catalog.regclass AND NOT g.tgisinternal AND g.tgfoid = gd) <> 1
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_trigger g
                     WHERE g.tgrelid = 'public.package_revision'::pg_catalog.regclass AND g.tgname = 'package_revision_lesson_rules_guard'
                       AND g.tgfoid = gd AND g.tgtype = 7 AND g.tgenabled = 'O' AND NOT g.tgisinternal) THEN
    RAISE EXCEPTION 'package_revision_lesson_rules_guard check failed';
  END IF;
  -- One signature each; the two lesson-issue overloads only.
  SELECT count(*) INTO bad FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.proname IN ('teka_editorial_import_revision', 'teka_editorial_present', 'teka_editorial_technical_report',
                                                'teka_editorial_manifest_rules', 'teka_editorial_manifest_rules_guard');
  IF bad <> 5 THEN
    RAISE EXCEPTION 'replaced / new function signature inventory check failed (% function(s))', bad;
  END IF;
  SELECT count(*) INTO bad FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.proname = 'teka_editorial_lesson_issues';
  IF bad <> 2 THEN
    RAISE EXCEPTION 'teka_editorial_lesson_issues overload inventory check failed (% function(s))', bad;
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
