-- PROPOSAL ONLY: NOT APPLIED. Needs owner approval before it becomes a migration.
-- Purpose: no client (including beta.1-beta.3) can drop finished workouts
-- (user_data.logs.v2). The database merges the stored and incoming sessions
-- by id on every update, which also removes the two-device read/write race.
-- Test on a Supabase branch or a local stack first (`supabase start`).

create or replace function public.preserve_workout_sessions()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
    old_v2 jsonb := case when jsonb_typeof(old.logs -> 'v2') = 'array' then old.logs -> 'v2' else '[]'::jsonb end;
    new_v2 jsonb;
begin
    if new.logs ? 'v1' and jsonb_typeof(new.logs -> 'v2') = 'array' then
        new_v2 := new.logs -> 'v2';
    else
        -- An older client wrote the plain notebook map: wrap it.
        new.logs := jsonb_build_object('v1', new.logs, 'v2', '[]'::jsonb);
        new_v2 := '[]'::jsonb;
    end if;
    new.logs := jsonb_set(
        new.logs,
        '{v2}',
        (
            select coalesce(jsonb_agg(s order by s ->> 'completedAt'), '[]'::jsonb)
            from (
                select distinct on (s ->> 'id') s
                from jsonb_array_elements(new_v2 || old_v2) as s
                where jsonb_typeof(s) = 'object' and s ? 'id'
                order by s ->> 'id'
            ) as u
        )
    );
    return new;
end;
$$;

create trigger user_data_preserve_workout_sessions
    before update of logs on public.user_data
    for each row execute function public.preserve_workout_sessions();
