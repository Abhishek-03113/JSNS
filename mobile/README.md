# Paperless for Android

The React Native shell opens the deployed Paperless frontend in Android System WebView. The signed-in screens use the same HTML, CSS, fonts, icons, navigation and JavaScript as the website. After deploying a frontend change, the phone gets it on the next page load.

The sign-in and offline quiz screens use the same generated assets from `paperless/src/web`. Run `bun run embed` in `paperless/` after editing those sources, then rebuild the APK to update the bundled pages. No separate mobile theme is needed.

## Try it

Use an Android phone with current Android System WebView and Google Play services. **Try a quiz offline** opens the builder without an account. Choose **See an example**, paste text or pick a paper. This preview keeps work in memory only. Sign in before importing a paper you want to publish.

Tap **Continue with Google**. The APK connects only to `https://paperless.abhiabhi.xyz` for sign-in and the dashboard. Google account selection and consent run through native Google Play services. Android handles document selection, downloads, the back button and opening external links.

## Deploy and configure Google

1. Deploy this branch's Paperless backend with its existing PostgreSQL database and Google **Web application** client. The mobile endpoints use the existing sessions table. Keep the client secret and Google refresh tokens on the server. No new environment variables, migrations, redirect URIs or CORS entries are needed.
2. In the **same Google Cloud project** as the web client and Apps Script executor, open **Google Auth Platform → Clients → Create client → Android**. Use package `com.paperless.mobile` and the SHA-1 certificate fingerprint of the installed APK. Get it from `apksigner verify --print-certs app-release.apk`. Each signing key needs its own matching Android client. For Play distribution use the Play App Signing certificate.
3. Keep the existing Forms and Apps Script scopes. For a project in testing, add testers to **Audience → Test users** and check the server email allowlist. Confirm the server returns its public web client ID and scopes at `GET /auth/mobile/config`. No Android client secret or Firebase configuration is required.
4. Verify sign-in, open a school, then sign out. Confirm the session is revoked. Test APKs use a development certificate and are unsuitable for store distribution.

The Android Google Identity Services authorization client obtains a one-time server code. The server exchanges it with Google, checks verified email, access policy and required scopes, and returns an opaque mobile session. The database stores only its hash and rejects it after one hour. The app attaches the session using a separate host-only Secure, HttpOnly, SameSite=Strict cookie. The web app checks same-origin writes. Mobile sessions cannot create API tokens or authorize MCP clients. The phone encrypts its session with Android Keystore. Signing out through Account revokes the session and clears the cookie. Save work before the hour ends.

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
