-- Phase 07-D.1 (TD-33): the schema catalog the rehearsal compares (run.sh catalog_snapshot, operator.sh b2_catalog). One JSON
-- document. Scope: the Teka schemas (public, teka_v2, teka_v2_pilot, teka_v2_release, teka_superadmin; a later migration that
-- adds a schema adds it to `ns` below and to catalog.py SCHEMAS), the schema list itself, every default ACL, the journal.
-- Full definitions (not digests) so a difference is readable; catalog.py compares them EXACTLY except for the rewrites in its
-- explicit allow-list (dump + restore deparse differences, each justified there). Run with psql -X -q -t -A as a superuser.
-- ACL items are SORTED (a dump + restore may reorder them) and a NULL ACL is read as its explicit default (acldefault):
-- pg_dump drops an explicit ACL equal to the default and the restored copy then holds NULL. Both are representation only.
with ns as (select oid, nspname from pg_namespace where nspname in ('public', 'teka_v2', 'teka_v2_pilot', 'teka_v2_release', 'teka_superadmin'))
select json_build_object(
  'version', 2,
  'schemas', (select coalesce(json_agg(json_build_object('n', n.nspname, 'o', pg_get_userbyid(n.nspowner),
      'acl', (select coalesce(string_agg(i::text, ',' order by i::text), '') from unnest(coalesce(n.nspacl, acldefault('n', n.nspowner))) i)) order by n.nspname), '[]')
    from pg_namespace n where n.nspname !~ '^pg_' and n.nspname <> 'information_schema'),
  'extensions', (select coalesce(json_agg(json_build_object('n', e.extname, 'v', e.extversion, 's', e.extnamespace::regnamespace::text) order by e.extname), '[]')
    from pg_extension e),
  'functions', (select coalesce(json_agg(json_build_object('sig', p.oid::regprocedure::text, 'd', md5(pg_get_functiondef(p.oid)), 'o', pg_get_userbyid(p.proowner),
      'sd', p.prosecdef, 'cfg', coalesce(array_to_string(p.proconfig, ','), ''),
      'acl', (select coalesce(string_agg(i::text, ',' order by i::text), '') from unnest(coalesce(p.proacl, acldefault('f', p.proowner))) i),
      'c', md5(coalesce(obj_description(p.oid, 'pg_proc'), ''))) order by p.oid::regprocedure::text), '[]')
    from pg_proc p join ns on ns.oid = p.pronamespace where p.prokind in ('f', 'p', 'a', 'w')),
  'relations', (select coalesce(json_agg(json_build_object('n', c.oid::regclass::text, 'k', c.relkind, 'o', pg_get_userbyid(c.relowner), 'rls', c.relrowsecurity, 'force', c.relforcerowsecurity,
      'p', c.relpersistence, 'opt', coalesce(array_to_string(c.reloptions, ','), ''),
      'acl', (select coalesce(string_agg(i::text, ',' order by i::text), '') from unnest(coalesce(c.relacl, acldefault((case when c.relkind = 'S' then 's' else 'r' end)::"char", c.relowner))) i),
      'c', md5(coalesce(obj_description(c.oid, 'pg_class'), ''))) order by c.oid::regclass::text), '[]')
    from pg_class c join ns on ns.oid = c.relnamespace),
  -- Every column of every relation: type, NOT NULL, identity, generated, collation, column ACL, DEFAULT expression (adbin).
  'columns', (select coalesce(json_agg(json_build_object('t', a.attrelid::regclass::text, 'n', a.attname, 'ty', format_type(a.atttypid, a.atttypmod),
      'nn', a.attnotnull, 'id', a.attidentity, 'gen', a.attgenerated,
      'coll', case when a.attcollation <> 0 and a.attcollation <> (select typcollation from pg_type where oid = a.atttypid) then a.attcollation::regcollation::text else '' end,
      'acl', (select coalesce(string_agg(i::text, ',' order by i::text), '') from unnest(a.attacl) i),
      'def', coalesce(pg_get_expr(ad.adbin, ad.adrelid), '')) order by a.attrelid::regclass::text, a.attnum), '[]')
    from pg_attribute a join pg_class c on c.oid = a.attrelid join ns on ns.oid = c.relnamespace
    left join pg_attrdef ad on ad.adrelid = a.attrelid and ad.adnum = a.attnum
    where a.attnum > 0 and not a.attisdropped),
  -- Table constraints with their FULL definition (CHECK expressions included), and domain constraints.
  'constraints', (select coalesce(json_agg(json_build_object('t', coalesce(nullif(con.conrelid, 0)::regclass::text, ''), 'ty', coalesce(nullif(con.contypid, 0)::regtype::text, ''), 'n', con.conname, 'k', con.contype,
      'v', con.convalidated, 'd', pg_get_constraintdef(con.oid)) order by coalesce(nullif(con.conrelid, 0)::regclass::text, ''), coalesce(nullif(con.contypid, 0)::regtype::text, ''), con.conname), '[]')
    from pg_constraint con join ns on ns.oid = con.connamespace),
  'indexes', (select coalesce(json_agg(json_build_object('n', i.indexrelid::regclass::text, 't', i.indrelid::regclass::text, 'valid', i.indisvalid,
      'd', pg_get_indexdef(i.indexrelid)) order by i.indexrelid::regclass::text), '[]')
    from pg_index i join pg_class c on c.oid = i.indexrelid join ns on ns.oid = c.relnamespace),
  'views', (select coalesce(json_agg(json_build_object('n', c.oid::regclass::text, 'k', c.relkind, 'd', pg_get_viewdef(c.oid)) order by c.oid::regclass::text), '[]')
    from pg_class c join ns on ns.oid = c.relnamespace where c.relkind in ('v', 'm')),
  -- Sequence parameters and ownership (not their current value: that is data, and the fingerprints cover the rows).
  'sequences', (select coalesce(json_agg(json_build_object('n', s.seqrelid::regclass::text, 'ty', format_type(s.seqtypid, null), 'start', s.seqstart::text,
      'inc', s.seqincrement::text, 'max', s.seqmax::text, 'min', s.seqmin::text, 'cache', s.seqcache::text, 'cycle', s.seqcycle,
      'owned', coalesce((select d.deptype::text || ':' || d.refobjid::regclass::text || '.' || (select attname from pg_attribute where attrelid = d.refobjid and attnum = d.refobjsubid)
                         from pg_depend d where d.classid = 'pg_class'::regclass and d.objid = s.seqrelid and d.refclassid = 'pg_class'::regclass and d.refobjsubid > 0 and d.deptype in ('a', 'i') limit 1), ''))
      order by s.seqrelid::regclass::text), '[]')
    from pg_sequence s join pg_class c on c.oid = s.seqrelid join ns on ns.oid = c.relnamespace),
  -- User-defined types: enums (labels in sort order), domains (base type, NOT NULL, default; constraints above), composite
  -- types that are not a table's row type, ranges, multiranges. Owner and ACL.
  'types', (select coalesce(json_agg(json_build_object('n', t.oid::regtype::text, 'k', t.typtype, 'o', pg_get_userbyid(t.typowner),
      'acl', (select coalesce(string_agg(i::text, ',' order by i::text), '') from unnest(coalesce(t.typacl, acldefault('T', t.typowner))) i),
      'labels', (select coalesce(string_agg(e.enumlabel, ',' order by e.enumsortorder), '') from pg_enum e where e.enumtypid = t.oid),
      'base', case when t.typtype = 'd' then format_type(t.typbasetype, t.typtypmod) else '' end, 'nn', t.typnotnull,
      'def', coalesce(t.typdefault, ''),
      'attrs', case when t.typtype = 'c' then (select string_agg(a.attname || ' ' || format_type(a.atttypid, a.atttypmod), ',' order by a.attnum) from pg_attribute a where a.attrelid = t.typrelid and a.attnum > 0 and not a.attisdropped) else '' end)
      order by t.oid::regtype::text), '[]')
    from pg_type t join ns on ns.oid = t.typnamespace
    where t.typtype in ('e', 'd', 'r', 'm') or (t.typtype = 'c' and (select relkind from pg_class where oid = t.typrelid) = 'c')),
  'triggers', (select coalesce(json_agg(json_build_object('t', tg.tgrelid::regclass::text, 'g', tg.tgname, 'en', tg.tgenabled, 'd', pg_get_triggerdef(tg.oid)) order by tg.tgrelid::regclass::text, tg.tgname), '[]')
    from pg_trigger tg join pg_class c on c.oid = tg.tgrelid join ns on ns.oid = c.relnamespace where not tg.tgisinternal),
  'policies', (select coalesce(json_agg(json_build_object('s', schemaname, 't', tablename, 'p', policyname, 'r', roles::text, 'cmd', cmd, 'perm', permissive,
      'q', coalesce(qual, ''), 'w', coalesce(with_check, '')) order by schemaname, tablename, policyname), '[]')
    from pg_policies where schemaname in ('public', 'teka_v2', 'teka_v2_pilot', 'teka_v2_release', 'teka_superadmin')),
  -- ALTER DEFAULT PRIVILEGES of every role, in any schema or global ('' = all schemas).
  'defaultAcls', (select coalesce(json_agg(json_build_object('r', pg_get_userbyid(d.defaclrole), 's', coalesce(nullif(d.defaclnamespace, 0)::regnamespace::text, ''), 'k', d.defaclobjtype,
      'acl', (select coalesce(string_agg(i::text, ',' order by i::text), '') from unnest(d.defaclacl) i)) order by pg_get_userbyid(d.defaclrole), coalesce(nullif(d.defaclnamespace, 0)::regnamespace::text, ''), d.defaclobjtype), '[]')
    from pg_default_acl d),
  'journal', (select json_build_object('n', count(*), 'head', max(created_at)::text) from drizzle.__drizzle_migrations))::text
