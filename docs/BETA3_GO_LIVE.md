# beta.3 go-live runbook

Production project: **gym-buddy-ai, ref `ksxjmzesbwaijiocwbwx`** (region ap-northeast-1, PostgreSQL 17.11).
Every step that changes production is marked **[OWNER]** and needs your explicit go.

## Status (2026-12-01)

| # | Gate | Status | Evidence |
|---|---|---|---|
| 0 | Verified backup | DONE | `gymbuddy-public-20261201T121214Z.7z`, `BACKUP OK`, sha256 `502b0b90…60853ed`; owner copied it to the encrypted USB. Taken **after** the migration (see gate 2) |
| 1 | PR #8 and PR #7 merged (in that order) | DONE | main `50ed640`; PR #9 merged `a5a068e` |
| 2 | Migration applied in production | DONE (out of order) | applied 2026-11-30 before any backup, not through the SQL Editor; history has `20261101143638` and `20261130120000` (`created_by` empty, i.e. not a dashboard user), so **skip `migration repair`**. GitHub integration "Deploy to production" is off (owner, 2026-12-01) |
| 3 | Trigger active and verified | DONE | read-only, 2026-12-01: both triggers enabled (`O`) with the expected definitions; `user_data_preserve_workout_sessions` SECURITY INVOKER, `search_path=""`, no anon/PUBLIC execute; both function definitions md5-identical to the repository migration applied in a local container; 4 policies (`authenticated`, owner-only); RLS on; 2 rows, 2 in `{v1, v2}` shape, 0 with `v2_deleted` |
| 4 | RLS checks | DONE (local and production) | 43 SQL tests + 14 Supabase Auth/PostgREST checks, local stack |
| 5 | PostgREST check in production | DONE | 2026-12-01, owner ran `scripts/postgrest-smoke.mjs` with two `gbqa` accounts: **passed=14 failed=0** (sign-in, new/old-format writes, no duplicate session, sticky delete, RLS: B cannot read/upsert/update A, anon gets no rows, cleanup). Afterwards 0 QA rows left in `user_data` (read-only check) |
| 6 | Logged-in Android test | DONE on emulator against **production**; physical device: smoke test only (row 6b) | 2026-12-01/02, Android 16 emulator, permanently signed APK (`ci.24`, then `ci.27` = main `8af7500` installed over it, data kept), accounts `gbqa-a`/`gbqa-b`: steps 1–13 PASS. DB: A 3 sessions / 3 distinct ids, B 0. Two UI issues found and fixed in PR #16 (old-version notice text; offline notice now clears when back online), both re-checked on `ci.27`. QA accounts deleted afterwards; 2 real users, 2 rows, `row_md5` identical to the backup (`3902b045…`) |
| 6b | Physical-device smoke test (owner's phone, released beta.3 APK) | PARTIAL | 2026-12-02: install, sign-up with e-mail verification and login PASS. AI chat and camera water estimate were slow (~40 s: primary model hung before the fallback); fixed server-side by PR #18, ai-proxy v9. After v9 (function logs, 13:45–13:48 UTC): **AI chat PASS** (3 replies, 2.2 / 2.3 / 3.9 s, primary model) and **water detection PASS** (14.1 s: primary timed out at 12 s, fallback answered). Full physical-device regression suite (workout log, finish/sync, offline, reminders): **NOT TESTED** |
| 7 | Auth URL configuration | DONE | dashboard, 2026-12-01: Site URL `https://github.com/denizefekaracakaya/gym-buddy-v2/releases`; Redirect URLs: exactly `io.github.denizefekaracakaya.gymbuddy://auth-callback` |
| 7b | Anonymous sign-ins | DONE (off) | turned off by the owner on 2026-12-01 (Auth config change logged 19:42 UTC). Dashboard toggle shows off, and the public `/auth/v1/settings` reports `anonymous_users: false` with `email: true`. 0 anonymous users. The `anon` API role and the publishable key are unaffected |
| 8 | Signing key backed up twice | DONE | 2026-12-02: original, USB copy and password-manager copy each checked with `keytool` (alias `gymbuddy`, certificate SHA-256 `9c193a81…cb07d4`, file sha256 identical): "ALL KEYSTORE CHECKS OK". Temporary download copy deleted |
| 9 | APK/AAB signed with the permanent key | DONE locally | apksigner: v2, SHA-256 `9c193a81…cb07d4` |
| 10 | GitHub release workflow | DONE | tag `v0.1.0-beta.3` → `2b0b0da`, run 46873159708 green; pre-release assets checked (versionCode 29, versionName `0.1.0-beta.3`, certificate `9c193a81…cb07d4`, SHA256SUMS match) |

## A. Backup [OWNER] (read-only on production)

```bash
bash scripts/backup-user-data.sh
```

* Paste the **Session pooler** connection string from Dashboard → Connect. It is read hidden and never stored.
* Then the script asks **once** for an archive password, and a second time to confirm it. Both inputs are hidden.
  * It asks before it reads anything from production.
  * Use printable ASCII only: letters, digits, spaces and symbols are fine; `ç ğ ı ö ş ü` are refused.
  * Put the password in your password manager.
  * The script hands it to 7-Zip on stdin, for both creating and re-extracting the archive. 7-Zip itself does
    not ask again.
  * An empty password, or two entries that differ, stops the script before production is touched.
* The script:
  1. reads a checksum of production before the dump, runs `pg_dump --schema=public` (rows, constraints, indexes,
     RLS policies, grants, triggers, functions), and reads the checksum again. If production changed during
     the dump, it stops and you run it again.
     * The checksum covers **every row and every column**: `id`, `profile`, `logs`, `water_data`,
       `created_at` and `updated_at`.
     * Each row is taken as `to_jsonb(row)`, which is canonical and lossless (microseconds included), with
       the time zone pinned to UTC. One md5 is computed over all rows and one per column.
  2. restores the dump into a throw-away local container, in one transaction per section with
     `--exit-on-error`. The only entries skipped on purpose are `CREATE SCHEMA public` and its comment;
     **no restore error is tolerated**.
  3. compares production and the restored copy line by line:
     * rows and the md5 of every column;
     * columns and types;
     * constraint names and definitions;
     * index definitions;
     * RLS enabled/forced;
     * policy names, roles, `USING`/`WITH CHECK`;
     * trigger names and definitions;
     * `public` functions (definition md5, SECURITY DEFINER, `search_path`);
     * table and function grants.
  4. encrypts the dump, the TOC and the manifest (AES-256, file names hidden) into
     `%USERPROFILE%\.gymbuddy-backups\` (ACL: only you).
  5. extracts the archive again and compares every file byte for byte. A damaged archive is deleted.
* It prints counts, md5 checksums and schema definitions only, never row contents.
* **Do not continue unless it ends with `BACKUP OK`.** On any mismatch it exits with code 1 and leaves no archive.
  Copy the `.7z` to the encrypted USB stick too.
* Tested end to end against a fake production (`scripts/backup-user-data.test.sh`, also in CI): 19/19.
  The cases are: everything identical; and logs, `updated_at` (+1 µs), `created_at` (+1 µs), a policy, a
  trigger, a constraint, a failing restore, a damaged archive, a change during the dump, an extra anon grant,
  an extra index, RLS off, a changed function, a missing row or a changed column type. Every case except the
  first fails as it should.
* Restore from the backup, if ever needed: extract the archive, then
  `pg_restore --clean --if-exists --no-owner -d "<connection string>" gymbuddy-public-*.pgc`.
  This replaces the `public` schema objects and rows with the backup.

## B. Migration history

> **2026-12-01:** production history already has `20261130120000`. Do **not** run `migration repair`.

* Production history has one row: `20261101143638 harden_user_data`. Its stored SQL matches the repository
  file without its comments, which was checked statement by statement.
* The repository file has been renamed to `20261101143638_harden_user_data.sql`, so local and remote history
  match again.
* Applying a file in the **SQL Editor does not write migration history.** Afterwards, record it without re-running
  it [OWNER]:

  ```bash
  npx supabase@2 link --project-ref ksxjmzesbwaijiocwbwx
  npx supabase@2 migration repair --status applied 20261130120000
  npx supabase@2 migration list   # both versions must show LOCAL and REMOTE
  ```

  `migration repair` only inserts the history row (official Supabase CLI command). It does not run SQL.
* Do **not** run `supabase db push` before `migration list` shows the two columns identical.

## C. Apply the migration [OWNER]

> **Done on 2026-11-30, out of order (before any backup).** Skip steps 1–3 and 5. The step 4 checks were run read-only on 2026-12-01 and all passed (gate 3). Keep step 6 as the rollback path.

1. Dashboard → check that the URL contains `ksxjmzesbwaijiocwbwx` and the name is gym-buddy-ai → **SQL Editor**.
2. Pre-check (read-only). Expect `0` and `20261101143638`:
   ```sql
   select count(*) from pg_trigger where tgname = 'user_data_preserve_workout_sessions';
   select string_agg(version, ',') from supabase_migrations.schema_migrations;
   ```
3. Paste and run `supabase/migrations/20261130120000_preserve_workout_sessions.sql`. Expected: "Success. No rows returned".
4. Verify (read-only):
   ```sql
   select tgname, tgenabled, pg_get_triggerdef(oid)
     from pg_trigger where tgrelid = 'public.user_data'::regclass and not tgisinternal order by 1;
   -- expect user_data_preserve_workout_sessions | O | BEFORE INSERT OR UPDATE OF logs ON public.user_data FOR EACH ROW …
   --    and user_data_set_updated_at | O | BEFORE UPDATE …
   select prosecdef, proconfig from pg_proc where proname = 'user_data_preserve_workout_sessions';
   -- expect false | {search_path=""}
   select count(*) from pg_policies where tablename = 'user_data';           -- expect 4
   select relrowsecurity from pg_class where oid = 'public.user_data'::regclass; -- expect true
   select count(*), count(*) filter (where logs ? 'v1' and jsonb_typeof(logs->'v2') = 'array') from public.user_data;
   -- expect 2 | 2 (rows are not rewritten by the migration)
   ```
5. Record the history (section B), then run Dashboard → Advisors → Security.
6. If anything is wrong: run `supabase/rollbacks/20261130120000_preserve_workout_sessions.down.sql`, then
   `npx supabase@2 migration repair --status reverted 20261130120000`.

## D. Supabase Auth + PostgREST check in production [OWNER]

1. Dashboard → Authentication → Users → **Add user** twice, with *Auto Confirm User* ticked, for e-mails that
   contain `gbqa`, e.g. `you+gbqa-a@gmail.com` and `you+gbqa-b@gmail.com`.
2. In your own terminal (the publishable key is the public one in `supabase.config.ts`):
   ```bash
   SUPABASE_URL=https://ksxjmzesbwaijiocwbwx.supabase.co SUPABASE_ANON_KEY=<publishable key> \
   QA_A_EMAIL=… QA_A_PASSWORD=… QA_B_EMAIL=… QA_B_PASSWORD=… node scripts/postgrest-smoke.mjs
   ```
   Expect `passed=14 failed=0`. Locally it passed 14/14, and 6 checks fail when the trigger is removed (control run).
3. The script deletes the QA rows. Then delete both users in Authentication → Users.

## E. Logged-in Android test

Emulator (Android 16, 360 dp, dark), QA debug build pointing at a **local Supabase stack** (GoTrue, PostgREST, Kong
and Postgres 17 with both migrations), with two local QA users. Production was not used.

| # | Step | Result |
|---|---|---|
| 1 | Log in, Today panel shows "0 gün" | PASS |
| 2 | Göğüs → Bench Press, 60 kg × 10 | PASS |
| 3 | Antrenmanı Bitir with a double tap: one entry, 1 session in the DB, ISO `completedAt` | PASS |
| 4 | Entry shows "Bench Press: 60 kg × 10" | PASS |
| 5 | Today panel "1 gün", "Bugün antrenman yapıldı." | PASS |
| 6 | Force-stop and reopen: entry and streak kept | PASS |
| 7 | Second workout, same day: 2 entries, 2 distinct ids in the DB, streak still 1 | PASS |
| 8 | Log out, log in: entries kept | PASS |
| 9 | API gateway stopped, finish: "Cihaza kaydedildi, buluta yüklenemedi" | PASS |
| 10 | Restart while offline: entry kept, Today shows the offline notice | PASS |
| 11 | Back online, "Tekrar dene": DB has 4 sessions, 4 distinct ids (no duplicate) | PASS |
| 12 | Row shape: keys `v1,v2`; v1 notebook intact; ISO UTC `completedAt` | PASS |
| 13 | Second account on the same phone: 0 sessions, empty notebook | PASS |

* Screenshots: `docs/screenshots/qa-local-*.jpg`.
* Same test against production: after C and D, run `docs/QA_LOGGED_IN_TEST.md` with a QA account on the
  release APK.
* Local QA build only: `VITE_SUPABASE_URL=http://localhost:54321 npx vite build --mode qa-local`. Cleartext to localhost
  was allowed through a temporary, uncommitted debug manifest. Production builds still refuse non-https URLs.

## F. Auth URL configuration [OWNER]

The code uses `io.github.denizefekaracakaya.gymbuddy://auth-callback` in all three places: the manifest intent filter,
`emailRedirectTo`/`redirectTo`, and the `appUrlOpen` handler. In Dashboard → Authentication → URL Configuration:
* Site URL is `https://github.com/denizefekaracakaya/gym-buddy-v2/releases`.
* Redirect URLs include `io.github.denizefekaracakaya.gymbuddy://auth-callback`.

Send a screenshot, or test with "Şifremi unuttum" for a QA account on the phone: the link must open the app.

## G. Release [OWNER]

1. Gates 2–8 green.
2. `git tag v0.1.0-beta.3 50ed640` (or a later main commit) and `git push origin v0.1.0-beta.3`.
3. The tag build signs with the permanent key, checks `versionName`, and creates the pre-release with the notes in
   `docs/release-notes/v0.1.0-beta.3.md`. Those notes tell testers to update every device.
4. Check: `apksigner verify --print-certs` shows `9c193a81…cb07d4`, and the SHA256SUMS match.
