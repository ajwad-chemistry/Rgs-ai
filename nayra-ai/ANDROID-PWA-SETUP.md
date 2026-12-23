# NAYRA AI on Android

## What this package is

This is the NAYRA AI web application configured as an installable Progressive Web App (PWA), plus its Express backend. The repository **also now contains a native Android WebView wrapper** in `../android/` and a GitHub Actions workflow that produces a real, installable APK. See [`../README-APK.md`](../README-APK.md) for the full APK build/deep-scan report.

The web source itself is still a Vite app, not an Android Studio module.

## Option A — installable PWA (no APK)

1. Use Node.js 24.12 or newer on a persistent host.
2. Copy `.env.example` to `.env` and add only the server credentials you actually use. Never upload `.env` to GitHub.
3. From `nayra-ai/`:
   ```sh
   npm ci
   npm run build
   npm run start
   ```
4. Serve the app over HTTPS from a persistent Node host, then open that URL in Chrome on Android.
5. In Chrome, use **Install app** (or **Add to Home screen**).

Set `APP_URL` to the exact frontend origin so the backend sends the correct CORS headers. The Express backend uses persistent local storage and WebSockets; a static/serverless-only host is not a drop-in replacement.

## Option B — native APK

```sh
# from repository root
cd nayra-ai && npm ci && npm run build && cd ..
rm -rf android/app/src/main/assets/*
cp -R nayra-ai/dist/. android/app/src/main/assets/
cd android && ./gradlew assembleDebug
```

Or let GitHub Actions build it and download the `nayra-ai-debug-apk` artifact. The APK serves the bundled `dist/` over a secure `https://appassets.androidplatform.net` origin using `WebViewAssetLoader`, so service workers, `localStorage` and relative API paths work.

Tap the **⚙** button in the app to configure either:

- a full **Page URL** (hosted app + backend), or
- an **API base URL** while keeping the bundled offline shell.

Both must be HTTPS. For the second option set `APP_URL="https://appassets.androidplatform.net"` on the backend.

## What it can do

- Chat using the selected configured AI provider.
- Choose AYESHA AI V7, RASHEED AI, or ABUBEKER AI; rename their displayed names in settings.
- Converse in supported languages, including English, Urdu, Roman Urdu and Hinglish.
- Use browser speech recognition and speech output; Gemini Live voice requires server credentials and device support.
- Use user-scoped memory, profile, reminders, tasks, missions and cloud-sync features where configured.
- Use weather/search and supported device-bridge tools.

## Android limitations

- The APK is a WebView shell. Native Android-only controls still require a compatible paired bridge client.
- AI generation, account sync and server-side tools are not available fully offline. The service worker caches the app shell only.
- YouTube search/play, WhatsApp messaging and call actions are intentionally disabled.
- No provider API keys are bundled in the APK. Keep all secrets on the server.
- The CI artifact is debug-signed. Create your own release keystore for production distribution.
