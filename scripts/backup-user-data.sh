#!/usr/bin/env bash
# Encrypted backup of the production `public` schema (public.user_data rows,
# constraints, indexes, RLS policies, grants, triggers, functions), with an
# automatic restore test in a throw-away local container.
#
# Run it YOURSELF in Git Bash (it asks for secrets interactively):
#   bash scripts/backup-user-data.sh
#
# * You paste the Session pooler connection string, including the database password,
#   from Supabase → gym-buddy-ai → Connect → "Session pooler". It is not
#   stored, not printed and not written to disk.
# * 7-Zip asks you for an archive password (AES-256, file names encrypted too).
#   Keep that password in your password manager.
# * Reads production only (pg_dump). Nothing in production is changed.
# * Prints counts and checksums only, never row contents.
set -euo pipefail
cd "$(dirname "$0")/.."

REF=ksxjmzesbwaijiocwbwx
PG_IMAGE=postgres:17-alpine                                # pg_dump 17.11
SB_IMAGE=public.ecr.aws/supabase/postgres:17.11.0.004      # for the restore test
SEVENZIP="${SEVENZIP:-$HOME/scoop/apps/7zip/current/7z.exe}"
OUT_DIR="${BACKUP_OUT_DIR:-$USERPROFILE/.gymbuddy-backups}"
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
NAME="gymbuddy-public-$STAMP"

read -rsp "Session pooler connection string (input hidden): " PGURL; echo
# Test hooks (scripts/backup-user-data.test.sh only): another database, a docker network, an archive password.
if [ -z "${BACKUP_TEST_MODE:-}" ]; then
  case "$PGURL" in *"$REF"*) ;; *) echo "Refusing: the connection string is not for project $REF"; exit 1 ;; esac
fi
NET=(); [ -n "${BACKUP_DOCKER_NET:-}" ] && NET=(--network "$BACKUP_DOCKER_NET")
ZPASS=(-p); [ -n "${BACKUP_TEST_MODE:-}" ] && ZPASS=(-p"$BACKUP_TEST_ARCHIVE_PASSWORD")

mkdir -p "$OUT_DIR"
icacls "$(cygpath -w "$OUT_DIR")" /inheritance:r /grant:r "$USERNAME:(OI)(CI)F" >/dev/null
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"; docker rm -f gb-restore-test >/dev/null 2>&1 || true' EXIT

echo "== 1. dump (read-only)"
docker run --rm "${NET[@]}" -e PGURL="$PGURL" -v "$(cygpath -w "$WORK"):/out" "$PG_IMAGE" \
  sh -c 'pg_dump "$PGURL" --format=custom --schema=public --file=/out/dump.pgc && pg_restore --list /out/dump.pgc > /out/toc.txt'
grep -E "TABLE public user_data|TABLE DATA public user_data|POLICY public user_data|CONSTRAINT public user_data|TRIGGER public user_data|FUNCTION public set_updated_at|ROW SECURITY public user_data|ACL public TABLE user_data" "$WORK/toc.txt" \
  | sed -E 's/^[0-9]+; [0-9]+ [0-9]+ //' | sort | uniq -c

echo "== 2. production checksum (no contents printed)"
CHECK_SQL="select count(*) || ' ' || coalesce(md5(string_agg(id::text || profile::text || logs::text || water_data::text, '|' order by id)), '-') from public.user_data"
PROD_SUM=$(docker run --rm "${NET[@]}" -e PGURL="$PGURL" "$PG_IMAGE" psql "$PGURL" -Atc "$CHECK_SQL")
echo "rows+md5 (production): $PROD_SUM"
unset PGURL

echo "== 3. restore test in a throw-away local container"
docker run -d --rm --name gb-restore-test -e POSTGRES_PASSWORD=local-test-only -v "$(cygpath -w "$WORK"):/in:ro" "$SB_IMAGE" >/dev/null
for _ in $(seq 1 60); do docker exec gb-restore-test pg_isready -U postgres -h localhost >/dev/null 2>&1 && break; sleep 2; done; sleep 5
R() { docker exec gb-restore-test "$@"; }
R pg_restore -U supabase_admin -d postgres --no-owner --section=pre-data --section=data /in/dump.pgc 2>&1 | grep -v "already exists" || true
# FK to auth.users: create stub auth rows for the restored ids (local container only)
R psql -U supabase_admin -d postgres -qc "insert into auth.users (id) select id from public.user_data on conflict do nothing"
R pg_restore -U supabase_admin -d postgres --no-owner --section=post-data /in/dump.pgc
LOCAL_SUM=$(R psql -U supabase_admin -d postgres -Atc "$CHECK_SQL")
echo "rows+md5 (restored):   $LOCAL_SUM"
R psql -U supabase_admin -d postgres -Atc "select 'policies=' || count(*) from pg_policies where tablename = 'user_data'
  union all select 'constraints=' || count(*) from pg_constraint where conrelid = 'public.user_data'::regclass
  union all select 'triggers=' || string_agg(tgname, ',') from pg_trigger where tgrelid = 'public.user_data'::regclass and not tgisinternal
  union all select 'rls=' || relrowsecurity from pg_class where oid = 'public.user_data'::regclass"
[ "$PROD_SUM" = "$LOCAL_SUM" ] || { echo "RESTORE CHECK FAILED: checksum differs. Backup NOT valid."; exit 1; }
echo "restore check: OK (row count and checksum identical)"

echo "== 4. encrypt (7-Zip AES-256, asks for a password twice)"
cp "$WORK/toc.txt" "$WORK/$NAME.toc.txt"; mv "$WORK/dump.pgc" "$WORK/$NAME.pgc"
echo "$PROD_SUM" > "$WORK/$NAME.checksum.txt"
"$SEVENZIP" a -t7z -mhe=on "${ZPASS[@]}" "$(cygpath -w "$OUT_DIR/$NAME.7z")" "$(cygpath -w "$WORK/$NAME.pgc")" "$(cygpath -w "$WORK/$NAME.toc.txt")" "$(cygpath -w "$WORK/$NAME.checksum.txt")" >/dev/null
"$SEVENZIP" t "${ZPASS[@]}" "$(cygpath -w "$OUT_DIR/$NAME.7z")" >/dev/null && echo "archive test: OK"
sha256sum "$OUT_DIR/$NAME.7z"
echo "Backup: $OUT_DIR/$NAME.7z  (plaintext dump removed). Copy it to your encrypted USB too."
