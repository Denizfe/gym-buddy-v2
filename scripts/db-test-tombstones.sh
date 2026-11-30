#!/usr/bin/env bash
# Tests the FUTURE tombstone proposal (supabase/proposals/workout_session_tombstones.sql)
# in a throw-away local container. Never connects to production. The proposal
# is not a migration and is not applied anywhere else.
set -euo pipefail
cd "$(dirname "$0")/.."
IMAGE=public.ecr.aws/supabase/postgres:17.11.0.004
C="gb-tombtest-$$"
A=11111111-1111-1111-1111-111111111111
B=22222222-2222-2222-2222-222222222222
PASS=0; FAIL=0
docker run -d --rm --name "$C" -e POSTGRES_PASSWORD=local-test-only "$IMAGE" >/dev/null
trap 'docker rm -f "$C" >/dev/null 2>&1 || true' EXIT
for _ in $(seq 1 60); do docker exec "$C" pg_isready -U postgres -h localhost >/dev/null 2>&1 && break; sleep 2; done; sleep 5
psql() { docker exec -i "$C" psql -X -q -v ON_ERROR_STOP=1 -U supabase_admin -d postgres "$@"; }
ok()  { echo "PASS: $1"; PASS=$((PASS+1)); }
bad() { echo "FAIL: $1"; FAIL=$((FAIL+1)); }
check() { local label=$1 got=$2 want=$3; [ "$got" = "$want" ] && ok "$label" || bad "$label (got '$got', want '$want')"; }

psql < supabase/tests/baseline_user_data.sql >/dev/null 2>&1
psql < supabase/migrations/20261130120000_preserve_workout_sessions.sql >/dev/null 2>&1
# A row written under the current migration, with a tombstone, before the proposal: must be backfilled.
psql -c "insert into auth.users (id) values ('$A'), ('$B');
         insert into public.user_data (id, logs) values ('$A', '{\"v1\":{},\"v2\":[],\"v2_deleted\":[\"old-del\"]}');" >/dev/null
psql < supabase/proposals/workout_session_tombstones.sql >/dev/null
check "backfill: existing v2_deleted ids become permanent tombstones" \
  "$(psql -Atc "select string_agg(session_id, ',') from public.workout_session_tombstones where user_id = '$A'")" "old-del"
psql -c "delete from public.user_data; delete from public.workout_session_tombstones;" >/dev/null

echo "== existing single-connection trigger tests, unchanged, against the proposal"
out=$(psql < supabase/tests/preserve_workout_sessions.test.sql 2>&1) && rc=0 || rc=$?
n=$(grep -c "PASS:" <<<"$out" || true)
if [ "$rc" = 0 ]; then ok "existing trigger test file passes with the proposal ($n checks)"; else echo "$out" | grep -E "FAIL|ERROR" | head -5; bad "existing trigger test file ($n passed before the failure)"; fi

# helpers from the test file (t.upsert_as, t.s, t.ids, t.logs) stay installed in schema t
q() { psql -Atc "$1"; }
psql -c "delete from public.user_data; delete from public.workout_session_tombstones;" >/dev/null

echo "== permanent tombstones"
q "select t.upsert_as('$A', jsonb_build_object('v1','{}'::jsonb,'v2',jsonb_build_array(t.s('s1','2026-11-01T10:00:00.000Z'),t.s('s2','2026-11-02T10:00:00.000Z'))))" >/dev/null
q "select t.upsert_as('$A', jsonb_build_object('v1','{}'::jsonb,'v2','[]'::jsonb,'v2_deleted','[\"s2\"]'::jsonb))" >/dev/null
check "delete via v2_deleted is recorded in the table" "$(q "select count(*) from public.workout_session_tombstones where user_id = '$A' and session_id = 's2'")" "1"
check "deleted session removed from v2" "$(q "select t.ids('$A')")" "s1"
# Deletion is older than the row window (180 days): it leaves the row list, but stays enforced.
q "update public.workout_session_tombstones set deleted_at = now() - interval '200 days' where session_id = 's2'" >/dev/null
q "select t.upsert_as('$A', jsonb_build_object('v1','{}'::jsonb,'v2','[]'::jsonb))" >/dev/null
check "old tombstone is pruned from the row's v2_deleted" "$(q "select coalesce(t.logs('$A') -> 'v2_deleted', 'null'::jsonb)::text")" "null"
q "select t.upsert_as('$A', jsonb_build_object('v1','{}'::jsonb,'v2',jsonb_build_array(t.s('s2','2026-11-02T10:00:00.000Z'))))" >/dev/null
check "a stale device re-sending a session deleted 200 days ago cannot bring it back" "$(q "select t.ids('$A')")" "s1"
q "select t.upsert_as('$A', '{\"Göğüs\":[]}'::jsonb)" >/dev/null
check "old client (plain map) keeps v2 and the tombstone table" \
  "$(q "select t.ids('$A') || '|' || (select count(*) from public.workout_session_tombstones where user_id = '$A')")" "s1|1"

echo "== bounded row size"
q "select t.upsert_as('$A', jsonb_build_object('v1','{}'::jsonb,'v2','[]'::jsonb,'v2_deleted',(select jsonb_agg(gen_random_uuid()::text) from generate_series(1,6000))))" >/dev/null
check "6000 deletions: all 6001 kept in the table" "$(q "select count(*) from public.workout_session_tombstones where user_id = '$A'")" "6001"
check "row carries at most 500 recent tombstones" "$(q "select jsonb_array_length(t.logs('$A') -> 'v2_deleted')")" "500"
echo "    row bytes after 6000 deletions: $(q "select octet_length(logs::text) from public.user_data where id = '$A'")"
ms=$(psql -At <<SQL | grep "^Time" | tail -1
\timing on
select t.upsert_as('$A', jsonb_build_object('v1','{}'::jsonb,'v2',jsonb_build_array(t.s('s3','2026-11-03T10:00:00.000Z'))));
SQL
)
echo "    save with 6001 tombstones in the table: $ms"

echo "== RLS on the tombstone table"
# Runs SQL as an authenticated user; prints the last output line (or the error). Never aborts the script.
as() { { psql -Atc "select set_config('request.jwt.claims', '{\"sub\":\"$1\",\"role\":\"authenticated\"}', false); set role authenticated; $2" 2>&1 || true; }; }
check "B sees none of A's tombstones" "$(as "$B" "select count(*) from public.workout_session_tombstones" | tail -1)" "0"
r=$(as "$B" "insert into public.workout_session_tombstones (user_id, session_id) values ('$A', 'x')"); \
  grep -q "row-level security" <<<"$r" && ok "B cannot insert a tombstone for A" || bad "B insert for A: $r"
r=$(as "$B" "insert into public.user_data (id, logs) values ('$A', '{\"v1\":{},\"v2\":[],\"v2_deleted\":[\"s1\"]}') on conflict (id) do update set logs = excluded.logs"); \
  grep -qi "row-level security\|permission denied" <<<"$r" && ok "B cannot delete A's session through A's row" || bad "B upsert A: $r"
check "A's session still there" "$(q "select position('s1' in t.ids('$A')) > 0")" "t"
r=$(as "$A" "delete from public.workout_session_tombstones where session_id = 's2'"); \
  grep -q "permission denied" <<<"$r" && ok "users cannot delete tombstones (no DELETE grant)" || bad "A delete: $r"
r=$(as "$A" "update public.workout_session_tombstones set deleted_at = now()"); \
  grep -q "permission denied" <<<"$r" && ok "users cannot update tombstones (no UPDATE grant)" || bad "A update: $r"
r=$(psql -Atc "set role anon; select count(*) from public.workout_session_tombstones" 2>&1 || true); \
  grep -q "permission denied" <<<"$r" && ok "anon has no access" || bad "anon: $r"
check "function still SECURITY INVOKER with empty search_path" \
  "$(q "select prosecdef || ' ' || array_to_string(proconfig, ',') from pg_proc where proname = 'user_data_preserve_workout_sessions'")" 'false search_path=""'
q "delete from auth.users where id = '$A'" >/dev/null
check "account deletion removes the tombstones (cascade)" "$(q "select count(*) from public.workout_session_tombstones where user_id = '$A'")" "0"

echo "== summary: passed=$PASS failed=$FAIL"
[ "$FAIL" = 0 ]
