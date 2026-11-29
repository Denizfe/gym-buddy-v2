-- Integration tests for 20261130120000_preserve_workout_sessions.sql.
-- Run by scripts/db-test.sh against a disposable local Supabase Postgres
-- (never production). Every write goes through the same statement PostgREST
-- uses for supabase-js upsert(), as role `authenticated` with a JWT `sub`.
\set ON_ERROR_STOP on
\o /dev/null
set client_min_messages = notice;

create schema if not exists t;

create or replace function t.ok(label text, cond boolean) returns void language plpgsql as $$
begin
    if cond is distinct from true then raise exception 'FAIL: %', label; end if;
    raise notice 'PASS: %', label;
end $$;

create or replace function t.s(id text, ts text, cat text default 'Göğüs') returns jsonb language sql as $$
    select jsonb_build_object('id', id, 'completedAt', ts, 'category', cat,
        'exercises', jsonb_build_array(jsonb_build_object('id', 'e1', 'name', 'Bench Press',
            'sets', jsonb_build_array(jsonb_build_object('weight', '60', 'reps', '10')))))
$$;

-- supabase-js upsert({ id, profile, logs, water_data, updated_at }, { onConflict: 'id' })
create or replace function t.upsert_as(uid uuid, logs jsonb) returns void language plpgsql as $$
begin
    perform set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true);
    set local role authenticated;
    insert into public.user_data as u (id, profile, logs, water_data, updated_at)
    values (uid, '{}', logs, '{}', now())
    on conflict (id) do update set id = excluded.id, profile = excluded.profile, logs = excluded.logs,
        water_data = excluded.water_data, updated_at = excluded.updated_at;
    reset role;
end $$;

create or replace function t.logs(uid uuid) returns jsonb language sql as $$ select logs from public.user_data where id = uid $$;
create or replace function t.ids(uid uuid) returns text language sql as $$
    select coalesce(string_agg(e ->> 'id', ',' order by o), '') from jsonb_array_elements(t.logs(uid) -> 'v2') with ordinality x(e, o)
$$;

insert into auth.users (id, email) values
    ('11111111-1111-1111-1111-111111111111', 'qa-a@example.test'),
    ('22222222-2222-2222-2222-222222222222', 'qa-b@example.test')
on conflict do nothing;
delete from public.user_data;

\set A '''11111111-1111-1111-1111-111111111111'''
\set B '''22222222-2222-2222-2222-222222222222'''

-- first login (new app): row created with the wrapper
select t.upsert_as(:A, jsonb_build_object('v1', '{"Göğüs":[]}'::jsonb, 'v2', '[]'::jsonb));
select t.ok('insert: wrapper stored as sent', t.logs(:A) = '{"v1":{"Göğüs":[]},"v2":[]}');

-- 5. new app adds a workout
select t.upsert_as(:A, jsonb_build_object('v1', '{"Göğüs":[{"id":"e1","name":"Bench Press","sets":[]}]}'::jsonb,
                                          'v2', jsonb_build_array(t.s('s1', '2026-11-29T17:00:00.000Z'))));
select t.ok('5. new session stored', t.ids(:A) = 's1');

-- 1-4. old app (beta.1-3) writes only the plain notebook map
select t.upsert_as(:A, '{"Göğüs":[{"id":"e1","name":"Bench Press","sets":[{"weight":"70","reps":"8"}]}],"Sırt":[]}');
select t.ok('3/4. old client plain map: v2 kept', t.ids(:A) = 's1');
select t.ok('1/14. old client: its notebook becomes v1 unchanged',
    t.logs(:A) -> 'v1' = '{"Göğüs":[{"id":"e1","name":"Bench Press","sets":[{"weight":"70","reps":"8"}]}],"Sırt":[]}');
select t.ok('old client: no stray keys', (select array_agg(k order by k) from jsonb_object_keys(t.logs(:A)) k) = array['v1','v2']);

-- new app changes only v1 and sends an older v2 copy (without s1)
select t.upsert_as(:A, jsonb_build_object('v1', '{"Bacak":[]}'::jsonb, 'v2', '[]'::jsonb));
select t.ok('new client v1 change does not touch v2', t.ids(:A) = 's1' and t.logs(:A) -> 'v1' = '{"Bacak":[]}');

-- 6. same session id again (retry / re-sync), even with a different completedAt
select t.upsert_as(:A, jsonb_build_object('v1', '{}'::jsonb, 'v2', jsonb_build_array(t.s('s1', '2030-01-01T00:00:00.000Z'))));
select t.ok('6. same id: no duplicate', t.ids(:A) = 's1');
select t.ok('6. same id: stored completedAt is not rewritten', t.logs(:A) #>> '{v2,0,completedAt}' = '2026-11-29T17:00:00.000Z');

-- 7. a second real workout: new id, identical content, same day
select t.upsert_as(:A, jsonb_build_object('v1', '{}'::jsonb, 'v2', jsonb_build_array(t.s('s1', '2026-11-29T17:00:00.000Z'), t.s('s2', '2026-11-29T19:00:00.000Z'))));
select t.ok('7. second workout kept', t.ids(:A) = 's1,s2');

-- duplicate ids inside one payload
select t.upsert_as(:A, jsonb_build_object('v1', '{}'::jsonb, 'v2', jsonb_build_array(t.s('s3', '2026-11-30T08:00:00.000Z'), t.s('s3', '2026-11-30T09:00:00.000Z'))));
select t.ok('duplicate id within one payload collapses to the first', t.ids(:A) = 's1,s2,s3' and t.logs(:A) #>> '{v2,2,completedAt}' = '2026-11-30T08:00:00.000Z');

-- deliberate deletion: tombstone
select t.upsert_as(:A, jsonb_build_object('v1', '{}'::jsonb, 'v2', '[]'::jsonb, 'v2_deleted', '["s2"]'::jsonb));
select t.ok('deliberate delete via v2_deleted removes the session', t.ids(:A) = 's1,s3');
select t.upsert_as(:A, jsonb_build_object('v1', '{}'::jsonb, 'v2', jsonb_build_array(t.s('s2', '2026-11-29T19:00:00.000Z'))));
select t.ok('a device that still has s2 cannot bring it back', t.ids(:A) = 's1,s3');
select t.ok('tombstones are kept even if the client omits them', t.logs(:A) -> 'v2_deleted' = '["s2"]');
select t.upsert_as(:A, '{"Göğüs":[]}');
select t.ok('old client after a delete: tombstone and v2 kept', t.ids(:A) = 's1,s3' and t.logs(:A) -> 'v2_deleted' = '["s2"]');

-- 12. null / empty / odd shapes
do $$ begin
    begin
        perform t.upsert_as('11111111-1111-1111-1111-111111111111', null);
        raise exception 'null logs accepted';
    exception when not_null_violation then raise notice 'PASS: 12. null logs rejected by NOT NULL (row unchanged)';
    end;
end $$;
select t.ok('12. row unchanged after rejected null', t.ids(:A) = 's1,s3');
do $$ begin
    begin
        perform t.upsert_as('11111111-1111-1111-1111-111111111111', '[1,2]');
        raise exception 'array logs accepted';
    exception when check_violation then raise notice 'PASS: 12. non-object logs rejected by CHECK';
    end;
end $$;
select t.upsert_as(:A, '{}');
select t.ok('12. empty object {} from an old client keeps v2', t.ids(:A) = 's1,s3' and t.logs(:A) -> 'v1' = '{}');
select t.upsert_as(:A, '{"v1":{},"v2":"broken"}');
select t.ok('12. v2 not an array: stored sessions kept', t.ids(:A) = 's1,s3');
select t.upsert_as(:A, jsonb_build_object('v1', '{}'::jsonb, 'v2', jsonb_build_array('"junk"'::jsonb, 'null'::jsonb, '{"completedAt":"x"}'::jsonb, '"junk"'::jsonb)));
select t.ok('unknown elements are kept once, not dropped or duplicated',
    jsonb_array_length(t.logs(:A) -> 'v2') = 5 and t.ids(:A) = 's1,s3');
select t.upsert_as(:A, jsonb_build_object('v1', '{}'::jsonb, 'v2', '[]'::jsonb, 'future', '{"x":1}'::jsonb));
select t.ok('unknown top-level keys from a newer client are kept', t.logs(:A) -> 'future' = '{"x":1}');

-- prototype shape {v1:{...}} alone is a wrapper (same rule as normalizeLogs)
select t.upsert_as(:A, '{"v1":{"Kol":[]}}');
select t.ok('{v1} alone is read as the wrapper', t.logs(:A) -> 'v1' = '{"Kol":[]}' and t.ids(:A) = 's1,s3');

-- cap: newest 365 by completedAt, invalid dates first to go
update public.user_data set logs = jsonb_build_object('v1', '{}'::jsonb, 'v2',
    (select jsonb_agg(t.s('c' || g, to_char(timestamptz '2025-01-01' + g * interval '1 hour', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) order by g) from generate_series(1, 365) g))
 where id = :A;
select t.ok('cap: 365 stored', jsonb_array_length(t.logs(:A) -> 'v2') = 365);
select t.upsert_as(:A, jsonb_build_object('v1', '{}'::jsonb, 'v2', jsonb_build_array(t.s('new', '2026-11-30T10:00:00.000Z'), t.s('bad', 'yesterday'))));
select t.ok('cap: still 365, newest kept, oldest and invalid dropped',
    jsonb_array_length(t.logs(:A) -> 'v2') = 365
    and t.logs(:A) -> 'v2' @> jsonb_build_array(jsonb_build_object('id', 'new'))
    and not t.logs(:A) -> 'v2' @> jsonb_build_array(jsonb_build_object('id', 'c1'))
    and not t.logs(:A) -> 'v2' @> jsonb_build_array(jsonb_build_object('id', 'bad')));

-- trigger error => nothing partially written (size limit is checked after the trigger)
do $$
declare before jsonb := t.logs('11111111-1111-1111-1111-111111111111');
begin
    begin
        perform t.upsert_as('11111111-1111-1111-1111-111111111111', jsonb_build_object('v1', jsonb_build_object('big', repeat('x', 1000000)), 'v2', '[]'::jsonb));
        raise exception 'oversized row accepted';
    exception when check_violation then null;
    end;
    perform t.ok('9. failed statement leaves the row exactly as before', t.logs('11111111-1111-1111-1111-111111111111') = before);
end $$;

-- 13. RLS: B cannot read or change A's row, and the trigger does not bypass it
select t.upsert_as(:B, jsonb_build_object('v1', '{}'::jsonb, 'v2', jsonb_build_array(t.s('b1', '2026-11-29T10:00:00.000Z'))));
do $$
declare n integer; seen integer;
begin
    perform set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', true);
    set local role authenticated;
    select count(*) into seen from public.user_data;
    update public.user_data set logs = '{"v1":{},"v2":[]}' where id = '11111111-1111-1111-1111-111111111111';
    get diagnostics n = row_count;
    reset role;
    perform t.ok('13. RLS: B sees only its own row', seen = 1);
    perform t.ok('13. RLS: B cannot update A''s row', n = 0);
end $$;
do $$ begin
    begin
        perform t.upsert_as('22222222-2222-2222-2222-222222222222', '{}'::jsonb);  -- own row: fine
        perform set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', true);
        set local role authenticated;
        insert into public.user_data (id, logs) values ('11111111-1111-1111-1111-111111111111', '{}')
            on conflict (id) do update set logs = excluded.logs;
        raise exception 'B wrote A''s row';
    exception when insufficient_privilege then reset role; raise notice 'PASS: 13. RLS: B cannot upsert into A''s row';
    end;
end $$;
select t.ok('13. A and B rows stay separate', t.ids(:B) = 'b1' and t.logs(:A) -> 'v2' @> '[{"id":"new"}]');
do $$
declare n integer;
begin
    perform set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', true);
    set local role anon;
    select count(*) into n from public.user_data;
    reset role;
    raise exception 'anon could read';
exception when insufficient_privilege then raise notice 'PASS: 13. anon has no access';
end $$;

-- 11. deleting: account deletion removes the row; the trigger does not block DELETE
delete from auth.users where id = :B;
select t.ok('11. account deletion cascades to user_data', not exists (select 1 from public.user_data where id = :B));
do $$
declare n integer;
begin
    perform set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
    set local role authenticated;
    delete from public.user_data where id = '11111111-1111-1111-1111-111111111111';
    get diagnostics n = row_count;
    reset role;
    perform t.ok('11. owner can delete own row (RLS delete policy unchanged)', n = 1);
end $$;

-- 10. a new device with no copy after an old client wrote: sessions are still in the cloud
select t.upsert_as(:A, jsonb_build_object('v1', '{}'::jsonb, 'v2', jsonb_build_array(t.s('n1', '2026-11-29T17:00:00.000Z'))));
select t.upsert_as(:A, '{"Göğüs":[]}');   -- old app opens the account
select t.ok('10. new device (no local copy) reads the session from the cloud row', t.ids(:A) = 'n1');

-- updated_at trigger still works alongside
select t.ok('updated_at still maintained', (select updated_at from public.user_data where id = :A) is not null);

-- performance: 365 sessions x 8 exercises x 4 sets
update public.user_data set logs = jsonb_build_object('v1', '{}'::jsonb, 'v2',
    (select jsonb_agg(jsonb_build_object('id', 'p' || g, 'completedAt', to_char(timestamptz '2025-01-01' + g * interval '1 day', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'category', 'Göğüs',
        'exercises', (select jsonb_agg(jsonb_build_object('id', 'e' || x, 'name', 'Exercise ' || x,
            'sets', (select jsonb_agg(jsonb_build_object('weight', '60', 'reps', '10', 'type', 'working')) from generate_series(1, 4)))) from generate_series(1, 8) x)))
     from generate_series(1, 365) g)) where id = :A;
