#!/usr/bin/env bash
# Tests scripts/backup-user-data.sh end to end against a FAKE "production": a
# local container with the production schema, the trigger, production-like
# ownership (postgres) and synthetic rows. Never connects to production.
#
# Each case runs the real backup script. Faults are injected through its test
# hooks (BACKUP_TEST_*), mostly into the restored copy after the restore, so the
# comparison has to catch them. A case passes only if the script's exit code,
# its message and the presence/absence of the archive are all as expected.
set -euo pipefail
cd "$(dirname "$0")/.."
NET=gb-backup-test-net-$$; SRC=gb-fake-prod-$$
IMAGE=public.ecr.aws/supabase/postgres:17.11.0.004
A=11111111-1111-1111-1111-111111111111
B=22222222-2222-2222-2222-222222222222
C=33333333-3333-3333-3333-333333333333
PASS=0; FAIL=0
cleanup() { docker rm -f "$SRC" >/dev/null 2>&1 || true; docker network rm "$NET" >/dev/null 2>&1 || true; }
trap cleanup EXIT

docker network create "$NET" >/dev/null
docker run -d --rm --name "$SRC" --network "$NET" -e POSTGRES_PASSWORD=fake-prod-pw "$IMAGE" >/dev/null
for _ in $(seq 1 60); do docker exec "$SRC" pg_isready -U postgres -h localhost >/dev/null 2>&1 && break; sleep 2; done; sleep 5
P() { docker exec -i "$SRC" psql -X -q -v ON_ERROR_STOP=1 -U supabase_admin -d postgres "$@"; }
P < supabase/tests/baseline_user_data.sql >/dev/null 2>&1
P < supabase/migrations/20261130120000_preserve_workout_sessions.sql >/dev/null 2>&1
# Production sessions do not have auth on the search_path (postgres: "$user", public, extensions),
# while supabase_admin in the restore container does. Mimic that, so name qualification
# in deparsed definitions (auth.uid() vs uid()) differs exactly as it does for real.
P -c "alter role supabase_admin set search_path = \"\$user\", public, extensions;" >/dev/null
# Production objects are owned by postgres, not supabase_admin.
P -c "alter table public.user_data owner to postgres;
      alter function public.set_updated_at() owner to postgres;
      alter function public.user_data_preserve_workout_sessions() owner to postgres;" >/dev/null
P >/dev/null <<SQL
insert into auth.users (id) values ('$A'), ('$B'), ('$C');
insert into public.user_data (id, profile, logs, water_data, created_at) values
  ('$A', '{"name":"Çağrı Öğün","weight":72.50,"goals":["güç","dayanıklılık"]}',
         '{"v1":{"Göğüs":[{"id":"e1","name":"Bench Press","sets":[{"weight":"60","reps":"10"}]}]},"v2":[{"id":"s1","completedAt":"2026-11-29T17:00:00.000Z","category":"Göğüs","exercises":[]}]}',
         '{"2026-11-29":{"ml":1750}}', '2026-11-01 10:00:00.123456+00'),
  ('$B', '{}', '{"v1":{},"v2":[]}', '{}', '2026-11-02 11:30:00.000001+00'),
  ('$C', '{"note":"emoji 💪 and \"quotes\""}', '{"v1":{},"v2":[],"v2_deleted":["s9"]}', '{"x":1e3}', '2026-11-03 12:00:00+00');
SQL

# run_case <name> <expect: ok|fail> <message regex> [env assignments...]
run_case() {
  local name=$1 expect=$2 regex=$3; shift 3
  local out_dir; out_dir=$(mktemp -d)
  local log code=0
  log=$(echo "postgres://supabase_admin:fake-prod-pw@$SRC:5432/postgres" | \
        env BACKUP_TEST_MODE=1 BACKUP_DOCKER_NET="$NET" BACKUP_TEST_ARCHIVE_PASSWORD=test-archive-pw \
            BACKUP_OUT_DIR="$out_dir" "$@" bash scripts/backup-user-data.sh 2>&1) || code=$?
  local archives; archives=$(find "$out_dir" -name '*.7z' | wc -l)
  local good=1
  if [ "$expect" = ok ]; then
    [ "$code" = 0 ] && [ "$archives" = 1 ] || good=0
  else
    [ "$code" != 0 ] && [ "$archives" = 0 ] || good=0
  fi
  grep -qE "$regex" <<<"$log" || good=0
  if [ "$good" = 1 ]; then
    PASS=$((PASS+1)); echo "PASS: $name  (exit=$code, archives=$archives)"
  else
    FAIL=$((FAIL+1)); echo "FAIL: $name  (exit=$code, archives=$archives, expected $expect + /$regex/)"; echo "$log" | sed 's/^/    | /'
  fi
  LAST_LOG=$log; LAST_OUT=$out_dir
}
# Tampering in the restored copy must not fire triggers (that would also change updated_at).
quiet="set session_replication_role = replica;"

run_case "1. everything identical -> backup OK" ok "BACKUP OK"
echo "$LAST_LOG" | grep -E "^(rows|row_md5)=|^restored: |^production: |check: OK|restore list" | sed 's/^/    /'
# The archive really holds the dump, the TOC and the manifest, and the manifest matches production.
mkdir "$LAST_OUT/x"; zbin=$(command -v 7z || echo "$HOME/scoop/apps/7zip/current/7z.exe")
wp() { case "${OSTYPE:-}" in msys*|cygwin*) if [ -d "$1" ]; then (cd "$1" && pwd -W); else printf '%s/%s' "$(cd "$(dirname "$1")" && pwd -W)" "$(basename "$1")"; fi ;; *) printf '%s' "$1" ;; esac; }
if ls "$LAST_OUT"/*.7z >/dev/null 2>&1    && "$zbin" x -ptest-archive-pw -o"$(wp "$LAST_OUT/x")" "$(wp "$(ls "$LAST_OUT"/*.7z)")" >/dev/null    && [ "$(ls "$LAST_OUT/x" | sed -E 's/gymbuddy-public-[0-9TZ]+//' | sort | tr '\n' ' ')" = ".manifest.txt .pgc .toc.txt " ] \
   && grep -q '^rows=3$' "$LAST_OUT"/x/*.manifest.txt && grep -q '^policies=4$' "$LAST_OUT"/x/*.manifest.txt; then
  PASS=$((PASS+1)); echo "PASS: 1b. archive contents (dump, TOC, manifest with rows=3, policies=4)"
else
  FAIL=$((FAIL+1)); echo "FAIL: 1b. archive contents"; ls -la "$LAST_OUT/x"
fi

run_case "2. logs changed -> FAIL (names the logs column only)" fail "^-column_md5 logs=" \
  BACKUP_TEST_TAMPER_SQL="$quiet update public.user_data set logs = jsonb_set(logs, '{v1,extra}', '1') where id = '$A';"
if grep -qE '^-column_md5 (updated_at|created_at|profile|water_data|id)=' <<<"$LAST_LOG"; then
  FAIL=$((FAIL+1)); echo "FAIL: 2b. only logs reported"; else PASS=$((PASS+1)); echo "PASS: 2b. only the logs column is reported"; fi
run_case "3. updated_at changed by 1 microsecond -> FAIL" fail "^-column_md5 updated_at=" \
  BACKUP_TEST_TAMPER_SQL="$quiet update public.user_data set updated_at = updated_at + interval '1 microsecond' where id = '$B';"
run_case "4. created_at changed by 1 microsecond -> FAIL" fail "^-column_md5 created_at=" \
  BACKUP_TEST_TAMPER_SQL="$quiet update public.user_data set created_at = created_at + interval '1 microsecond' where id = '$C';"
run_case "5. policy missing -> FAIL" fail "^-policy user_data_delete_own " \
  BACKUP_TEST_TAMPER_SQL="drop policy user_data_delete_own on public.user_data;"
run_case "6. trigger missing -> FAIL" fail "^-trigger user_data_preserve_workout_sessions " \
  BACKUP_TEST_TAMPER_SQL="drop trigger user_data_preserve_workout_sessions on public.user_data;"
run_case "7. constraint changed (same name, other definition) -> FAIL" fail "^\+constraint user_data_size_limit " \
  BACKUP_TEST_TAMPER_SQL="alter table public.user_data drop constraint user_data_size_limit,
    add constraint user_data_size_limit check (octet_length(logs::text) < 2000000);"
run_case "8. restore fails -> FAIL" fail "restore \(schema \+ rows\) reported an error" \
  BACKUP_TEST_PRE_RESTORE_SQL="create table public.user_data (x int);"
run_case "9. encrypted archive damaged -> FAIL, archive deleted" fail "could not be extracted" \
  BACKUP_TEST_CORRUPT_ARCHIVE=1
run_case "10. production changes during the dump -> FAIL" fail "changed while it was being dumped" \
  BACKUP_TEST_AFTER_DUMP_SQL="update public.user_data set water_data = '{\"ml\":1}' where id = '$B';"
run_case "11. extra grant to anon -> FAIL" fail "^\+grant table anon SELECT" \
  BACKUP_TEST_TAMPER_SQL="grant select on public.user_data to anon;"
run_case "12. extra index -> FAIL" fail "^\+index CREATE INDEX" \
  BACKUP_TEST_TAMPER_SQL="create index user_data_extra on public.user_data (created_at);"
run_case "13. RLS disabled -> FAIL" fail "^\+rls enabled=false" \
  BACKUP_TEST_TAMPER_SQL="alter table public.user_data disable row level security;"
run_case "14. function body changed -> FAIL" fail "^\+function public\.set_updated_at\(\) " \
  BACKUP_TEST_TAMPER_SQL="create or replace function public.set_updated_at() returns trigger language plpgsql set search_path = '' as \$\$ begin return new; end; \$\$;"
run_case "15. a row missing -> FAIL" fail "^\+rows=2" \
  BACKUP_TEST_TAMPER_SQL="delete from public.user_data where id = '$C';"
run_case "16. column type changed -> FAIL" fail "^\+column 4 water_data json " \
  BACKUP_TEST_TAMPER_SQL="alter table public.user_data drop constraint user_data_water_object, drop constraint user_data_size_limit;
    alter table public.user_data alter column water_data type json using water_data::json;"
run_case "17. test hook without test mode is refused" fail "is a test hook" \
  BACKUP_TEST_MODE= BACKUP_TEST_TAMPER_SQL="select 1;"

echo "== summary: passed=$PASS failed=$FAIL"
[ "$FAIL" = 0 ] && echo "BACKUP TEST: PASS" || { echo "BACKUP TEST: FAIL"; exit 1; }
