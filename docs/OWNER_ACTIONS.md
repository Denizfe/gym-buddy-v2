# Owner actions (need your accounts)

Checked on 2026-11-29. Nothing on this list can be done from the repository or the CLI.

## 1. Supabase Authentication: redirect URLs

Why: e-mail confirmation and password-reset links must open the app. The app
listens for `io.github.denizefekaracakaya.gymbuddy://auth-callback`. That is the
`<data android:scheme>` in `AndroidManifest.xml`, the `emailRedirectTo` /
`redirectTo` in `services/supabase.ts`, and the `appUrlOpen` handler in `App.tsx`.
All three match.

1. Go to supabase.com → project **gym-buddy-ai** → Authentication → **URL Configuration**.
2. Set **Site URL** to `https://github.com/denizefekaracakaya/gym-buddy-v2/releases`.
   Users who open a link on a computer land on the download page instead of `localhost:3000`.
3. Under **Redirect URLs**, click *Add URL* and enter
   `io.github.denizefekaracakaya.gymbuddy://auth-callback`. Save.
4. To check it: register a new address in the app on a phone and tap the link in the e-mail.
   The app should open and show "E-posta adresiniz doğrulandı."

## 2. Back up the signing key

The folder `%USERPROFILE%\.gymbuddy-signing\` contains `gymbuddy-release.jks`
and `CREDENTIALS.txt`. Only your Windows user and the Administrators group can
access it. If the key is lost, installed apps can never be updated.

1. Store the password from `CREDENTIALS.txt` in a password manager, as a new
   item "Gym Buddy Android signing" with the alias `gymbuddy`. Attach the `.jks` file too,
   if the password manager supports attachments.
2. Copy both files to **encrypted** external storage: a BitLocker To Go USB
   stick, or a VeraCrypt container.
3. Check the copies. Copy the `.jks` back from each one to a temporary folder and run
   `keytool -list -keystore <file> -alias gymbuddy`. Enter the password when asked. The SHA-256 shown must be
   `9C:19:3A:…:CB:07:D4`.
4. Delete `CREDENTIALS.txt` only after **both** copies have passed that check.
   Keep the `.jks` on the PC for local builds.

## 3. GitHub secret for the Edge Function deploy

`deploy-functions.yml` needs `SUPABASE_ACCESS_TOKEN`. `SUPABASE_PROJECT_REF` is already set.

1. Go to supabase.com → avatar → **Account preferences → Access Tokens** →
   *Generate new token*, named `github-actions-gym-buddy`.
2. On your PC, run `gh secret set SUPABASE_ACCESS_TOKEN -R denizefekaracakaya/gym-buddy-v2`
   and paste the token when it asks. Do not put the token in chat or in a file.
3. Test it: GitHub → Actions → **Deploy Supabase Edge Functions** → Run workflow → type `deploy`.

## 4. Old Firebase project: do not delete it yet

What the app history shows (commit `3218302^`, the last Firebase version):

| Firebase service | Used? | Today |
|---|---|---|
| Authentication (Google + e-mail) | yes | replaced by Supabase Auth |
| Firestore (named DB `ai-studio-remixgymbuddyaif-…`) | yes, but sync never worked (see audit) | replaced by `public.user_data` |
| Storage | no reference in code | — |
| FCM / push | no (`google-services.json` was never added; the plugin is skipped) | — |
| Analytics / Hosting / Functions | no references | — |

The current code, the APK and `package-lock.json` have **no Firebase dependency**.
The old web API key (`AIzaSyC64…`) is only in git history.

**Important:** the Firebase project ID is `gen-lang-client-0975287872`. A
`gen-lang-client-*` project is the Google Cloud project that **Google AI Studio
creates for API keys**. The current Gemini key may live in the same project.
**Deleting the project would also delete that key and break AI in the app.**

Safe order:

1. Go to AI Studio → **API keys**. Look at the *Project* column of the key stored in Supabase.
2. If it is the same project: do **not** delete it. Instead:
   * Firebase console → Authentication → *Sign-in method*: disable all providers.
   * Firestore → *Rules*: set `allow read, write: if false;`.
   * Google Cloud → APIs & Services → Credentials: delete the old *Browser key*
     (the auto-created Firebase web key). Restrict the Gemini key to
     "Generative Language API" only.
3. Only if the key is in a different project, and nothing else uses this one:
   Google Cloud → IAM & Admin → Settings → *Shut down*. This takes effect after 30 days and can be undone during that time.

## 5. Approvals still pending

* **Release `v0.1.0-beta.3`.** PR #4 is merged, but the tag and the pre-release have not been created.
* **Temporary QA account.** It is needed to test the Today panel with real data on the emulator.
  It would be created in production Auth and deleted after the test (as in earlier audits).
* **Gemini billing**, for exercise illustrations only. This one is optional.
