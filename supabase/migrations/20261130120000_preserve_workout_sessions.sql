-- Gym Buddy: never lose finished workouts (user_data.logs.v2).
--
-- logs = { "v1": <notebook map>, "v2": [<WorkoutSession>], "v2_deleted"?: [<session id>] }
--
-- Older app versions (beta.1-beta.3) rewrite `logs` as the plain notebook map
-- and so drop v2. Two new-version devices can also overwrite each other's
-- whole row. This trigger merges the finished workouts already stored in the
-- row into every INSERT/UPDATE of `logs`:
--   * v1 (the notebook) is taken from the incoming row unchanged; a plain map
--     from an old client becomes v1.
--   * v2 = stored sessions + incoming sessions, de-duplicated by session id.
--     The stored copy wins for an id that is already there (completedAt is
--     never rewritten). Elements without an id are kept and de-duplicated by
--     their exact JSON value.
--   * Deliberate deletion of a workout: put its id into v2_deleted. Tombstones
--     are kept (union) and those ids are removed from v2 for good, so another
--     device cannot bring them back. Deleting the whole row (account
--     deletion, ON DELETE CASCADE from auth.users) is not affected.
--   * The newest 365 sessions by completedAt are kept (same rule as the app,
--     lib/sessions.ts MAX_SESSIONS); invalid dates are dropped first.
--
-- Concurrency: a BEFORE UPDATE row trigger runs after the row lock is taken.
-- In READ COMMITTED a concurrent UPDATE / INSERT ... ON CONFLICT DO UPDATE
-- waits for the other transaction and then sees its committed row as OLD, so
-- the merge never works from a stale copy.
--
-- SECURITY INVOKER (default): the function only reads OLD/NEW, never a table,
-- so RLS is unchanged. search_path is empty; everything is schema-qualified.
-- Rollback: supabase/rollbacks/20261130120000_preserve_workout_sessions.down.sql

create or replace function public.user_data_preserve_workout_sessions()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
    max_sessions constant integer := 365;
    iso_instant constant text := '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$';
    incoming jsonb := new.logs;
    stored jsonb := case when tg_op = 'UPDATE' then old.logs end;
    incoming_wrapped boolean;
    notebook jsonb;
    extra jsonb := '{}'::jsonb;
    tombstones jsonb;
    merged jsonb;
begin
    -- Not an object (or NULL): leave it to the NOT NULL / CHECK constraints,
    -- which reject the whole statement.
    if incoming is null or pg_catalog.jsonb_typeof(incoming) <> 'object' then
        return new;
    end if;

    -- Same rule as the app's normalizeLogs(): {v1: {...}, v2: ...} or {v1: {...}} alone.
    incoming_wrapped := pg_catalog.jsonb_typeof(incoming -> 'v1') = 'object'
        and (incoming ? 'v2' or (select count(*) from pg_catalog.jsonb_object_keys(incoming)) = 1);

    if incoming_wrapped then
        notebook := incoming -> 'v1';
        extra := incoming - 'v1' - 'v2' - 'v2_deleted';
    else
        notebook := incoming; -- plain notebook map from an old client
    end if;

    -- Tombstones: union of stored and incoming, strings only.
    select coalesce(pg_catalog.jsonb_agg(distinct t.value order by t.value), '[]'::jsonb)
      into tombstones
      from (
            select e.value
              from pg_catalog.jsonb_array_elements(
                       case when pg_catalog.jsonb_typeof(stored -> 'v2_deleted') = 'array' then stored -> 'v2_deleted' else '[]'::jsonb end
                    || case when pg_catalog.jsonb_typeof(incoming -> 'v2_deleted') = 'array' then incoming -> 'v2_deleted' else '[]'::jsonb end
                   ) as e(value)
             where pg_catalog.jsonb_typeof(e.value) = 'string'
           ) as t;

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
               case
                   when pg_catalog.jsonb_typeof(value -> 'id') = 'string' and (value ->> 'id') <> ''
                       then 'id:' || (value ->> 'id')
                   else 'raw:' || value::text
               end as k
          from elems
    ),
    deduped as (
        select distinct on (k) src, ord, value, k
          from keyed
         where not (k like 'id:%' and to_jsonb(substr(k, 4)) <@ tombstones)
         order by k, src, ord
    ),
    timed as (
        select src, ord, value,
               case
                   when pg_catalog.jsonb_typeof(value -> 'completedAt') = 'string'
                    and (value ->> 'completedAt') ~ iso_instant
                    and pg_catalog.pg_input_is_valid(value ->> 'completedAt', 'timestamptz')
                       then (value ->> 'completedAt')::timestamptz
               end as ts
          from deduped
    ),
    kept as (
        select src, ord, value
          from timed
         order by ts desc nulls last, src, ord
         limit max_sessions
    )
    select coalesce(pg_catalog.jsonb_agg(value order by src, ord), '[]'::jsonb) into merged from kept;

    new.logs := extra
        || pg_catalog.jsonb_build_object('v1', notebook, 'v2', merged)
        || case when pg_catalog.jsonb_array_length(tombstones) > 0
                then pg_catalog.jsonb_build_object('v2_deleted', tombstones)
                else '{}'::jsonb end;
    return new;
end;
$$;

comment on function public.user_data_preserve_workout_sessions() is
    'Keeps finished workouts (logs.v2) on every write of user_data.logs; see migration 20261130120000.';

-- Trigger functions cannot be called through PostgREST RPC; nobody needs EXECUTE directly.
revoke all on function public.user_data_preserve_workout_sessions() from public, anon;

drop trigger if exists user_data_preserve_workout_sessions on public.user_data;
create trigger user_data_preserve_workout_sessions
    before insert or update of logs on public.user_data
    for each row execute function public.user_data_preserve_workout_sessions();
