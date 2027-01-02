# Paperless for Android

This React Native client shares the Paperless quiz parser, payload validator and report formatting code. Keep the sibling `paperless` directory when building. It uses the school's deployed Paperless API over HTTPS.

## Try it

Install the test APK on Android 7.0 or newer. **Try the quiz builder offline** opens the editor without an account. Choose the sample paper, paste text or open a UTF-8 TXT or DOCX file. Check flagged answers and quiz settings. The offline preview keeps work in memory only. Sign in before importing a paper you want to publish.

To work online, enter the Paperless site origin (e.g. `https://school.example.org`) and tap **Sign in with Google**. Use a device with current Google Play services.

- **School** manages schools, attendance, classes, staff, access, facilities, daily dishes, holidays and stock. View activity and save English or Marathi reports as PDF or XLSX with the system file picker.
- **New quiz** prepares papers, reviews answers and creates a Google Form.
- **My forms** lists results, refreshes response counts, retries failures, shares student links and opens Google Forms for editing.
- **Account** opens the web school dashboard and signs out. Use the web dashboard for advanced meal norms, menu planning and connector administration.

## Deploy and configure Google

1. Deploy this branch's Paperless backend with its existing PostgreSQL database and Google **Web application** client. The mobile endpoints use the existing sessions table. Keep the client secret and Google refresh tokens on the server. No new environment variables, migrations, redirect URIs or CORS entries are needed.
2. In the **same Google Cloud project** as the web client and Apps Script executor, open **Google Auth Platform → Clients → Create client → Android**. Use package `com.paperless.mobile` and the SHA-1 certificate fingerprint of the installed APK. Get it from `apksigner verify --print-certs app-release.apk`. Each signing key needs its own matching Android client. For Play distribution use the Play App Signing certificate.
3. Keep the existing Forms and Apps Script scopes. For a project in testing, add testers to **Audience → Test users** and check the server email allowlist. Confirm the server returns its public web client ID and scopes at `GET /auth/mobile/config`. No Android client secret or Firebase configuration is required.
4. Verify sign-in, open a school, then sign out. Confirm the session is revoked. Test APKs use a development certificate and are unsuitable for store distribution.

The Android Google Identity Services authorization client obtains a one-time server code. The server exchanges it with Google, checks verified email, access policy and required scopes, and returns an opaque mobile session. The database stores only its hash and rejects it after one hour. Mobile sessions cannot create API tokens, act as browser cookies or authorize MCP clients. The phone encrypts its session with Android Keystore. Sign-out clears it locally and requests revocation on the server. If offline, the server's expiry still applies. Save work before the hour ends.

## Build and test

Use Node 24, npm, JDK 17, Android SDK Platform 35, Build Tools 35.0.0 and platform-tools. Set `ANDROID_HOME`. From `mobile/` run

```sh
npm ci
npm run typecheck
npm test
cd android
./gradlew assembleRelease
```

The standalone APK is at `android/app/build/outputs/apk/release/app-release.apk`. For development run `npm start` and `npm run android` in separate terminals under `mobile/`.

Backend tests use Bun and a disposable PostgreSQL database as described in [Paperless](../paperless/README.md). Run `bun test test/app.test.ts -t 'Android Google sign-in'` from `paperless/` to exercise the mock Google exchange, scope and identity checks, credential isolation, logout and expiry. Never target production data.
