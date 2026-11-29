# Archived features — assessment and porting plan

Source: local-only branch `archive/supabase-migration` (13 commits from July 2026,
never pushed). Assessed 2026-11-29 against `main` (Capacitor 8 + Supabase,
`public.user_data` = `{profile, logs, water_data}`).

**Do not merge or cherry-pick the branch as a whole.** Its data model, auth
context and AI service differ from `main`, and it adds about 2,650 Git LFS media files.

## Summary

| Feature | Size on archive | Depends on | Works in Android WebView? | Risk | Value | Verdict |
|---|---|---|---|---|---|---|
| Home dashboard (`Dashboard.tsx` + 8 widgets) | ~140 + ~700 lines | `WorkoutContext`, v2 `WorkoutSession[]` (dated sessions), AI insights | yes | **medium**: most widgets need dated workout sessions, which `main` does not record | high | **Port first, in reduced form** (step 1) |
| Muscle heat map (`MuscleHeatMapWidget/View`) | ~550 lines + 4 SVGs | `exerciseRepository` → `@exercises` dataset (LFS), v2 sessions | yes | **high**: needs the exercise dataset (muscle mapping) and dated sessions | medium | After the dated-session data model |
| Voice coach (`voiceService`, `VoiceInputButton`, `VoiceOutputToggle`) | ~540 lines | Web `SpeechRecognition` / `speechSynthesis` | **no**: Android System WebView does not implement `SpeechRecognition`; TTS works only partly | **high**: needs a native speech plugin and the `RECORD_AUDIO` permission | medium | Last; redesign with a native plugin |
| AI coach memory (`aiMemoryService`, `ai_memory` table) | ~290 lines | extra table + RLS, chat prompt changes | yes | medium: privacy (stores health context), needs a migration | medium | Optional, after the dashboard |
| Progressive overload tracker | ~245 lines | v2 sessions, exercise repository | yes | medium | high | With the dated-session model |

## Key blocker: dated workout sessions

`main` stores the workout notebook as `logs: Record<category, LoggedExercise[]>`
(no dates). The archive introduced `logs = { v1: {...}, v2: WorkoutSession[] }`
with dated sessions. `main` already **reads** that shape (`normalizeLogs`), but
does not **write** sessions. Streaks, weekly volume, the heat map and overload
tracking all depend on sessions.

## Plan (small, independent steps)

1. **Dashboard v1 (no new data)** — *done 2026-11-29 on `feat/today-dashboard` as the "Bugün" panel at the top of the Egzersizler tab (no new tab); the streak stays 0 until step 2 writes dated sessions. Next steps are detailed in `NEXT_FEATURES_PLAN.md`.* a "Bugün" home card with water progress and
   streak (existing data), a profile completeness hint, and shortcuts to AI
   Buddy and the meal analyzer. New component, behind the existing bottom-nav
   "Egzersizler" tab or as a new tab. Acceptance: no change to stored data; unit
   tests for the summary selectors; emulator screenshots at 360 dp.
2. **Dated sessions (data model):** when the user finishes a workout in the
   notebook ("Antrenmanı bitir"), append a `WorkoutSession {date, category,
   exercises}` to `logs.v2`, keeping `v1` intact (backwards compatible with
   the current reader). Migration: none (JSON field). Tests: normalisation,
   size limit (`user_data_size_limit` < 1 MB, so cap or trim history).
3. **Dashboard v2 widgets:** weekly summary, streak, recent sessions (archive
   widgets adapted to the step 2 data).
4. **Progressive overload + heat map:** needs the exercise→muscle mapping. Ship a
   small JSON mapping (no LFS media) instead of the 2.6k-file dataset.
5. **Voice coach:** evaluate `@capacitor-community/speech-recognition` (Android
   SpeechRecognizer) + `@capacitor-community/text-to-speech`. Add
   `RECORD_AUDIO` with a runtime prompt on first use. Turkish locale test needed.

## Not portable as-is

* `contexts/AuthContext.tsx`, `services/supabase.ts` from the archive: superseded by
  `main`'s `services/supabase.ts` (PKCE, deep links, error mapping).
* `scripts/migrate-firebase-to-supabase.ts`: not needed. Firebase never synced
  (see the audit), and `main` migrates any local backup on first login.
* Husky/ESLint setup: useful, but a separate tooling PR (no linter on `main` today).
