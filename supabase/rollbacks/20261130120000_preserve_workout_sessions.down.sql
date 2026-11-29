-- Rollback of 20261130120000_preserve_workout_sessions.sql.
-- Removes the trigger and its function. Data is not changed: rows keep the
-- {v1, v2[, v2_deleted]} shape, which every app version reads.
drop trigger if exists user_data_preserve_workout_sessions on public.user_data;
drop function if exists public.user_data_preserve_workout_sessions();
