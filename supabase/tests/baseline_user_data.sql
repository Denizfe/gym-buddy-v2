-- Test-only baseline: public.user_data exactly as in production
-- (introspected 2026-11-30: columns, constraints, RLS policies, grants,
-- set_updated_at trigger; PostgreSQL 17.11). Not a migration.

-- auth.uid() as defined in production (the bare image ships an older body
-- that reads only request.jwt.claim.sub).
create or replace function auth.uid() returns uuid language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid
$$;
create table if not exists public.user_data (
    id uuid primary key references auth.users(id) on delete cascade,
    profile jsonb not null default '{}'::jsonb,
    logs jsonb not null default '{}'::jsonb,
    water_data jsonb not null default '{}'::jsonb,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

-- from 20261101143638_harden_user_data.sql
alter table public.user_data
    alter column profile set not null,
    alter column logs set not null,
    alter column water_data set not null,
    alter column created_at set not null,
    alter column updated_at set not null;

alter table public.user_data
    add constraint user_data_profile_object check (jsonb_typeof(profile) = 'object'),
    add constraint user_data_logs_object check (jsonb_typeof(logs) = 'object'),
    add constraint user_data_water_object check (jsonb_typeof(water_data) = 'object'),
    -- keep a single user's row well below Postgres/HTTP limits (abuse guard)
    add constraint user_data_size_limit check (
        octet_length(profile::text) + octet_length(logs::text) + octet_length(water_data::text) < 1000000
    );

-- 2) Privileges: anonymous (logged-out) clients get nothing; logged-in users
--    only row-level CRUD (no TRUNCATE/TRIGGER/REFERENCES).
revoke all on table public.user_data from anon;
revoke all on table public.user_data from authenticated;
grant select, insert, update, delete on table public.user_data to authenticated;

-- 3) RLS policies: owner only, authenticated role only.
alter table public.user_data enable row level security;
drop policy if exists "Kullanıcılar kendi verilerini okuyabilir" on public.user_data;
drop policy if exists "Kullanıcılar kendi verilerini ekleyebilir" on public.user_data;
drop policy if exists "Kullanıcılar kendi verilerini güncelleyebilir" on public.user_data;

create policy user_data_select_own on public.user_data
    for select to authenticated using ((select auth.uid()) = id);
create policy user_data_insert_own on public.user_data
    for insert to authenticated with check ((select auth.uid()) = id);
create policy user_data_update_own on public.user_data
    for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);
create policy user_data_delete_own on public.user_data
    for delete to authenticated using ((select auth.uid()) = id);

-- 4) updated_at maintained by the database.
create or replace function public.set_updated_at() returns trigger
    language plpgsql set search_path = '' as $$
begin
    new.updated_at := now();
    return new;
end;
$$;

drop trigger if exists user_data_set_updated_at on public.user_data;
create trigger user_data_set_updated_at before update on public.user_data
    for each row execute function public.set_updated_at();
