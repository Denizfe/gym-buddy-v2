#!/usr/bin/env bash
# Encrypted backup of the production `public` schema (public.user_data rows,
# constraints, indexes, RLS policies, grants, triggers, functions), verified by
# a full restore into a throw-away local container.
#
# Run it YOURSELF in Git Bash (it asks for secrets interactively):
#   bash scripts/backup-user-data.sh
#
# * You paste the Session pooler connection string, including the database password,
#   from Supabase → gym-buddy-ai → Connect → "Session pooler". It is not
#   stored, not printed and not written to disk.
# * The script asks you ONCE for an archive password (typed twice to confirm,
#   hidden) before it reads anything from production. It is handed to 7-Zip on
#   stdin, never as a command-line argument, both for creating the archive and
#   for extracting it again (AES-256, file names encrypted too). Printable ASCII
#   only: 7-Zip reads stdin in the console code page, so a non-ASCII password
#   could later fail in the 7-Zip window. Keep it in your password manager.
# * Reads production only (pg_dump, SELECTs). Nothing in production is changed.
# * Prints counts, md5 checksums and schema definitions only, never row contents.
#
# The backup counts as valid only if the script ends with "BACKUP OK". It stops
# with exit code 1, and leaves no archive behind, if:
#   * production changed while it was being dumped (checksum before != after),
#   * the restore reports any error,
#   * any row or column differs after the restore (checksum over all columns),
#   * columns, constraints, indexes, RLS, policies, triggers, functions or
#     grants differ after the restore,
#   * the encrypted archive cannot be extracted again to identical files.
set -euo pipefail
cd "$(dirname "$0")/.."

REF=ksxjmzesbwaijiocwbwx
PG_IMAGE=postgres:17-alpine                                # pg_dump 17.11
SB_IMAGE=public.ecr.aws/supabase/postgres:17.11.0.004      # for the restore test
DATA_SQL=scripts/sql/backup-data-checksum.sql
SCHEMA_SQL=scripts/sql/backup-schema-manifest.sql
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
NAME="gymbuddy-public-$STAMP"
RESTORE=gb-restore-test-$$

# Windows path for docker -v and 7-Zip. Uses bash's own `pwd -W`, not an external
# cygpath: another MSYS installation on PATH (e.g. Anaconda's Library/usr/bin)
# maps /tmp somewhere else, and the dump then lands in a folder this shell never sees.
winpath() {
  case "${OSTYPE:-}" in
    msys*|cygwin*)
      if [ -d "$1" ]; then (cd "$1" && pwd -W)
      else printf '%s/%s' "$(cd "$(dirname "$1")" && pwd -W)" "$(basename "$1")"; fi ;;
    *) printf '%s' "$1" ;;
  esac
}
fail() { echo "BACKUP FAILED: $*"; exit 1; }

if [ -n "${SEVENZIP:-}" ]; then :
elif command -v 7z >/dev/null 2>&1; then SEVENZIP=7z
else SEVENZIP="$HOME/scoop/apps/7zip/current/7z.exe"; fi
OUT_DIR="${BACKUP_OUT_DIR:-$HOME/.gymbuddy-backups}"

# Test hooks, honoured only with BACKUP_TEST_MODE=1 (scripts/backup-user-data.test.sh).
TEST="${BACKUP_TEST_MODE:-}"
for v in BACKUP_DOCKER_NET BACKUP_TEST_ARCHIVE_PASSWORD BACKUP_TEST_VERIFY_PASSWORD BACKUP_TEST_AFTER_DUMP_SQL \
         BACKUP_TEST_PRE_RESTORE_SQL BACKUP_TEST_TAMPER_SQL BACKUP_TEST_CORRUPT_ARCHIVE; do
  if [ -n "${!v:-}" ] && [ -z "$TEST" ]; then fail "$v is a test hook and needs BACKUP_TEST_MODE=1"; fi
done

read -rsp "Session pooler connection string (input hidden): " PGURL; echo
if [ -z "$TEST" ]; then
  case "$PGURL" in *"$REF"*) ;; *) fail "the connection string is not for project $REF" ;; esac
fi
NET=(); [ -n "${BACKUP_DOCKER_NET:-}" ] && NET=(--network "$BACKUP_DOCKER_NET")

# Archive password: asked once (plus a confirmation) before production is read,
# so a typo cannot cost a dump. IFS= keeps leading and trailing spaces. The test
# suite either pipes its answers into these same prompts or, with
# BACKUP_TEST_ARCHIVE_PASSWORD, skips only the prompt; both then use the same
# stdin hand-over to 7-Zip (seven_create / seven_extract below).
if [ -n "$TEST" ] && [ -n "${BACKUP_TEST_ARCHIVE_PASSWORD:-}" ]; then
  ARCHIVE_PASSWORD=$BACKUP_TEST_ARCHIVE_PASSWORD
else
  IFS= read -rsp "Archive password (input hidden): " ARCHIVE_PASSWORD || fail "no archive password entered"; echo >&2
  IFS= read -rsp "Repeat the archive password: " pw_confirm || fail "no archive password confirmation entered"; echo >&2
  if [ "$ARCHIVE_PASSWORD" != "$pw_confirm" ]; then
    unset ARCHIVE_PASSWORD pw_confirm; fail "the two archive passwords do not match. Nothing was read or saved."
  fi
  unset pw_confirm
fi
[ -n "$ARCHIVE_PASSWORD" ] || fail "the archive password is empty. Nothing was read or saved."
if printf '%s' "$ARCHIVE_PASSWORD" | LC_ALL=C grep -q '[^ -~]'; then
  unset ARCHIVE_PASSWORD
  fail "use printable ASCII only in the archive password (letters, digits, spaces, symbols). Nothing was read or saved."
fi
VERIFY_PASSWORD=$ARCHIVE_PASSWORD
[ -n "${BACKUP_TEST_VERIFY_PASSWORD:-}" ] && VERIFY_PASSWORD=$BACKUP_TEST_VERIFY_PASSWORD

# The password reaches 7-Zip only on stdin. printf is a shell builtin, so the
# password is in no process's command line. `a -p` reads one line from stdin;
# `x` without -p asks for an encrypted archive's password on stdin
# (`x -p` would mean "empty password" and not ask at all).
seven_create()  { printf '%s\n' "$ARCHIVE_PASSWORD" | "$SEVENZIP" a -t7z -mhe=on -p "$@"; }
seven_extract() { printf '%s\n' "$VERIFY_PASSWORD"  | "$SEVENZIP" x "$@"; }

mkdir -p "$OUT_DIR"
if command -v icacls >/dev/null 2>&1; then
  icacls "$(winpath "$OUT_DIR")" /inheritance:r /grant:r "$USERNAME:(OI)(CI)F" >/dev/null
else
  chmod 700 "$OUT_DIR"
fi
# Plaintext work files live inside the access-restricted backup folder, never in a
# shared temp directory, and are removed on exit (also on error or Ctrl+C).
WORK=$(mktemp -d "$OUT_DIR/.work.XXXXXX")
cleanup() { docker rm -f "$RESTORE" >/dev/null 2>&1 || true; rm -rf "$WORK" 2>/dev/null || true; }
trap cleanup EXIT

# psql against production (read-only statements only), SQL from stdin.
src_sql() { docker run --rm -i "${NET[@]}" -e PGURL="$PGURL" "$PG_IMAGE" psql "$PGURL" -X -q -A -t -v ON_ERROR_STOP=1 -f -; }
# psql inside the throw-away restore container.
# MSYS_NO_PATHCONV: Git Bash must not rewrite container paths such as /in/dump.pgc.
R() { MSYS_NO_PATHCONV=1 docker exec -i "$RESTORE" "$@"; }
dst_sql() { R psql -X -q -A -t -v ON_ERROR_STOP=1 -U supabase_admin -d postgres -f -; }

echo "== 1. production checksum before the dump (all columns, no contents printed)"
src_sql < "$DATA_SQL" > "$WORK/src-data-before.txt" || fail "could not read production"
head -n 2 "$WORK/src-data-before.txt"

echo "== 2. dump (read-only)"
docker run --rm "${NET[@]}" -e PGURL="$PGURL" -v "$(winpath "$WORK"):/out" "$PG_IMAGE" \
  sh -c 'pg_dump "$PGURL" --format=custom --schema=public --file=/out/dump.pgc && pg_restore --list /out/dump.pgc > /out/toc.txt' \
  || fail "pg_dump failed"
grep -E "TABLE public user_data|TABLE DATA public user_data|POLICY public user_data|CONSTRAINT public user_data|TRIGGER public user_data|FUNCTION public|ROW SECURITY public user_data|ACL public TABLE user_data" "$WORK/toc.txt" \
  | sed -E 's/^[0-9]+; [0-9]+ [0-9]+ //' | sort | uniq -c

if [ -n "${BACKUP_TEST_AFTER_DUMP_SQL:-}" ]; then printf '%s\n' "$BACKUP_TEST_AFTER_DUMP_SQL" | src_sql >/dev/null; fi

echo "== 3. production checksum after the dump, and schema manifest"
src_sql < "$DATA_SQL" > "$WORK/src-data.txt" || fail "could not read production"
src_sql < "$SCHEMA_SQL" > "$WORK/src-schema.txt" || fail "could not read the production catalog"
unset PGURL
if ! cmp -s "$WORK/src-data-before.txt" "$WORK/src-data.txt"; then
  fail "production data changed while it was being dumped. Nothing was saved; run the script again."
fi
echo "unchanged during the dump: OK"

echo "== 4. restore into a throw-away local container"
docker run -d --rm --name "$RESTORE" -e POSTGRES_PASSWORD=local-test-only -v "$(winpath "$WORK"):/in:ro" "$SB_IMAGE" >/dev/null
for _ in $(seq 1 60); do R pg_isready -U postgres -h localhost >/dev/null 2>&1 && break; sleep 2; done; sleep 5
# The image grants anon/authenticated/service_role everything on new objects in
# public (default privileges of supabase_admin). Remove that, so the restored
# grants are exactly the ones in the dump; otherwise the grant comparison would
# (correctly) fail.
dst_sql >/dev/null <<'SQL'
alter default privileges for role supabase_admin in schema public revoke all on tables from postgres, anon, authenticated, service_role;
alter default privileges for role supabase_admin in schema public revoke all on sequences from postgres, anon, authenticated, service_role;
alter default privileges for role supabase_admin in schema public revoke all on functions from postgres, anon, authenticated, service_role;
SQL
if [ -n "${BACKUP_TEST_PRE_RESTORE_SQL:-}" ]; then printf '%s\n' "$BACKUP_TEST_PRE_RESTORE_SQL" | dst_sql >/dev/null; fi

# Restore list: everything in the dump except the CREATE SCHEMA public entry and its
# comment, because every Postgres database already has schema public (the only
# entries skipped on purpose, so no error has to be tolerated). Each section runs
# in one transaction and stops at the first error.
grep -vE '^[0-9]+; [0-9]+ [0-9]+ (SCHEMA - public|COMMENT - SCHEMA public) ' "$WORK/toc.txt" > "$WORK/restore.list"
skipped=$(grep -cE '^[0-9]+; [0-9]+ [0-9]+ (SCHEMA - public|COMMENT - SCHEMA public) ' "$WORK/toc.txt" || true)
echo "restore list: $(grep -cE '^[0-9]+;' "$WORK/restore.list") entries (skipped on purpose: $skipped, CREATE/COMMENT SCHEMA public)"
restore() { R pg_restore -U supabase_admin -d postgres --no-owner --single-transaction --exit-on-error -L /in/restore.list "$@" /in/dump.pgc; }
restore --section=pre-data --section=data || fail "restore (schema + rows) reported an error. Backup NOT valid."
# FK to auth.users: stub auth rows for the restored ids (local container only).
printf '%s\n' "insert into auth.users (id) select id from public.user_data on conflict do nothing;" | dst_sql >/dev/null \
  || fail "could not prepare auth.users in the restore container"
restore --section=post-data || fail "restore (constraints, triggers, policies) reported an error. Backup NOT valid."
echo "restore: OK (no errors)"

if [ -n "${BACKUP_TEST_TAMPER_SQL:-}" ]; then printf '%s\n' "$BACKUP_TEST_TAMPER_SQL" | dst_sql >/dev/null; fi

echo "== 5. compare production and the restored copy"
dst_sql < "$DATA_SQL" > "$WORK/dst-data.txt" || fail "could not read the restored copy"
dst_sql < "$SCHEMA_SQL" > "$WORK/dst-schema.txt" || fail "could not read the restored catalog"
grep -E '^(rows|row_md5)=' "$WORK/dst-data.txt" | sed 's/^/restored: /'
grep -E '^(constraints|indexes|policies|triggers|functions)=|^rls ' "$WORK/src-schema.txt" | sed 's/^/production: /'
problems=0
if ! diff -u --label production --label restored "$WORK/src-data.txt" "$WORK/dst-data.txt"; then
  echo "DATA MISMATCH: row count or column checksum differs (lines above)."; problems=1
fi
if ! diff -u --label production --label restored "$WORK/src-schema.txt" "$WORK/dst-schema.txt"; then
  echo "SCHEMA/SECURITY MISMATCH: definitions differ (lines above)."; problems=1
fi
[ "$problems" = 0 ] || fail "the restored copy is not identical. Backup NOT valid; nothing was saved."
echo "restore check: OK (rows, all columns, schema, RLS, policies, triggers, functions, grants identical)"

echo "== 6. encrypt (7-Zip AES-256, file names hidden)"
mv "$WORK/dump.pgc" "$WORK/$NAME.pgc"
cp "$WORK/toc.txt" "$WORK/$NAME.toc.txt"
cat "$WORK/src-data.txt" "$WORK/src-schema.txt" > "$WORK/$NAME.manifest.txt"
FILES=("$NAME.pgc" "$NAME.toc.txt" "$NAME.manifest.txt")
ARCHIVE="$OUT_DIR/$NAME.7z"
( cd "$WORK" && seven_create "$(winpath "$ARCHIVE")" "${FILES[@]}" >/dev/null ) \
  || { rm -f "$ARCHIVE"; fail "7-Zip could not create the archive"; }
if [ -n "${BACKUP_TEST_CORRUPT_ARCHIVE:-}" ]; then
  size=$(wc -c < "$ARCHIVE")
  printf 'corrupted-by-test' | dd of="$ARCHIVE" bs=1 seek=$((size / 2)) conv=notrunc status=none
fi

echo "== 7. verify the archive (extract again and compare every file)"
mkdir "$WORK/verify"
if ! seven_extract -o"$(winpath "$WORK/verify")" "$(winpath "$ARCHIVE")" >/dev/null; then
  unset ARCHIVE_PASSWORD VERIFY_PASSWORD; rm -f "$ARCHIVE"; fail "the encrypted archive could not be extracted (wrong password or damaged). It was deleted."
fi
for f in "${FILES[@]}"; do
  cmp -s "$WORK/$f" "$WORK/verify/$f" || { rm -f "$ARCHIVE"; fail "$f differs after extraction. The archive was deleted."; }
done
unset ARCHIVE_PASSWORD VERIFY_PASSWORD
echo "archive check: OK (extracted, ${#FILES[@]} files byte-identical)"
sha256sum "$ARCHIVE"
echo "BACKUP OK: $ARCHIVE (plaintext dump removed). Copy it to your encrypted USB too."
