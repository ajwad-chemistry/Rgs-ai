# AURA AI — Phase 4 Architecture Status

## Module Dependency Map

1. **Android Shell (`android/`, `ai.nayra.app`, minSdk 23, targetSdk/compileSdk 35):**
   - `MainActivity.kt` hosts `WebView` (`WebViewAssetLoader` -> `https://appassets.androidplatform.net/index.html`) + `ComposeView` (`AuraComposeHost`).
   - `AuraServices.kt` provides `AuraVoiceService` (mic FGS declaration), `AuraOverlayService` (`WindowManager` bubble), `AuraNotificationListenerService`, and `AuraAccessibilityService`.
   - `AuraComposeScreens.kt`, `AuraOnboardingModels.kt`, `AuraTheme.kt` render Light Red 5-step onboarding & 15-section settings.
2. **Legacy Native Assistant Tree (`aura-engine/`, `com.jarvis.assistant`):**
   - Preserved intact as reference/legacy native tree (`AuraBrain`, `AuraVoice`, `OrbHelper`, `JarvisConversationService`, `AgentTaskEngine`, `JarvisRoutineManager`).
3. **WebView / PWA Frontend (`nayra-ai/`):**
   - `index.html`: Orb Canvas (`#hero-wrap`), `voiceCtrl`, `audioCtrl`, `wakeCtrl`, `mayaCtrl`, `deviceActionCtrl`, Light Red gates/settings, and `NAYRA_NATIVE_HOOKS`.
   - `src/main.tsx`: `NAYRA_CLOUD` bridge, Firebase Auth (`firebase.ts`), Firestore sync (`firestoreSync.ts`), Super Admin sync (`superAdminSync.ts`), optional Supabase client, and `LocalEmbeddedBackend` (`src/localBackend.ts`).
4. **Express Backend (`nayra-ai/server.ts` & `nayra-ai/server/lib/`):**
   - Core routes: `/api/account/sync`, `/api/maya/*`, `/api/assistant/chat`, `/api/providers/*`, `/api/gemini/*`, `/admin/*`, and `/api/aura/*` (`http.ts` + 13 `aura/*.ts` modules).

## Startup, Lifecycle & Duplication Assessment

- **Startup:** `MainActivity.onCreate` initializes `SharedPreferences`, `AudioManager`, `TextToSpeech`, `WebViewAssetLoader`, `WebView`, `ComposeView`, and loads `LOCAL_URL` or validated HTTPS `currentAppUrl`.
- **Lifecycle:** `onResume` refreshes native permission snapshot & checks `ACTION_AURA_VOICE_TAP`; `onPause` stops active `SpeechRecognizer` & audio focus; `onNewIntent` handles relaunch voice tap; `onBackPressed` dismisses Compose overlay or navigates `WebView`; `onDestroy` cleans up `TextToSpeech`, `SpeechRecognizer`, `Dialog`, and `WebView`.
- **No Unnecessary Duplication Deleted:** Preserved both `aura-engine` and `android` trees, and preserved `LocalEmbeddedBackend` parity with `server.ts`.
