-- PROPOSAL ONLY. NOT A MIGRATION. Do not apply to production.
-- It lives outside supabase/migrations on purpose, so `supabase db push`,
-- `migration up` and CI never pick it up. See docs/TOMBSTONES.md.
--
-- Goal: deliberate deletions (logs.v2_deleted) must stay effective forever,
-- without growing the 1 MB user_data row.
--
-- * public.workout_session_tombstones is the permanent server-side deletion
--   record: one small row per deleted session, owner-only RLS, no UPDATE or
--   DELETE for users, removed with the account (ON DELETE CASCADE).
-- * The preserve trigger copies every incoming/stored v2_deleted id into that
--   table and filters v2 against the WHOLE table, so a stale device can never
--   bring a deleted session back, however old the deletion is.
-- * The row keeps only a bounded, recent subset in logs.v2_deleted (deleted in
--   the last 180 days, at most 500 ids), still a plain string array, so beta.3
--   clients keep working unchanged. Pruning that list is safe because the list
--   is only a hint for clients; the table is what the server enforces.
-- * Still SECURITY INVOKER with search_path = ''. The function writes the
--   tombstone table as the calling user, so the table's own RLS applies.
--
-- Tested in a throw-away container: scripts/db-test-tombstones.sh.

create table if not exists public.workout_session_tombstones (
    user_id uuid not null references auth.users(id) on delete cascade,
    session_id text not null check (length(session_id) between 1 and 200),
    deleted_at timestamptz not null default now(),
    primary key (user_id, session_id)
);
comment on table public.workout_session_tombstones is
    'Permanent record of deliberately deleted workout sessions (logs.v2_deleted); see docs/TOMBSTONES.md.';

alter table public.workout_session_tombstones enable row level security;
revoke all on table public.workout_session_tombstones from anon, authenticated;
grant select, insert on table public.workout_session_tombstones to authenticated;
create policy tombstones_select_own on public.workout_session_tombstones
    for select to authenticated using ((select auth.uid()) = user_id);
create policy tombstones_insert_own on public.workout_session_tombstones
    for insert to authenticated with check ((select auth.uid()) = user_id);

-- Backfill: ids already in the rows become permanent tombstones.
insert into public.workout_session_tombstones (user_id, session_id)
select u.id, t.value
  from public.user_data u
 cross join lateral jsonb_array_elements_text(
       case when jsonb_typeof(u.logs -> 'v2_deleted') = 'array' then u.logs -> 'v2_deleted' else '[]'::jsonb end) as t(value)
 where length(t.value) between 1 and 200
on conflict do nothing;

create or replace function public.user_data_preserve_workout_sessions()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
    max_sessions constant integer := 365;
    row_tombstone_days constant interval := interval '180 days';
    row_tombstone_max constant integer := 500;
    iso_instant constant text := '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$';
    incoming jsonb := new.logs;
    stored jsonb := case when tg_op = 'UPDATE' then old.logs end;
    incoming_wrapped boolean;
    notebook jsonb;
    extra jsonb := '{}'::jsonb;
    recent jsonb;
    merged jsonb;
begin
    if incoming is null or pg_catalog.jsonb_typeof(incoming) <> 'object' then
        return new;
    end if;

    incoming_wrapped := pg_catalog.jsonb_typeof(incoming -> 'v1') = 'object'
        and (incoming ? 'v2' or (select count(*) from pg_catalog.jsonb_object_keys(incoming)) = 1);
    if incoming_wrapped then
        notebook := incoming -> 'v1';
        extra := incoming - 'v1' - 'v2' - 'v2_deleted';
    else
        notebook := incoming;
    end if;

    -- 1. Record every tombstone the row or the client knows about, permanently.
    insert into public.workout_session_tombstones (user_id, session_id)
    select distinct new.id, e.value #>> '{}'
      from pg_catalog.jsonb_array_elements(
               case when pg_catalog.jsonb_typeof(stored -> 'v2_deleted') = 'array' then stored -> 'v2_deleted' else '[]'::jsonb end
            || case when pg_catalog.jsonb_typeof(incoming -> 'v2_deleted') = 'array' then incoming -> 'v2_deleted' else '[]'::jsonb end
           ) as e(value)
     where pg_catalog.jsonb_typeof(e.value) = 'string'
       and pg_catalog.length(e.value #>> '{}') between 1 and 200
    on conflict do nothing;

    -- 2. Merge v2 exactly as in 20261130120000, but filter against ALL tombstones of this user.
    with elems as (
        select 0 as src, s.ord, s.value
          from pg_catalog.jsonb_array_elements(
                   case when pg_catalog.jsonb_typeof(stored -> 'v2') = 'array' then stored -> 'v2' else '[]'::jsonb end
               ) with ordinality as s(value, ord)
        union all
        select 1 as src, s.ord, s.value
          from pg_catalog.jsonb_array_elements(
                   case when incoming_wrapped and pg_catalog.jsonb_typeof(incoming -> 'v2') = 'array' then incoming -> 'v2' else '[]'::jsonb end
               ) with ordinality as s(value, ord)
    ),
    keyed as (
        select src, ord, value,
               case when pg_catalog.jsonb_typeof(value -> 'id') = 'string' and (value ->> 'id') <> ''
                    then 'id:' || (value ->> 'id') else 'raw:' || value::text end as k
          from elems
    ),
    deduped as (
        select distinct on (k) src, ord, value, k
          from keyed
         where not (k like 'id:%' and exists (
                   select 1 from public.workout_session_tombstones t
                    where t.user_id = new.id and t.session_id = pg_catalog.substr(k, 4)))
         order by k, src, ord
    ),
    timed as (
        select src, ord, value,
               case when pg_catalog.jsonb_typeof(value -> 'completedAt') = 'string'
                     and (value ->> 'completedAt') ~ iso_instant
                     and pg_catalog.pg_input_is_valid(value ->> 'completedAt', 'timestamptz')
                    then (value ->> 'completedAt')::timestamptz end as ts
          from deduped
    ),
    kept as (
        select src, ord, value from timed order by ts desc nulls last, src, ord limit max_sessions
    )
    select coalesce(pg_catalog.jsonb_agg(value order by src, ord), '[]'::jsonb) into merged from kept;

    -- 3. The row carries only recent tombstones, as a hint for clients (beta.3 format: string array).
    select coalesce(pg_catalog.jsonb_agg(r.session_id order by r.session_id), '[]'::jsonb)
      into recent
      from (select t.session_id
              from public.workout_session_tombstones t
             where t.user_id = new.id and t.deleted_at > pg_catalog.now() - row_tombstone_days
             order by t.deleted_at desc, t.session_id
             limit row_tombstone_max) as r;

    new.logs := extra
        || pg_catalog.jsonb_build_object('v1', notebook, 'v2', merged)
        || case when pg_catalog.jsonb_array_length(recent) > 0
                then pg_catalog.jsonb_build_object('v2_deleted', recent) else '{}'::jsonb end;
    return new;
end;
$$;

revoke all on function public.user_data_preserve_workout_sessions() from public, anon;
