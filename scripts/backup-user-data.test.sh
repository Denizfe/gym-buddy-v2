#!/usr/bin/env bash
# Exercises scripts/backup-user-data.sh end to end against a FAKE "production":
# a local container with the production schema, the trigger and synthetic rows.
set -euo pipefail
cd "$(dirname "$0")/.."
NET=gb-backup-test-net; SRC=gb-fake-prod
IMAGE=public.ecr.aws/supabase/postgres:17.11.0.004
OUT=$(mktemp -d)
cleanup() { docker rm -f $SRC >/dev/null 2>&1 || true; docker network rm $NET >/dev/null 2>&1 || true; rm -rf "$OUT"; }
trap cleanup EXIT
docker network create $NET >/dev/null
docker run -d --rm --name $SRC --network $NET -e POSTGRES_PASSWORD=fake-prod-pw $IMAGE >/dev/null
for _ in $(seq 1 60); do docker exec $SRC pg_isready -U postgres -h localhost >/dev/null 2>&1 && break; sleep 2; done; sleep 5
P() { docker exec -i $SRC psql -X -q -v ON_ERROR_STOP=1 -U supabase_admin -d postgres "$@"; }
P < supabase/tests/baseline_user_data.sql >/dev/null 2>&1
P < supabase/migrations/20261130120000_preserve_workout_sessions.sql >/dev/null
P -c "insert into auth.users (id) values ('11111111-1111-1111-1111-111111111111'), ('22222222-2222-2222-2222-222222222222');
      insert into public.user_data (id, logs) values
        ('11111111-1111-1111-1111-111111111111', '{\"v1\":{\"Göğüs\":[]},\"v2\":[{\"id\":\"s1\",\"completedAt\":\"2026-11-29T17:00:00.000Z\"}]}'),
        ('22222222-2222-2222-2222-222222222222', '{\"v1\":{},\"v2\":[]}');" >/dev/null
echo "postgres://supabase_admin:fake-prod-pw@$SRC:5432/postgres" | \
  BACKUP_TEST_MODE=1 BACKUP_DOCKER_NET=$NET BACKUP_TEST_ARCHIVE_PASSWORD=test-archive-pw BACKUP_OUT_DIR="$OUT" \
  bash scripts/backup-user-data.sh
ls "$OUT"/*.7z >/dev/null && echo "BACKUP TEST: PASS"
