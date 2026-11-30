-- Deterministic, lossless fingerprint of every row and every column of public.user_data.
-- Used by scripts/backup-user-data.sh on production (read-only) and on the restored copy.
-- Prints counts and md5 values only, never contents.
--
-- * to_jsonb(row) covers ALL columns (id, profile, logs, water_data, created_at,
--   updated_at and any column added later), keyed by column name.
-- * jsonb text output is canonical (sorted keys, no duplicates), numbers keep
--   their full precision, uuid is exact, timestamptz keeps microseconds.
-- * The session time zone is pinned to UTC so timestamptz text is identical on
--   every server.
-- * Rows are ordered by the primary key; uuid ordering does not depend on collation.
set time zone 'UTC';

select 'rows=' || count(*) from public.user_data;

select 'row_md5=' || coalesce(md5(string_agg(to_jsonb(u)::text, E'\n' order by u.id)), 'empty')
  from public.user_data u;

-- One md5 per column, so a mismatch names the column that differs.
select 'column_md5 ' || c.key || '=' || md5(string_agg(coalesce(c.value::text, 'null'), E'\n' order by u.id))
  from public.user_data u
 cross join lateral jsonb_each(to_jsonb(u)) as c(key, value)
 group by c.key
 order by c.key collate "C";
