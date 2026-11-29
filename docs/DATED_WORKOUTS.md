# Dated workouts ("Antrenmanı Bitir")

## Storage (no migration)

`public.user_data.logs` (JSONB, `check jsonb_typeof(logs) = 'object'`, row < 1 MB) is written as:

```json
{
  "v1": { "Göğüs": [ { "id": "…", "name": "Bench Press", "sets": [ { "weight": "60", "reps": "10", "type": "working" } ] } ] },
  "v2": [ { "id": "uuid", "completedAt": "2026-11-29T20:30:00.000Z", "category": "Göğüs", "exercises": [ … snapshot … ] } ]
}
```

* `v1` is the notebook (the editable template). `v2` is the list of finished workouts.
* This `{v1, v2}` wrapper is not new. Both production rows already have it (`logs.v2 = []`, left by
  the early prototype), and `normalizeLogs` has read it since beta.1. That means older app versions still read
  the notebook correctly.
* `completedAt` is set once, from the device clock, when the user taps the button (`Date#toISOString`, UTC).
  Nothing rewrites it. The calendar day is worked out from it in the device's current time zone
  (`lib/sessions.ts → sessionLocalDay`).
* The local mirror (`gym_buddy_backup_<uid>`) stores `sessions` next to the notebook map. A save writes
  the mirror first and marks it unsynced, then upserts the row. A failed save is uploaded on reconnect
  (`flushPending`).
* The newest 365 sessions are kept (`MAX_SESSIONS`), so the row stays under the size limit.

## Rules

* Adding exercises or sets never creates a session. Only the button does. Closing the app creates nothing.
* The button is disabled when the category has no exercise and while a save is running. A double tap is also caught
  synchronously in `App.finishWorkout`. The same category, local day and identical sets as the latest session of
  that category count as a duplicate. The session id makes retries idempotent.
* The notebook is not cleared or changed.
* Streak (`lib/today.ts → workoutStreak`): distinct local days. It counts back from today, or from yesterday
  if today has no workout yet. Future dates, invalid dates and undated entries are ignored.
* Users are isolated in two places: RLS on the row (unchanged), and a local mirror keyed by user id.

## Known risk

An **older app version** (beta.1–beta.3) that saves the row writes `logs` as the plain notebook map, which
drops `v2`. Mitigation in this version: on load, a session that exists in the device copy but is missing
from the cloud row is merged back and re-uploaded (`decideInitialData`). Sessions finished only on another
device that still runs an old version cannot be recovered. Testers should update all their devices.
