# NAYRA AI — APK build (GitHub Actions)

**Roman Urdu TL;DR:** Dropbox wali `nayra-android-pwa-source.zip` ko deep-scan karke bugs fix kiye, source is repo mein `nayra-ai/` mein hai, aur ek native Android WebView wrapper `android/` mein add kiya. GitHub Actions (`.github/workflows/build-apk.yml`) web app build karke **debug-signed `nayra-ai-debug.apk`** artifact banata hai. APK ke andar ⚙ settings se aap apna HTTPS backend / hosted app URL de sakte hain. AI chat ke liye backend + provider API keys chahiye; sirf APK se AI offline kaam nahi karega.

> **v2 fix (user report ke baad):** black-screen fail-safe, visible **⚙ SETTINGS** button, first-run connection dialog, explicit mic-permission button, native `SpeechRecognizer` + `TextToSpeech` bridges, connection banner, aur backend na hone par awaaz mein wazeh setup message. Poori root-cause list + aage ka plan [`FIX-PLAN.md`](FIX-PLAN.md) mein hai. Maine v1 ko "ready" kehna galat tha — wo *buildable* tha, *usable out-of-the-box* nahi.

---

## 1. What is where

| Path | Purpose |
|---|---|
| `sources/nayra-android-pwa-source.zip` | Original Dropbox archive (untouched reference). |
| `nayra-ai/` | Fixed PWA + Express backend source (extracted from the archive). |
| `android/` | Native Android WebView wrapper (Gradle / Kotlin). |
| `.github/workflows/build-apk.yml` | CI: lint → test → Vite build → copy `dist/` → `assembleDebug` → upload APK. |
| `build-artifacts/nayra-ai-debug.apk` | Verified debug APK in this workspace; also attached to the GitHub Release and the Actions artifact. |

## 2. Getting the APK from GitHub

**Direct download:**

- GitHub Release: [github.com/ajwad-chemistry/Rgs-ai/releases](https://github.com/ajwad-chemistry/Rgs-ai/releases) → newest **NAYRA AI debug APK** pre-release → `nayra-ai-debug.apk`. The successful build for this session is run `49754618102` / tag [`nayra-apk-49754618102`](https://github.com/ajwad-chemistry/Rgs-ai/releases/tag/nayra-apk-49754618102). A `nayra-ai-debug.apk.sha256` checksum is attached too.
- Dropbox mirror: [nayra-ai-debug.apk](https://www.dropbox.com/scl/fi/tm8lsumvdphad1t4od249/nayra-ai-debug.apk?rlkey=l22w1jvzgabzxshp2nevpocw4&dl=1) (use `dl=1` for a direct download).

The workflow runs automatically on pushes to `arena/**` that touch `nayra-ai/`, `android/`, `sources/`, or the workflow file. It can also be started manually:

```bash
gh workflow run "Build NAYRA AI APK" --ref arena/60821046-rgs-ai
# optional: --field app_url=https://your-nayra-host.example
gh run list --workflow "Build NAYRA AI APK"
gh run download <run-id> --name nayra-ai-debug-apk
```

You can also open the run in the GitHub UI and download the **`nayra-ai-debug-apk`** artifact. In this workspace the same file is at `build-artifacts/nayra-ai-debug.apk` (SHA-256 `26c3bab47678288a36c794410e348e552673b750eb6bb791968457da199ef49f`).

> This is a **debug-signed** APK, suitable for sideloading/testing. For Play Store or production distribution, generate your own release keystore and sign a release build.

## 3. Making the AI features work

The bundled UI works offline (design, animations, local controls), but chat, voice, memory, tasks and provider calls need the Express backend from `nayra-ai/server.ts` plus at least one configured AI provider key.

Open the app and tap the clearly visible **⚙ SETTINGS** button (top-right) — it also opens automatically on first launch. You have two options:

1. **Page URL** — enter the full HTTPS URL where you deployed this web app + backend. The WebView loads that URL directly and all `/api/*` and `/ws/*` calls are same-origin.
2. **API base URL** — leave Page URL empty (bundled offline shell) and enter only the HTTPS backend origin, e.g. `https://api.example.com`. The APK injects this into `nayra-config.js` and rewrites `/api/*` + `/ws/*` to that host.

The same dialog has a **Grant microphone permission** button. Even with no backend, tapping the mic now uses Android's native speech recognizer and Maya speaks the setup hint through native TTS — so the app is no longer silent/black out of the box.

For option 2, the backend must allow the APK origin:

```bash
APP_URL="https://appassets.androidplatform.net"
```

`server.ts` now sends the matching CORS headers (including `Authorization` preflight) when `APP_URL` is set. Use the exact origin, not `*`, if you want credentialed requests. Never put provider keys or `.env` inside the APK — they belong on the server.

## 4. Build locally (optional)

Requirements: Node 24+, JDK 17, Android SDK 35.

```bash
cd nayra-ai
npm ci
npm run lint && npm test && npm run build
cd ..
rm -rf android/app/src/main/assets/*
cp -R nayra-ai/dist/. android/app/src/main/assets/
cd android
./gradlew assembleDebug
# → app/build/outputs/apk/debug/app-debug.apk
```

## 5. Deep-scan findings that were fixed

| # | Issue | Fix |
|---|---|---|
| 1 | `vite.config.ts` used `__dirname` in an ESM config (Vite 8 warning / future native-loader breakage). | Replaced with `fileURLToPath(new URL('.', import.meta.url))`. |
| 2 | Dev service worker was enabled in production config (`devOptions.enabled: true`), causing stale cached assets during development. | Disabled it; production SW still generated. |
| 3 | PWA manifest used absolute `/` for `id`, `start_url`, `scope` and icons; HTML used `/icon.svg`, `/manifest.webmanifest`, etc. Broke sub-path hosting and `file://`/WebView shells. | Switched to relative `./` URLs and `base: './'`. |
| 4 | Service worker was registered twice: plugin-injected `/registerSW.js` plus app code, both with absolute `/sw.js`. | `injectRegister: null`; app now registers `new URL('sw.js', document.baseURI)`. |
| 5 | Workbox precache glob omitted `.webmanifest`; `/api/` denylist only matched the domain root. | Added `webmanifest` and path-insensitive `/\/api\//`, `/\/ws\//` denylists. |
| 6 | `POST /api/assistant/speak` used raw `fetch()` and skipped the auth-token wrapper used by every other API call. | Changed to `cloudFetch()`. |
| 7 | WebSocket URLs were hard-wired to `location.host`; impossible to point the bundled shell at a separate API host. | Added `socketOrigin()` honoring `NAYRA_WS_BASE` / `NAYRA_API_BASE`. |
| 8 | No CORS support on the Express backend, so a PWA/APK on another origin could not call `/api/*`. | Added configurable `APP_URL` CORS + `OPTIONS` preflight middleware. |
| 9 | SPA catch-all `app.get('*')` returned `index.html` (200) for unknown `/api/*` routes instead of JSON 404. | Added `/api` 404 JSON handler before the static fallback. |
| 10 | Android wrapper loaded `file:///android_asset/...` with absolute asset paths, exposed a JS interface to any page, opened arbitrary schemes, and had no fallback launcher icon for API 23–25. | Rewrote with `WebViewAssetLoader` over a secure HTTPS origin, removed the JS interface, restricted schemes to HTTPS, added fallback PNG launcher icons, added runtime mic permission + in-app connection settings. |
| 11 | `server.allowedHosts` was hard-coded to two hosts. | Added `127.0.0.1` and `VITE_ALLOWED_HOSTS` override. |
| 12 | `includeAssets` duplicated icon precache entries. | `includeManifestIcons: false` + cleaned glob patterns. |

Validation performed locally: `npm ci`, `npm run lint` (tsc), `npm test` (17/17 passing), `npm run build` (PWA + service worker generated), inline classic-script `node --check`, `npm audit --omit=dev` (0 vulnerabilities), and a production Express smoke test for CORS/preflight/static/unknown-API behavior.

## 6. Known limitations

- No provider API keys are bundled. Configure `GEMINI_API_KEY` / provider keys and `PROVIDER_VAULT_SECRET` on the server (see `nayra-ai/.env.example`).
- The Express backend uses persistent local files and WebSockets; a serverless/static-only host is not a drop-in replacement.
- Firebase/Supabase auth, Firestore sync and Gemini Live Voice need their own project credentials and redirect/origin allowlists.
- The APK is debug-signed and portrait-only, matching the original phone-sized design.
