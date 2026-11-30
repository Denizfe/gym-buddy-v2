-- Schema and security manifest of public.user_data, compared line by line
-- between production and the restored copy by scripts/backup-user-data.sh.
-- Catalog data only (definitions, names, grants), no row contents.
--
-- The restore runs with --no-owner, so the owning role differs (postgres in
-- production, supabase_admin in the throw-away container). Grants held by the
-- owner are therefore printed as OWNER; every other role is printed by name.
-- Ordering uses the "C" collation so it does not depend on the server locale.

-- Deparsed definitions (pg_get_constraintdef, policy expressions, trigger and
-- index definitions) leave out the schema of any name on the search_path. The
-- production role (postgres) and supabase_admin in the restore container have
-- different search paths (auth is only on the latter), so pin it: with an empty
-- search_path every name is printed fully qualified (auth.uid(), auth.users,
-- public.set_updated_at()) on both sides.
set search_path = '';

-- Columns and types, in table order
select 'column ' || row_number() over (order by a.attnum) || ' ' || a.attname || ' '
       || pg_catalog.format_type(a.atttypid, a.atttypmod)
       || case when a.attnotnull then ' not null' else ' null' end
       || coalesce(' default ' || pg_catalog.pg_get_expr(d.adbin, d.adrelid), '')
  from pg_catalog.pg_attribute a
  left join pg_catalog.pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
 where a.attrelid = 'public.user_data'::regclass and a.attnum > 0 and not a.attisdropped
 order by a.attnum;

-- Constraints (PK, FK with ON DELETE, CHECKs)
select 'constraints=' || count(*) from pg_catalog.pg_constraint where conrelid = 'public.user_data'::regclass;
select 'constraint ' || conname || ' ' || pg_catalog.pg_get_constraintdef(oid)
  from pg_catalog.pg_constraint where conrelid = 'public.user_data'::regclass
 order by conname collate "C";

-- Indexes
select 'indexes=' || count(*) from pg_catalog.pg_index where indrelid = 'public.user_data'::regclass;
select line from (
    select 'index ' || pg_catalog.pg_get_indexdef(indexrelid) || ' valid=' || indisvalid as line
      from pg_catalog.pg_index where indrelid = 'public.user_data'::regclass
) x order by line collate "C";

-- Row level security
select 'rls enabled=' || relrowsecurity || ' forced=' || relforcerowsecurity
  from pg_catalog.pg_class where oid = 'public.user_data'::regclass;

-- Policies
select 'policies=' || count(*) from pg_catalog.pg_policies where schemaname = 'public' and tablename = 'user_data';
select 'policy ' || policyname || ' ' || permissive || ' ' || cmd || ' to=' || array_to_string(roles, ',')
       || ' using=' || coalesce(qual, '-') || ' check=' || coalesce(with_check, '-')
  from pg_catalog.pg_policies where schemaname = 'public' and tablename = 'user_data'
 order by policyname collate "C";

-- Triggers
select 'triggers=' || count(*) from pg_catalog.pg_trigger where tgrelid = 'public.user_data'::regclass and not tgisinternal;
select 'trigger ' || tgname || ' enabled=' || tgenabled::text || ' ' || pg_catalog.pg_get_triggerdef(oid)
  from pg_catalog.pg_trigger where tgrelid = 'public.user_data'::regclass and not tgisinternal
 order by tgname collate "C";

-- Functions in schema public (set_updated_at, the preserve trigger function, ...)
select 'functions=' || count(*) from pg_catalog.pg_proc where pronamespace = 'public'::regnamespace;
select line from (
    select 'function ' || p.oid::regprocedure::text || ' secdef=' || p.prosecdef
           || ' config=' || coalesce(array_to_string(p.proconfig, ','), '-')
           || ' def_md5=' || md5(pg_catalog.pg_get_functiondef(p.oid)) as line
      from pg_catalog.pg_proc p where p.pronamespace = 'public'::regnamespace
) x order by line collate "C";

-- Grants on the table and on the functions (owner normalised, see above)
select line from (
    select 'grant table ' || case when g.grantee = c.relowner then 'OWNER' when g.grantee = 0 then 'PUBLIC'
                                  else g.grantee::regrole::text end
           || ' ' || g.privilege_type || case when g.is_grantable then ' with grant option' else '' end as line
      from pg_catalog.pg_class c
     cross join lateral pg_catalog.aclexplode(coalesce(c.relacl, pg_catalog.acldefault('r', c.relowner))) g
     where c.oid = 'public.user_data'::regclass
    union all
    select 'grant function ' || p.oid::regprocedure::text || ' '
           || case when g.grantee = p.proowner then 'OWNER' when g.grantee = 0 then 'PUBLIC'
                   else g.grantee::regrole::text end
           || ' ' || g.privilege_type
      from pg_catalog.pg_proc p
     cross join lateral pg_catalog.aclexplode(coalesce(p.proacl, pg_catalog.acldefault('f', p.proowner))) g
     where p.pronamespace = 'public'::regnamespace
) x order by line collate "C";
