# Logged-in test plan: dated workouts (manual, on the emulator or a phone)

No test account was created by the assistant. Use an account **you** create, and delete it afterwards.

## 0. Owner setup (Supabase dashboard)

1. Authentication → Users → **Add user** → *Create new user*.
   * E-mail: something you own, e.g. `you+gbqa@gmail.com`.
   * Choose a password.
   * Tick **Auto Confirm User**, so no e-mail link is needed.
2. Install the build under test. Use the PR #6 CI artifact or a local APK. **Do not** install beta.1–3 on any
   device that uses this account.
3. After the test, go to Authentication → Users, find the test user, and choose **Delete user**. The
   `user_data` row is deleted with it (FK `on delete cascade`).

## 1. Steps and expected results

| # | Step | Expected |
|---|---|---|
| 1 | Log in with the test account | Profile opens. The Today panel shows "0 gün" and "Henüz tarihli antrenman kaydı yok." |
| 2 | Not Defteri → Göğüs → add "Bench Press" with set 60 kg × 10 | Nothing is recorded yet. "Son antrenmanlar" stays empty. |
| 3 | Tap **Antrenmanı Bitir** (try a quick double tap) | "Kaydediliyor…", then "Antrenman kaydedildi ✓ (hh:mm)". **One** entry appears under "Son antrenmanlar". |
| 4 | Open the entry | Shows "Bench Press: 60 kg × 10". |
| 5 | Egzersizler (home) | The Today panel shows "1 gün" and "Bugün antrenman yapıldı." |
| 6 | Force-stop the app and open it again | The entry and "1 gün" are still there. The notebook still has Bench Press. |
| 7 | Not Defteri → **Yeni antrenmana başla** → **Antrenmanı Bitir** (same exercises) | A second entry appears. The streak stays at 1 day. |
| 8 | Log out, then log in again | Both entries are still there. |
| 9 | Turn on airplane mode → start a new workout → Bitir | Amber message "Cihaza kaydedildi, buluta yüklenemedi". The entry is shown. |
| 10 | Force-stop and reopen while still offline | The entry is still there. The Today panel shows the offline notice. |
| 11 | Turn off airplane mode → tap **Tekrar dene** (or wait) | "Antrenman kaydedildi". No duplicate entry. |
| 12 | Supabase → Table editor → `user_data` → the test row → `logs` | `v1` = notebook, `v2` = 3 sessions, each with an ISO `completedAt`. |
| 13 | (Optional) Log in with a second test user on the same phone | No sessions from the first user are visible. |

Record each step as PASS or FAIL with a screenshot at 360 dp (Settings → Display size, or `adb shell wm density 480` on a 1080 px wide emulator).
