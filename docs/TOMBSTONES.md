# Deleted-workout tombstones (`logs.v2_deleted`): growth and a safe long-term design

Status: **analysis and a tested proposal. Nothing is applied to production.**
The live migration `20261130120000_preserve_workout_sessions.sql` stays as it is for beta.3.

## Current behaviour

* Deliberately deleting a finished workout means adding its id to `logs.v2_deleted`.
* The trigger unions the stored and incoming lists, keeps them forever, and removes those ids from `v2`.
  A stale device therefore cannot bring a deleted workout back.
* The app (`lib/sessions.ts` `normalizeDeletedIds`/`withoutDeleted`, `services/userSync.ts`) reads the list,
  hides those sessions, and writes the list back unchanged.
* **No app version creates tombstones yet.** There is no "delete workout" button. Both production rows have
  no `v2_deleted` (read-only check, 2026-11-30). The growth problem starts with the first delete feature.

## Growth versus the 1 MB row limit

`user_data_size_limit` rejects a row when `profile + logs + water_data ≥ 1,000,000` bytes. Measured in a
local PostgreSQL 17.11 container with the current trigger:

| Measurement | Result |
|---|---|
| Worst-case history: 365 sessions × 8 exercises × 4 sets | 777,468 bytes |
| One uuid tombstone | 40 bytes |
| Room left beside a full history | ≈ 222 KB ≈ **5,500 tombstones** |
| Room in a typical row (a few KB) | ≈ 25,000 tombstones |
| 365 sessions + 5,000 tombstones | 977,484 bytes; save took 87 ms |
| 365 sessions + 5,500 tombstones, then one more exercise in the notebook (+5 KB) | **REJECTED** (`user_data_size_limit`) |
| Same row, profile update (+3 KB) | **REJECTED** |

What fails at the limit:
* Not only deletions fail. **Every save that makes the row bigger is rejected**, including a profile
  change, a longer notebook and water entries. The statement is atomic, so nothing in the row is lost, but
  the app falls back to "Cihaza kaydedildi, buluta yüklenemedi" for that account for good.
* Every save also sends the whole list up and down, and the trigger sorts it (`jsonb_agg(distinct …)`).

Realistic risk:
* For a person deleting by hand, the risk is low. 5,500 deletions next to a full 365-day history is a lot.
* The real danger is a **bug**. For example, a client that tombstones every session it trims at the
  365 cap would add about one tombstone a day, forever. A loop could add thousands at once.
* Either way the row must not be the only place that remembers deletions.

## Why "drop tombstones that fall outside the 365 cap" is not safe

The idea is that a deleted session older than the 365 newest would be dropped by the cap anyway, so its
tombstone could go. It fails for several reasons:

1. **Fewer than 365 sessions (almost every user).** The cap does not apply, so once the tombstone is gone a
   stale device re-sends the session and it comes back.
2. **The cap boundary moves backwards.** Take a user with 400 sessions whose tombstone `t` (session #380)
   was pruned. Later they delete 30 newer workouts. Now `t` is inside the newest 365, and an old phone
   that re-sends it brings it back.
3. **Tombstones carry no date.** `v2_deleted` is a plain id list, so the server cannot even tell where a
   tombstone's session sits relative to the cap.
4. **Offline devices.** A phone that was off for months still has the deleted session in its local cache,
   and new-version clients re-send local sessions the server lacks (that is how offline workouts are
   uploaded).

Who can actually re-send a deleted session:
* beta.1 and beta.2 cannot. They never send `v2`; they write a plain notebook map, which the trigger
  wraps.
* Only clients from beta.3 on can, if a copy of the session is still in their local cache.

## Options

| | Separate tombstone table | Device sync acknowledgement | Retention period + minimum app version | Server-side deletion record |
|---|---|---|---|---|
| Idea | One row per deleted session in `public.workout_session_tombstones`; the trigger filters `v2` against it | Prune a tombstone once every device has confirmed it has seen it | Keep tombstones N days; reject or force-refresh clients older than X / offline longer than N | The server, not the client payload, is the authority on what was deleted |
| Stops resurrection | **Yes, forever** | Only for devices that are registered and acknowledge | Only for devices within N days and above version X | Yes, if it is permanent |
| Row size | Bounded (row keeps only a recent hint list) | Bounded | Bounded | Depends on where it is stored |
| Works with beta.3 as shipped | **Yes**: same `v2_deleted` string array, same upsert | No: beta.3 cannot acknowledge, so its tombstones could never be pruned | Partly: beta.3 sends no version, so the server cannot tell it apart; blocking it would also block beta.1–2 saves | Yes, as the table |
| Works with beta.1–2 | Yes (they never send `v2`) | — | Breaks their saves if enforced | Yes |
| New infrastructure | 1 table, 2 RLS policies, trigger change | Device registry table, per-device watermarks, still a timeout for lost phones | A version field in every payload, a server check, an upgrade flow | Same as the table |
| Weak spot | The table grows (≈ 100 B per deletion, outside the 1 MB row) | A lost or reinstalled phone blocks pruning forever, so a timeout is needed anyway | A device offline > N days can still resurrect; a hard version gate is user-hostile | — |

"Server-side deletion record" and "separate table" are the same thing in practice. The table is the
server's permanent record of what was deleted.

## Recommendation

**Now (beta.3): no change.**
* No client creates tombstones, so the row cannot grow from them.
* The live trigger (union and permanent filter) is the correct, conservative behaviour.
* Do **not** prune `v2_deleted` by the 365 cap.

**Before any "delete workout" feature ships:** apply the separate-table design, as a new migration made from
[`supabase/proposals/workout_session_tombstones.sql`](../supabase/proposals/workout_session_tombstones.sql).

The table is the permanent record:
* Primary key `(user_id, session_id)`.
* `deleted_at`.
* `ON DELETE CASCADE` from `auth.users`.
* RLS: the owner can only SELECT and INSERT. There are no UPDATE or DELETE grants, so a user cannot undo
  someone else's deletion or their own by accident.

The trigger, still SECURITY INVOKER with `search_path = ''`:
* copies every stored and incoming `v2_deleted` id into the table;
* filters `v2` against **all** of that user's tombstones, so a session deleted years ago still cannot come
  back;
* writes back to the row only a hint list: tombstones from the last 180 days, at most 500, in the same
  string-array format.

Pruning the hint list is safe because the server no longer relies on it.

Compatibility:
* beta.1 and beta.2: unchanged. They write a plain map, and it is wrapped.
* beta.3: unchanged. It reads and writes `v2_deleted` as before.
* What happens with an older deletion:
  * A beta.3 phone that was offline longer than 180 days may still *show* a session deleted more than
    180 days ago, because the ID is no longer in the hint list.
  * The server never stores that session again.
  * A later app version can fix the display by remembering which session IDs were already confirmed on
    the server. If one is missing from the server, it was deleted, so drop it locally and do not send it
    again.
* Migration: the ids already in rows are copied into the table (backfill).

Applying it needs a backup, the owner's approval, and the same SQL Editor plus `migration repair`
procedure as `docs/BETA3_GO_LIVE.md`.

### Proposal test results (local container only)

`scripts/db-test-tombstones.sh` (also in CI, `.github/workflows/db-tests.yml`): **18 passed, 0 failed.**

**Backfill and compatibility**
* Backfill of existing `v2_deleted` ids.
* The existing 34 single-connection trigger tests pass unchanged against the proposal.

**Tombstones**
* Delete recorded in the table.
* A tombstone 200 days old is pruned from the row but still enforced.
* A stale device re-sending it cannot bring it back.
* Old-client plain map write.

**Size and speed**
* 6,000 deletions: all kept in the table. The row holds 500, at 20 KB.
* A save took 16 ms.

**RLS**
* B cannot read A's tombstones or insert one for A.
* B cannot delete A's session through A's row.
* Users cannot UPDATE or DELETE tombstones.
* anon has no access.
* The function is still SECURITY INVOKER.
* Account deletion cascades.
