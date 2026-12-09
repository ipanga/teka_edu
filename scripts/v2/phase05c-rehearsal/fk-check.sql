-- Phase 08 (R10): every foreign key of every table in the V2 schemas is satisfied (anti-join per constraint, generic).
-- Prints one line "violations=<n> fks=<m>"; used after the replica-mode seed (v2-learner-seed.sql).
do $$
declare r record; n bigint; total bigint := 0; k int := 0; cond text;
begin
  for r in select c.oid, c.conrelid::regclass as child, c.confrelid::regclass as parent, c.conkey, c.confkey
             from pg_constraint c join pg_namespace s on s.oid = (select relnamespace from pg_class where oid = c.conrelid)
            where c.contype = 'f' and s.nspname in ('teka_v2', 'teka_v2_pilot', 'teka_v2_release', 'teka_superadmin') loop
    select string_agg(format('p.%I = x.%I', pa.attname, ca.attname), ' and ') into cond
      from unnest(r.conkey, r.confkey) as u(ck, pk)
      join pg_attribute ca on ca.attrelid = r.child and ca.attnum = u.ck
      join pg_attribute pa on pa.attrelid = r.parent and pa.attnum = u.pk;
    execute format('select count(*) from %s x where not exists (select 1 from %s p where %s) and (%s)', r.child, r.parent, cond,
      (select string_agg(format('x.%I is not null', ca.attname), ' and ') from unnest(r.conkey) as u(ck) join pg_attribute ca on ca.attrelid = r.child and ca.attnum = u.ck)) into n;
    total := total + n; k := k + 1;
  end loop;
  raise notice 'violations=% fks=%', total, k;
  if total <> 0 then raise exception 'foreign key violations: %', total; end if;
end $$;
