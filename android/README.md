# NAYRA AI — Android WebView wrapper

This Gradle project wraps the built PWA (`nayra-ai/dist/`) in a native Android app.

## How it works

- `WebViewAssetLoader` serves `app/src/main/assets/` from the secure origin
  `https://appassets.androidplatform.net/` instead of `file://`. Service workers,
  `localStorage`, the web manifest and relative `/api/*` paths therefore work.
- `MainActivity` intercepts `/nayra-config.js` and injects the operator's
  `NAYRA_API_BASE` / `NAYRA_WS_BASE` at runtime. No backend host is hard-coded in
  the APK assets.
- A small ⚙ button opens a settings dialog for a full HTTPS **Page URL** or a
  separate HTTPS **API base URL**. Both are stored in `SharedPreferences`.
- Runtime `RECORD_AUDIO` permission is requested only when the page calls
  `getUserMedia`. Denying it leaves the typed UI usable.
- Only HTTPS navigation is allowed; external HTTPS links open in the browser and
  all other schemes (`http`, `tel:`, `whatsapp:`, `intent:`, `file:`) are blocked.
- No `JavascriptInterface` is exposed to web content.

## Build

```bash
# from repository root
cd nayra-ai && npm ci && npm run build && cd ..
rm -rf android/app/src/main/assets/*
cp -R nayra-ai/dist/. android/app/src/main/assets/
cd android
./gradlew assembleDebug
# → app/build/outputs/apk/debug/app-debug.apk
```

The GitHub Actions workflow (`.github/workflows/build-apk.yml`) does all of this
automatically and uploads `nayra-ai-debug.apk` as a run artifact.

## Signing

`assembleDebug` uses the auto-generated Android debug key. For a release build,
create your own keystore and configure `signingConfigs` in `app/build.gradle.kts`.
Never commit a keystore or its passwords.

## Requirements

- JDK 17
- Android SDK platform 35 + build-tools 35.0.0
- Gradle 8.9 (wrapper included)
- minSdk 23 / targetSdk 35 / compileSdk 35
