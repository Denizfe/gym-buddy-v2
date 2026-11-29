#!/usr/bin/env bash
# Integration tests for the user_data.logs.v2 preservation trigger.
# Runs ONLY against a disposable local container of the Supabase Postgres image
# (same major/minor as production: 17.11). Never point it at production.
#
#   scripts/db-test.sh            # starts a throw-away container, runs, removes it
#   DB_CONTAINER=name scripts/db-test.sh   # reuse a running local test container
set -euo pipefail
cd "$(dirname "$0")/.."

IMAGE=public.ecr.aws/supabase/postgres:17.11.0.004
MIG=supabase/migrations/20261130120000_preserve_workout_sessions.sql
DOWN=supabase/rollbacks/20261130120000_preserve_workout_sessions.down.sql
A=11111111-1111-1111-1111-111111111111
PASS=0; FAIL=0

if [ -z "${DB_CONTAINER:-}" ]; then
  DB_CONTAINER="gb-dbtest-$$"
  docker run -d --rm --name "$DB_CONTAINER" -e POSTGRES_PASSWORD=local-test-only "$IMAGE" >/dev/null
  trap 'docker rm -f "$DB_CONTAINER" >/dev/null 2>&1 || true' EXIT
  for _ in $(seq 1 60); do docker exec "$DB_CONTAINER" pg_isready -U postgres -h localhost >/dev/null 2>&1 && break; sleep 2; done
  sleep 5 # image init scripts (roles, auth schema)
fi

psql() { docker exec -i "$DB_CONTAINER" psql -X -q -v ON_ERROR_STOP=1 -U supabase_admin -d postgres "$@"; }
ok()   { echo "PASS: $1"; PASS=$((PASS+1)); }
bad()  { echo "FAIL: $1"; FAIL=$((FAIL+1)); }
ids()  { psql -Atc "select coalesce(string_agg(e->>'id', ',' order by o), '') from public.user_data, jsonb_array_elements(logs->'v2') with ordinality x(e,o) where id = '$A'"; }

echo "== environment"
psql -Atc "select version()"
echo "container: $DB_CONTAINER ($IMAGE)"

echo "== baseline schema (production copy) + migration"
psql -c "drop schema if exists t cascade; drop table if exists public.user_data cascade;" >/dev/null
psql < supabase/tests/baseline_user_data.sql >/dev/null
psql < "$MIG" >/dev/null

echo "== single-connection tests"
out=$(psql < supabase/tests/preserve_workout_sessions.test.sql 2>&1) || { echo "$out"; bad "sql test file aborted"; }
echo "$out" | grep -E "PASS|FAIL|ERROR|PERF" | sed 's/^psql:[^ ]* NOTICE:  //'
PASS=$((PASS + $(echo "$out" | grep -c "PASS:" || true)))

reset_row() { # $1 = v2 JSON
  psql -c "delete from public.user_data where id = '$A';
           insert into public.user_data (id, logs) values ('$A', jsonb_build_object('v1', '{}'::jsonb, 'v2', '$1'::jsonb));" >/dev/null
}
tx() { # $1 = SQL run as user A inside one transaction (separate connection)
  psql -c "begin; $1; commit;" >/dev/null 2>&1
}
waiting() { psql -Atc "select count(*) from pg_stat_activity where wait_event_type = 'Lock' and query like '%t.upsert_as%' and pid <> pg_backend_pid()"; }

echo "== concurrency: separate connections and transactions (READ COMMITTED)"
# 8. Two new-version devices, each only knows its own session.
reset_row '[]'
tx "select t.upsert_as('$A', jsonb_build_object('v1','{}'::jsonb,'v2',jsonb_build_array(t.s('dev1','2026-11-29T17:00:00.000Z')))); select pg_sleep(4)" &
p1=$!; sleep 1
tx "select t.upsert_as('$A', jsonb_build_object('v1','{}'::jsonb,'v2',jsonb_build_array(t.s('dev2','2026-11-29T18:00:00.000Z'))))" &
p2=$!; sleep 1.5
w=$(waiting); [ "$w" = "1" ] && ok "8. second transaction is blocked on the row lock while the first is open (waiting=$w)" || bad "8. expected one waiting transaction, got $w"
wait $p1 $p2
r=$(ids); [ "$r" = "dev1,dev2" ] && ok "8. both concurrent sessions kept ($r)" || bad "8. concurrent sessions: got '$r'"

# old app and new app at the same time
reset_row '[{"id":"kept","completedAt":"2026-11-28T10:00:00.000Z","category":"Göğüs","exercises":[]}]'
tx "select t.upsert_as('$A', jsonb_build_object('v1','{}'::jsonb,'v2',jsonb_build_array(t.s('new1','2026-11-29T17:00:00.000Z')))); select pg_sleep(3)" &
p1=$!; sleep 1
tx "select t.upsert_as('$A', '{\"Göğüs\":[]}'::jsonb)" &   # old client, plain map
p2=$!; wait $p1 $p2
r=$(ids); [ "$r" = "kept,new1" ] && ok "8b. new + old client concurrently: nothing lost ($r)" || bad "8b. got '$r'"

# 9. the first transaction fails while the second waits
reset_row '[]'
psql -c "begin; select t.upsert_as('$A', jsonb_build_object('v1','{}'::jsonb,'v2',jsonb_build_array(t.s('rolled','2026-11-29T17:00:00.000Z')))); select pg_sleep(3); select 1/0; commit;" >/dev/null 2>&1 &
p1=$!; sleep 1
tx "select t.upsert_as('$A', jsonb_build_object('v1','{}'::jsonb,'v2',jsonb_build_array(t.s('after','2026-11-29T18:00:00.000Z'))))" &
p2=$!; wait $p1 || true; wait $p2
r=$(ids); [ "$r" = "after" ] && ok "9. failed transaction rolled back completely; waiting one applied on the committed row ($r)" || bad "9. got '$r'"

echo "== performance (365 sessions x 8 exercises x 4 sets)"
psql -Atc "select 'row bytes: ' || octet_length(logs::text) from public.user_data where id = '$A'" || true
psql -c "update public.user_data set logs = jsonb_build_object('v1','{}'::jsonb,'v2',
  (select jsonb_agg(jsonb_build_object('id','p'||g,'completedAt',to_char(timestamptz '2025-01-01' + g*interval '1 day','YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"'),'category','Göğüs',
   'exercises',(select jsonb_agg(jsonb_build_object('id','e'||x,'name','Exercise '||x,'sets',(select jsonb_agg(jsonb_build_object('weight','60','reps','10','type','working')) from generate_series(1,4)))) from generate_series(1,8) x)))
   from generate_series(1,365) g)) where id = '$A'" >/dev/null
psql -Atc "select 'row bytes with 365 sessions: ' || octet_length(logs::text) from public.user_data where id = '$A'"
ms=$(psql -At <<SQL | grep "^Time" | sed -n 2p
\timing on
begin;
select t.upsert_as('$A', (select logs from public.user_data where id = '$A'));
rollback;
SQL
)
echo "full-row upsert through the trigger (365 + 365 sessions merged): $ms"

echo "== rollback migration"
psql < "$DOWN" >/dev/null
n=$(psql -Atc "select count(*) from pg_trigger where tgname = 'user_data_preserve_workout_sessions'")
f=$(psql -Atc "select to_regprocedure('public.user_data_preserve_workout_sessions()') is null")
[ "$n" = "0" ] && [ "$f" = "t" ] && ok "rollback removes trigger and function" || bad "rollback left trigger=$n function_gone=$f"
reset_row '[{"id":"x","completedAt":"2026-11-28T10:00:00.000Z","category":"","exercises":[]}]'
psql -c "select t.upsert_as('$A', '{\"Göğüs\":[]}'::jsonb)" >/dev/null
r=$(ids); [ "$r" = "" ] && ok "control: WITHOUT the trigger an old client wipes v2 (the bug this migration fixes)" || bad "control got '$r'"
reset_row '[]'
tx "select t.upsert_as('$A', jsonb_build_object('v1','{}'::jsonb,'v2',jsonb_build_array(t.s('dev1','2026-11-29T17:00:00.000Z')))); select pg_sleep(3)" &
p1=$!; sleep 1
tx "select t.upsert_as('$A', jsonb_build_object('v1','{}'::jsonb,'v2',jsonb_build_array(t.s('dev2','2026-11-29T18:00:00.000Z'))))" &
p2=$!; wait $p1 $p2
r=$(ids); [ "$r" = "dev2" ] && ok "control: WITHOUT the trigger concurrent writes lose a session ($r)" || bad "control concurrent got '$r'"
psql < "$MIG" >/dev/null
n=$(psql -Atc "select count(*) from pg_trigger where tgname = 'user_data_preserve_workout_sessions'")
[ "$n" = "1" ] && ok "migration re-applies cleanly after rollback (idempotent)" || bad "re-apply"
psql < "$MIG" >/dev/null && ok "migration can be applied twice"

echo "== summary: passed=$PASS failed=$FAIL skipped=0"
[ "$FAIL" = "0" ]
