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
cleanup() { docker rm -f "$SRC" >/dev/null 2>&1 || true; docker network rm "$NET" >/dev/null 2>&1 || true; rm -rf "${SPY_DIR:-}"; }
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

zbin=$(command -v 7z || echo "$HOME/scoop/apps/7zip/current/7z.exe")
wp() { case "${OSTYPE:-}" in msys*|cygwin*) if [ -d "$1" ]; then (cd "$1" && pwd -W); else printf '%s/%s' "$(cd "$(dirname "$1")" && pwd -W)" "$(basename "$1")"; fi ;; *) printf '%s' "$1" ;; esac; }
URL="postgres://supabase_admin:fake-prod-pw@$SRC:5432/postgres"
sha() { printf '%s' "$1" | sha256sum | cut -c1-64; }

# 7-Zip spy, used as SEVENZIP in every case. It records each call's command line
# and the sha256 of the password line it received on stdin (never the password
# itself), then hands the same stdin to the real 7-Zip.
SPY_DIR=$(mktemp -d); SPY="$SPY_DIR/7z-spy.sh"
cat > "$SPY" <<'EOF'
#!/usr/bin/env bash
IFS= read -r line || true
printf '%s stdin_sha=%s argv=%s\n' "$1" "$(printf '%s' "$line" | sha256sum | cut -c1-64)" "$*" >> "$SPY_LOG"
printf '%s\n' "$line" | "$REAL_7Z" "$@"
EOF
chmod +x "$SPY"

# run_case <name> <expect: ok|fail> <message regex> [env assignments...]
# Script stdin: $CASE_STDIN if set (prompt tests), else just the connection string.
# Every case also checks: no 7-Zip call carried a password on its command line
# (only a bare "-p" for `a`, none for `x`), and the output does not contain it.
run_case() {
  local name=$1 expect=$2 regex=$3; shift 3
  local out_dir; out_dir=$(mktemp -d)
  local log code=0
  SPY_LOG="$SPY_DIR/$(date +%s%N).log"; : > "$SPY_LOG"
  log=$(printf '%s' "${CASE_STDIN:-$URL$'\n'}" | \
        env BACKUP_TEST_MODE=1 BACKUP_DOCKER_NET="$NET" BACKUP_TEST_ARCHIVE_PASSWORD=test-archive-pw \
            SEVENZIP="$SPY" REAL_7Z="$zbin" SPY_LOG="$SPY_LOG" \
            BACKUP_OUT_DIR="$out_dir" "$@" bash scripts/backup-user-data.sh 2>&1) || code=$?
  local archives; archives=$(find "$out_dir" -name '*.7z' | wc -l)
  local good=1
  if [ "$expect" = ok ]; then
    [ "$code" = 0 ] && [ "$archives" = 1 ] || good=0
  else
    [ "$code" != 0 ] && [ "$archives" = 0 ] || good=0
  fi
  grep -qE "$regex" <<<"$log" || good=0
  if grep -qE ' -p[^ ]| x .*-p( |$)' "$SPY_LOG"; then good=0; echo "    password-like 7-Zip argument:"; sed 's/^/    | /' "$SPY_LOG"; fi
  if [ -n "${CASE_PW:-}" ] && { grep -qF -- "$CASE_PW" <<<"$log" || grep -qF -- "$CASE_PW" "$SPY_LOG"; }; then
    good=0; echo "    the password appears in the output or a command line"
  fi
  if [ "$good" = 1 ]; then
    PASS=$((PASS+1)); echo "PASS: $name  (exit=$code, archives=$archives)"
  else
    FAIL=$((FAIL+1)); echo "FAIL: $name  (exit=$code, archives=$archives, expected $expect + /$regex/)"; echo "$log" | sed 's/^/    | /'
  fi
  LAST_LOG=$log; LAST_OUT=$out_dir
}
# check <label> <command...>: one PASS/FAIL line for a follow-up assertion on the last case.
check() { local label=$1; shift; if "$@"; then PASS=$((PASS+1)); echo "PASS: $label"; else FAIL=$((FAIL+1)); echo "FAIL: $label"; fi; }
# Exactly one `a` and one `x` call, and both received sha256(<password>) on stdin.
spy_ok() { [ "$(grep -c . "$SPY_LOG")" = 2 ] && grep -q '^a ' "$SPY_LOG" && grep -q '^x ' "$SPY_LOG" \
           && [ "$(grep -c "stdin_sha=$(sha "$1") " "$SPY_LOG")" = 2 ]; }
# `a` got a bare -p (reads the password from stdin); `x` got no -p at all (asks on stdin).
bare_p() { grep -qE '^a .*argv=a -t7z -mhe=on -p ' "$SPY_LOG" && ! grep -qE '^x .* -p' "$SPY_LOG"; }
no_7z_call() { [ ! -s "$SPY_LOG" ]; }
no_prod_read() { ! grep -q '^== 1\.' <<<"$LAST_LOG"; }
archive() { wp "$(ls "$LAST_OUT"/*.7z)"; }
opens_with() { local d rc=0; d=$(mktemp -d); printf '%s\n' "$1" | "$zbin" x -o"$(wp "$d")" "$(archive)" >/dev/null 2>&1 || rc=$?; rm -rf "$d"; return $rc; }
not_opens() { ! opens_with "$1"; }
names_hidden() {
  local listing; listing=$(printf 'wrong\n' | "$zbin" l "$(archive)" 2>&1 || true)
  ! grep -q '\.pgc' <<<"$listing" && printf '%s\n' "$1" | "$zbin" l -slt "$(archive)" 2>/dev/null | grep -q '^Method = .*7zAES'
}
# Tampering in the restored copy must not fire triggers (that would also change updated_at).
quiet="set session_replication_role = replica;"

run_case "1. everything identical -> backup OK" ok "BACKUP OK"
check "1c. test-mode password goes through the same stdin hand-over (bare -p, same password to a and x)" \
  eval 'spy_ok test-archive-pw && bare_p'
echo "$LAST_LOG" | grep -E "^(rows|row_md5)=|^restored: |^production: |check: OK|restore list" | sed 's/^/    /'
# The archive really holds the dump, the TOC and the manifest, and the manifest matches production.
mkdir "$LAST_OUT/x"
if ls "$LAST_OUT"/*.7z >/dev/null 2>&1 \
   && printf 'test-archive-pw\n' | "$zbin" x -o"$(wp "$LAST_OUT/x")" "$(wp "$(ls "$LAST_OUT"/*.7z)")" >/dev/null \
   && [ "$(ls "$LAST_OUT/x" | sed -E 's/gymbuddy-public-[0-9TZ]+//' | sort | tr '\n' ' ')" = ".manifest.txt .pgc .toc.txt " ] \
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

echo "== archive password: the real prompt path (no BACKUP_TEST_ARCHIVE_PASSWORD), answers piped in"
PW='Gym Buddy $ecret! #1 & "quotes" '\''single'\'' back\slash `tick` '
CASE_PW=$PW CASE_STDIN="$URL"$'\n'"$PW"$'\n'"$PW"$'\n' \
  run_case "18. prompt: one password (+confirmation) with spaces and \$ ! # & \" ' \ \` -> BACKUP OK" ok "BACKUP OK" \
  BACKUP_TEST_ARCHIVE_PASSWORD=
check "18b. 7-Zip called exactly twice (a, x), both got the SAME password on stdin" spy_ok "$PW"
check "18c. 'a' got a bare -p, 'x' none: the password is never on a command line" bare_p
check "18d. the archive opens with that exact password (spaces, symbols, backslash, trailing space kept)" opens_with "$PW"
check "18e. the archive does not open with the trailing space trimmed" not_opens "${PW% }"
check "18f. AES-256 (7zAES) with encrypted file names: nothing listed without the password" names_hidden "$PW"
CASE_PW=$PW CASE_STDIN="$URL"$'\n'"$PW"$'\n'"$PW"$'\n'"SHOULD-NEVER-BE-READ"$'\n' \
  run_case "19. asked once: input after the two answers is never consumed by 7-Zip" ok "BACKUP OK" \
  BACKUP_TEST_ARCHIVE_PASSWORD=
check "19b. both 7-Zip calls still got the password, not the leftover input" spy_ok "$PW"

CASE_STDIN="$URL"$'\n\n\n' \
  run_case "20. empty password -> refused" fail "archive password is empty" BACKUP_TEST_ARCHIVE_PASSWORD=
check "20b. ...before production is read, and no 7-Zip call" eval "no_prod_read && no_7z_call"
CASE_PW='first-password' CASE_STDIN="$URL"$'\n'"first-password"$'\n'"second-password"$'\n' \
  run_case "21. confirmation differs -> refused" fail "do not match" BACKUP_TEST_ARCHIVE_PASSWORD=
check "21b. ...before production is read, and no 7-Zip call" eval "no_prod_read && no_7z_call"
CASE_STDIN="$URL"$'\n' \
  run_case "22. no password entered (input ends) -> refused" fail "no archive password entered" BACKUP_TEST_ARCHIVE_PASSWORD=
CASE_STDIN="$URL"$'\n'"şifre-ğüç"$'\n'"şifre-ğüç"$'\n' \
  run_case "23. non-ASCII password -> refused (7-Zip reads stdin in the console code page)" fail "printable ASCII only" \
  BACKUP_TEST_ARCHIVE_PASSWORD=
check "23b. ...before production is read" no_prod_read
CASE_PW=$PW CASE_STDIN="$URL"$'\n'"$PW"$'\n'"$PW"$'\n' \
  run_case "24. wrong password at verification -> FAIL, archive deleted" fail "could not be extracted \(wrong password" \
  BACKUP_TEST_ARCHIVE_PASSWORD= BACKUP_TEST_VERIFY_PASSWORD=not-the-password
run_case "25. verification-password hook without test mode is refused" fail "is a test hook" \
  BACKUP_TEST_MODE= BACKUP_TEST_VERIFY_PASSWORD=x

echo "== summary: passed=$PASS failed=$FAIL"
[ "$FAIL" = 0 ] && echo "BACKUP TEST: PASS" || { echo "BACKUP TEST: FAIL"; exit 1; }
