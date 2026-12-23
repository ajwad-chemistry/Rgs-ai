# AURA AI — Phase 1: Current Architecture Audit

## 1. Dual-Android-Tree + Web/Express Reality

This repository currently contains **three distinct runtime trees**:

| Tree | Namespace / Package | Build / UI Stack | Role in Current APK? |
|---|---|---|---|
| `android/` | `ai.nayra.app` (`MainActivity.kt`) | Gradle + Android SDK 35 (minSdk 23), **WebView (`WebViewAssetLoader`)**, zero Compose, zero Room | **YES — Active APK built by `build-apk.yml`** |
| `nayra-ai/` | Web PWA (`index.html`, `src/*.ts`) + Express (`server.ts`) | Vite 8 + React 19 (note: `App.tsx` is a stub; active UI is `index.html` + `src/main.tsx`!) + Express 4 | **YES — Built into `android/app/src/main/assets/`** |
| `aura-engine/` | `com.jarvis.assistant` (148 Kotlin files) | Gradle + Android SDK 34 (minSdk 26), **XML ViewBinding** (`viewBinding = true`, zero Compose), Room 2.6.1, Vosk, AccessibilityService | **NO — Preserved native engine tree; NOT compiled by CI or linked to `android/`** |

## 2. Active Runtime Data & Auth Flow

```
User (Android APK: ai.nayra.app)
  └── MainActivity.kt (WebViewAssetLoader -> https://appassets.androidplatform.net/index.html)
        ├── UI & Orb: nayra-ai/index.html (9,380 lines; black/crimson Orb + light Settings drawer)
        ├── Cloud Bridge: nayra-ai/src/main.tsx (window.NAYRA_CLOUD)
        │     ├── Firebase Auth (Google Sign-In via popup / WebView onCreateWindow)
        │     ├── Super Admin Firestore (imagined-vertex-m9brs / DB: ai-studio-auraaisuperadmin-...)
        │     └── Optional Supabase Client Auth (VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY)
        ├── Default Backend (Standalone APK): nayra-ai/src/localBackend.ts (LocalEmbeddedBackend)
        │     └── Persists in browser localStorage (`aura_embedded_store_v1`); direct HTTPS calls to 12 AI providers
        └── Optional Remote Express Backend: nayra-ai/server.ts (2,690 lines)
              ├── Auth: RS256 Firebase JWT, Supabase JWT, or HMAC device token
              ├── Moderation Gate: Firestore + Supabase (`checkCombinedServerModeration`)
              ├── Persistence: `data/maya-store.json` + per-UID JSON files + Supabase Bridge (`supabaseBridge.ts`)
              └── AI + Tools: Gemini + 12-provider router + 91-tool registry + /api/aura/* + /admin/*
```

## 3. Build & Config Truths

- **`aura-core/aura-config.json`** (`5,023 B`) is mirrored byte-for-byte to `nayra-ai/server/lib/aura/aura-config.json` and `aura-engine/app/src/main/assets/aura-config.json`.
- **Jetpack Compose:** Absent in both `android/` and `aura-engine/` (`aura-engine/` uses XML layouts + ViewBinding; `android/` uses a programmatic `FrameLayout` + `WebView`).
- **Room Database & DataStore:** `MemoryDatabase.kt` (Room v1) exists only inside `aura-engine/` (`com.jarvis.assistant`), not in `android/`. DataStore is not used; `android/` uses `SharedPreferences` (`nayra_settings`), `aura-engine/` uses `SharedPreferences`/`EncryptedSharedPreferences` + Room, and `nayra-ai/` uses `localStorage` + `data/maya-store.json` + Firestore + Supabase.
