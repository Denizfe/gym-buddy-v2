# user_data.logs.v2 preservation trigger: audit, tests, rollout

Migration: `supabase/migrations/20261130120000_preserve_workout_sessions.sql`.
Rollback: `supabase/rollbacks/20261130120000_preserve_workout_sessions.down.sql`.
**Not applied to production.** Applying it needs the owner's approval.

## Production schema it was checked against

The production catalog was read on 2026-11-30 with schema-only queries:

* `public.user_data`: `id uuid` PK, FK to `auth.users` ON DELETE CASCADE, and `profile`/`logs`/`water_data jsonb NOT NULL`.
* Checks: each of the three columns is a JSON object, and their total size is under 1,000,000 bytes.
* RLS is enabled, with four owner-only policies (`(select auth.uid()) = id`) for the `authenticated` role.
  `anon` has no grants.
* Existing trigger: `user_data_set_updated_at`, BEFORE UPDATE.
* PostgreSQL 17.11.
* Both rows have `logs = {v1, v2: []}`.

The app writes the row with supabase-js `upsert(..., {onConflict: 'id'})`. PostgREST turns that into
`INSERT … ON CONFLICT (id) DO UPDATE SET …`.

## Audit of the first proposal, and what changed

| # | Question | Answer (final migration) |
|---|---|---|
| 1 | Which operations? | BEFORE INSERT, and BEFORE UPDATE OF `logs`. The upsert's conflict path is an UPDATE, so it is covered. INSERT only normalises the data, because there is no stored row yet. |
| 2 | Mechanism | A row-level BEFORE trigger, which rewrites `NEW.logs`. No rule, view or RPC is involved. |
| 3 | JSONB merge | `jsonb_array_elements` of the stored v2 and the incoming v2, keyed by `id`. The first copy wins, and stored comes before incoming. The result is rebuilt with `jsonb_agg`. |
| 4 | v1 | Taken from the incoming row unchanged. A plain map from an old client becomes `v1`. Unknown extra top-level keys from a newer client are kept. |
| 5 | v2 by id | Yes. An element without a string id is kept and de-duplicated by its exact JSON. *Proposal bug fixed: such elements used to be dropped.* |
| 6 | NULL | `logs` is NOT NULL. The trigger returns NEW unchanged, so the constraint rejects the statement and the row is untouched (tested). |
| 7 | Bad shapes | A non-object is rejected by the existing CHECK. `v2` that is not an array is treated as empty, and the stored sessions are kept. Junk elements are kept once. `{v1}` alone is read as the wrapper, the same rule as `normalizeLogs`. |
| 8 | Old and new apps together | Yes (tested). beta.1–3 read `v1` from `{v1, v2[, v2_deleted]}`. Their plain-map writes are wrapped and keep `v2`. |
| 9 | Concurrency | A BEFORE row trigger runs after the row lock is taken. In READ COMMITTED a second UPDATE or upsert waits, then re-reads the committed row, so its `OLD` already contains the other device's session. Tested with separate connections; see below. |
| 10 | DELETE | Not affected. Deleting the row (owner via RLS, or account deletion through the cascade) works. **Deleting one workout on purpose** is defined as adding its id to `logs.v2_deleted`. Tombstones are unioned and kept, and those ids are removed from `v2` for good, so an old device copy cannot bring them back. *Proposal gap fixed: there was no way to delete on purpose.* |
| 11 | RLS | Unchanged. The function is SECURITY INVOKER and only touches `OLD`/`NEW`, never a table. `search_path = ''` and every name is schema-qualified. No SECURITY DEFINER. EXECUTE is revoked from `public` and `anon`. A trigger function cannot be called through PostgREST RPC. |
| 12 | Performance | 365 sessions × 8 exercises × 4 sets is a 764 KB row. A full upsert through the trigger, merging 365 + 365 sessions, took **≈ 76–80 ms** in a local container. Typical rows (a few sessions) are far cheaper. |

Other proposal bugs fixed:
* **Unbounded growth.** Union with the stored row made the app's 365 cap ineffective. The row would grow
  until the 1 MB CHECK started rejecting every save. The trigger now applies the same cap as the app:
  newest 365 by `completedAt`, invalid dates dropped first.
* **Duplicate ids.** The surviving copy is now deterministic: the stored one, so `completedAt` is never
  rewritten.

## Test environment and results

* **Environment:** a throw-away Docker container from `public.ecr.aws/supabase/postgres:17.11.0.004`, the
  same Postgres version as production, already present on this PC.
* **Schema:** a copy of the production schema (`supabase/tests/baseline_user_data.sql`, including the
  production `auth.uid()` body).
* Nothing was installed, and production was never contacted by the tests.
* **Command:** `scripts/db-test.sh`. It also runs in CI (`.github/workflows/db-tests.yml`).

Result: **43 passed, 0 failed, 0 skipped.**

* **Single-connection (34):**
  * Old-client plain map keeps v2. v1 unchanged.
  * A new-client v1 change keeps v2.
  * Same id gives no duplicate, and the stored `completedAt` is kept.
  * A second workout with a new id is kept.
  * Duplicates within one payload collapse.
  * Tombstone delete. A tombstoned id cannot come back. Tombstones survive old and new clients.
  * NULL and non-object rejected with the row unchanged. `{}`, a non-array v2, junk elements, unknown
    keys and the `{v1}` wrapper are handled.
  * Cap at 365.
  * An oversized row is rejected with the row unchanged (the statement is atomic).
  * RLS: B sees only its own row, cannot UPDATE or upsert A's row, and `anon` has no access.
  * Account deletion cascades. The owner can DELETE.
  * A new device reads the sessions. `updated_at` still works.
* **Concurrency (4): separate `psql` connections, explicit transactions.**
  * 8: two devices. Transaction 1 holds the row while transaction 2 is observed **waiting on the row lock**
    in `pg_stat_activity`. Both sessions are kept.
  * 8b: a new and an old client at the same time. Nothing is lost.
  * 9: transaction 1 fails and rolls back while transaction 2 waits. Transaction 2 is applied to the
    committed row, and nothing from transaction 1 remains.
* **Rollback (5):**
  * The down migration removes the trigger and the function.
  * **Controls without the trigger:** an old client wipes v2, and concurrent writes lose a session. This
    proves the tests detect the bug.
  * The migration re-applies, and can be applied twice.

Not covered: the real PostgREST/GoTrue stack. The tests issue the same `INSERT … ON CONFLICT … DO UPDATE`
statement as role `authenticated` with JWT claims. The app side is covered by the Vitest suite (fake table).

## Client and trigger

The app keeps its own read-merge-write, because it must also work before the migration is applied.
The two do not conflict: both are a union by id, both use the same cap, and tombstones are passed
through. Details are in `docs/DATED_WORKOUTS.md` → "Working together with the trigger". With the trigger,
the client's extra read is redundant but harmless: one small SELECT per save.

## Growth, network cost, future table

* Each save sends the whole row: notebook + up to 365 sessions + water. At about 2 KB per session that is
  ≤ ~0.8 MB in the worst case. It is debounced (one save per burst of edits) and usually much smaller.
* Measured merge cost is 76–80 ms at the worst-case size.
* The 1 MB CHECK is the hard limit. The 365 cap keeps the worst case at ~0.76 MB.
* When history must go beyond 365, or per-save traffic matters, move to
  `public.workout_sessions(id uuid pk, user_id uuid fk on delete cascade, completed_at timestamptz,
  category text, exercises jsonb)` with owner-only RLS:
  * Pros: append-only inserts (idempotent by PK), no whole-row rewrites, unlimited history, SQL queries
    (weekly summary, heat map), and no merge trigger needed.
  * Cost: a migration, a backfill from `logs.v2`, two write paths during the transition (old versions only
    write `logs`), and offline-queue changes in the app.
  * Not done now.

## Rolling it out to production (owner approval required)

1. Review and merge this PR. It contains only the migration, rollback, tests and CI job; no app change.
2. Back up first: Supabase → Database → Backups (on the free plan, export with
   `supabase db dump --data-only -t public.user_data`).
3. Apply the migration in the SQL editor by pasting the file, or have Claude apply it with the Supabase
   `apply_migration` tool after your explicit approval.
   * **Do not use `supabase db push`.** Production's migration history records the hardening migration as
     `20261101143638`, but the repository file is `20261101130000`, so `db push` would try to run it again
     and fail.
   * Repair that history first if `db push` is wanted later
     (`supabase migration repair --status applied 20261101130000`, and mark `20261101143638` reverted).
   * The migration contains no data changes. The two existing rows are not rewritten until their next save.
4. Check it:
   * `select tgname from pg_trigger where tgname = 'user_data_preserve_workout_sessions'` returns one row.
   * Run the Supabase advisors.
   * Sign in once with the app, save, and check that the row still has `v1`/`v2`.
5. Rollback, if needed: run the `.down.sql`. The data stays readable by every app version.
