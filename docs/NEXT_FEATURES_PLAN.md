# Next features: technical preparation

Status 2026-11-29. Each feature is planned on its own and goes in its own branch
and PR. Nothing here is implemented yet, except the Today panel (step 0).

Base facts that constrain all of them:

* Data lives in one row per user, `public.user_data(profile, logs, water_data)`,
  all JSONB. RLS is owner-only, and a check constraint keeps the row under ~1 MB.
* `logs` today is `Record<category, LoggedExercise[]>`: an undated template.
  Both production rows contain `logs.v2 = []` from the early prototype: the key
  exists, but nobody has dated sessions. (Checked with a structure-only SQL
  query; no content was read.)
* Free Supabase plan, no paid services. The AI runs only through the `ai-proxy`
  Edge Function.

## 0. Today panel: done (`feat/today-dashboard`)

Water progress, workout streak, and shortcuts. Read-only. The streak counts only
exercises that have a `date` field, so it shows **0 / "no dated workout yet"**
until step 1 writes dates. See `lib/today.ts` and `components/TodayPanel.tsx`.

## 1. Dated workout sessions: implemented (`feat/dated-workout-records`)

See `docs/DATED_WORKOUTS.md`. The plan below is kept for reference; the notebook is **not** cleared on finish (decision 2026-11-30).

| Aspect | Plan |
|---|---|
| Data model | Append `WorkoutSession {id, date: 'YYYY-MM-DD' (local), startedAt, category, exercises: LoggedExercise[] (with sets)}` to `logs.v2`. Keep the category map as `logs.v1` (the template). `normalizeLogs` already reads `{v1, v2}`, so this needs **no SQL migration**. Writers must preserve `v2`; today `saveUserData` writes the plain map, so the save path has to be changed in the same PR. |
| Size | About 1–2 KB per session. To stay under the 1 MB row limit, keep the last 365 sessions, or move history to a separate `workout_sessions` table (RLS owner-only) when the cap is reached. Decide before shipping. |
| UI | A "Antrenmanı bitir" button in the notebook. It snapshots the sets of the current category into a session for today, then clears the set values and keeps the exercises. A "Geçmiş" list shows the last sessions. |
| API | None (PostgREST upsert of the same row). |
| Permissions | None. |
| Tests | v1/v2 round trip, no data loss for old rows, the session cap, local-date keys around midnight, and an offline save followed by a flush. The Today streak is then fed real dates (map sessions to `workoutDays`). |
| Risk | Medium: this changes the persisted shape, and an older app version would overwrite `v2`. Mitigation: ship the v2-preserving save first (one release), then the button. |

## 2. Weekly workout summary

| Aspect | Plan |
|---|---|
| Data | Derived from step 1 sessions: sessions per ISO week, total sets, volume (kg × reps), and categories trained. |
| UI | A card under the Today panel and a 7-day bar row. Reuse Recharts, which is already bundled. |
| API / permissions | None. |
| Tests | Pure selectors: week boundaries (Monday start, tr-TR), empty weeks, bodyweight sets without kg. |

## 3. Muscle heat map

| Aspect | Plan |
|---|---|
| Data | A small static JSON mapping exercise name → primary/secondary muscles (about 150 common exercises, Turkish and English aliases). Do **not** import the 2.6k-file LFS dataset from the archive. Unknown names fall back to the notebook category. |
| UI | Front/back SVG body (port the archive's 4 SVGs, about 30 KB), coloured by sets per muscle in the last 7 days. |
| API / permissions | None. |
| Tests | Name normalisation, alias matching, a colour scale with zero data (an empty state, not a fake map). |
| Depends on | Steps 1 and 2. |

## 4. Google sign-in

| Aspect | Plan |
|---|---|
| Accounts (owner) | Google Cloud: an OAuth consent screen, a **Web** client (for Supabase) and an **Android** client (package `io.github.denizefekaracakaya.gymbuddy`, SHA-1 `DD:D9:61:D0:CD:22:DA:18:AD:6F:24:39:D8:57:82:FE:28:19:4E:DE`). Supabase → Authentication → Providers → Google: Web client ID and secret. |
| App | Native Credential Manager plugin (e.g. `@capgo/capacitor-social-login`) gives an ID token, then `supabase.auth.signInWithIdToken({provider:'google', token, nonce})`. No browser redirect, so no extra deep link. |
| Permissions | None (Credential Manager). |
| Tests | Unit tests: nonce hashing and error mapping. Emulator with a Google account: first login creates the `user_data` row, and an existing e-mail account links or reports a clear error. |
| Risk | Accounts with the same e-mail (password + Google): Supabase links them automatically only if the e-mail is verified. |

## 5. Voice coach

| Aspect | Plan |
|---|---|
| Why native | The Android System WebView has no `SpeechRecognition`. |
| App | `@capacitor-community/speech-recognition` (Android SpeechRecognizer, `tr-TR`) and `@capacitor-community/text-to-speech`. Input goes into the existing AI chat; no new AI task. |
| Permissions | `RECORD_AUDIO`, requested at first microphone tap, with the same denied / blocked / "Ayarlara Git" pattern as the camera (reuse `openAppSettings`). Android 11+ also needs a `<queries>` entry for `android.speech.RecognitionService`. |
| Tests | Permission mapping (as in `cameraPermission.test.ts`), recogniser errors, and a device test in Turkish. |

## 6. Exercise illustrations

| Aspect | Plan |
|---|---|
| Blocker | Gemini image models return 429 (no free quota). Enabling them needs **billing on the Google Cloud project: owner approval required**. |
| Alternative without cost | Static images or SVGs for the top exercises, bundled or served from Supabase Storage (free tier 1 GB). |
| API | `ai-proxy` task `exerciseImage` already exists (falls back gracefully). |
| Tests | Cache hit/miss and size limits. |

## 7. iOS

| Aspect | Plan |
|---|---|
| Requirements | A Mac with Xcode and an Apple Developer account (paid, owner decision). |
| Work | `npx cap add ios`; `Info.plist` texts for camera, photo library, notifications and the microphone (step 5); a deep-link URL scheme for auth; the Google sign-in iOS client; and local notifications (same plugin). `openAppSettings` needs an iOS implementation (`UIApplication.openSettingsURLString`). |
| Tests | Simulator smoke test of the same flows as Android. |
