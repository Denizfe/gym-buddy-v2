# Dated workouts ("Antrenmanı Bitir")

## Storage (no migration)

`public.user_data.logs` (JSONB, `check jsonb_typeof(logs) = 'object'`, row < 1 MB) is written as:

```json
{
  "v1": { "Göğüs": [ { "id": "…", "name": "Bench Press", "sets": [ { "weight": "60", "reps": "10", "type": "working" } ] } ] },
  "v2": [ { "id": "uuid", "completedAt": "2026-11-29T20:30:00.000Z", "category": "Göğüs", "exercises": [ … snapshot … ] } ]
}
```

* `v1` holds the notebook, which is the editable template. `v2` holds the finished workouts.
* This `{v1, v2}` wrapper is not new. Both production rows already had it (`logs.v2 = []`, left by
  the early prototype), and `normalizeLogs` has read it since beta.1.
* `completedAt` is set once, from the device clock, when the user finishes (`Date#toISOString`, UTC).
  Nothing rewrites it. The calendar day is derived in the device's current time zone (`sessionLocalDay`).
* The local mirror `gym_buddy_backup_<uid>` keeps `sessions` next to the notebook map. The newest 365
  sessions are kept (`MAX_SESSIONS`).

## One finish attempt = one session id

The button creates a session id on the first tap of an attempt and reuses it for a double tap, a retried
request, the "Tekrar dene" upload and offline re-sync. `appendSession` and `mergeSessions` are idempotent by id.

After a successful finish, the button stays "Antrenman kaydedildi ✓" until the user taps
**"Yeni antrenmana başla"**. A real second workout then gets a new id and is kept, even with identical
exercises on the same day. Sessions are **not** compared by date or content.

## Sync rules

* **Sessions are append-only.** No version has a "delete session" action, so a union by id is always safe.
* **Save** (`saveUserData`):
  1. Write the mirror and mark it unsynced.
  2. Read the cloud `logs.v2`.
  3. Merge it with the local sessions (union by id).
  4. Upsert the row.
  5. Clear the unsynced flag, only if no newer save for the same user has started meanwhile.

  App adds sessions merged from the cloud to the screen.
* **Load** (`decideInitialData`):
  * *Cloud row present:* sessions that are only in this device's mirror are added back and re-uploaded.
    The user sees a notice with the number of restored workouts.
  * *Unsynced local edits:* the local copy wins, but sessions that only the cloud has are kept.
* **Isolation:**
  * The row is owner-only through RLS (unchanged). The mirror and the unsynced flag are keyed by user id.
  * `flushPending(uid)` only uploads that user's mirror to that user's row.
  * A load that finishes after logout or an account switch is dropped (`loadedFor` guard in App).

## Older app versions (beta.1–beta.3): what can and cannot be recovered

**Root cause.** Old versions keep only `v1` (`normalizeLogs`). Their debounced autosave runs after every
login or app start and upserts `logs` as the plain notebook map. Just **opening** an old version therefore
removes `v2` from the cloud row.

| Scenario | Result | Test |
|---|---|---|
| New version saves, an old version opens the account | `v2` is removed from the cloud. Any new-version device that still has the session (mirror or memory) puts it back on its next save or open, and shows a notice. | `syncScenarios` 1+3 |
| Finished offline, uploaded later, then wiped by an old version | Restored, as above | `syncScenarios` 2 |
| New version on another device | Sees cloud sessions | `syncScenarios` 4 |
| Wiped, and **no** new-version device has a copy (e.g. a new phone only) | **Lost.** It reappears only if a device with a copy opens the app again. | `syncScenarios` 5 (documents the limit) |
| Two new-version devices save at the same time | Read-merge-write keeps both. If both read before either writes, the losing device restores its session on its next save. | `syncScenarios` 6 |

The client cannot stop an old version from writing. The server-side fix is the trigger in
`supabase/migrations/20261130120000_preserve_workout_sessions.sql`. It is delivered in a separate PR and is
**not applied to production**. Its audit, the local PostgreSQL test results and the rollout steps are in
`docs/DB_SESSIONS_TRIGGER.md`.

### Working together with the trigger

The client merge stays in place. The app must also work before the migration is applied, and the two
merges agree:

* Both are a union by session id. The stored copy wins for an existing id; ids are random UUIDs, so the
  stored and sent copies are the same session anyway.
* Both keep the newest 365 sessions by `completedAt` and drop invalid dates first.
* The load step counts restored sessions **after** the cap. A device-only session older than the newest
  365 is not reported as "restored" on every start.
* Deliberate deletion uses `logs.v2_deleted` (session ids, tombstones). The app reads them, hides those
  sessions, never restores or re-sends them, and passes the list through when it saves. The trigger keeps
  the list and removes those ids from `v2` for good. **No delete button exists yet.** Deleting the whole
  account (the `auth.users` row, with cascade) is unaffected.

Until the migration is applied:
* Every device that uses the account must be updated.
* The "Son antrenmanlar" card states this risk in the app.
