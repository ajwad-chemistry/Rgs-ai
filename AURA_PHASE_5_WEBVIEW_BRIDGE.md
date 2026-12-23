# AURA AI — Phase 5 Native / WebView Bridge Report

- **Bridge Object:** `window.NAYRA_NATIVE` (`MainActivity.NativeBridge`)
- **Callback Object:** `window.NAYRA_NATIVE_HOOKS` (`nayra-ai/index.html`)

## Security & Thread-Safety Controls

1. **Origin Guard (`BUG-P4-01` fixed):** `isAssetOrigin()` reads UI-thread-updated `@Volatile currentPageIsAssetOrigin` (`https://appassets.androidplatform.net/...`) before executing voice, TTS, or overlay service methods — preventing unauthorized external web pages from invoking native mic/TTS/overlay APIs and preventing `JavaBridge` thread crashes.
2. **Thread Safety:** All `WebView` (`evaluateJavascript`), `Dialog`, `SpeechRecognizer`, `TextToSpeech`, and `Service` calls dispatch through `runOnUiThread { ... }`.
3. **Lifecycle Cleanup:** `onPause()` calls `stopListeningInternal()`; `onDestroy()` denies pending `PermissionRequest`, dismisses `oauthPopupDialog`, stops `SpeechRecognizer` & `TextToSpeech`, removes `NAYRA_NATIVE`, and destroys `WebView`.
4. **Callbacks Audited:** `onVoiceResult`, `onVoiceStatus`, `onVoiceError`, `onNativeVoiceTap`, `onNativeOpenChat`, `onTtsStart`, `onTtsDone`, `onPermissionsChanged`, `onNativeTriggerSignIn`, `onNativeRetryUid`, `onNativeSignOut`, `onNativeAcceptPrivacy`, `onNativeProfilePatch`, `onNativeOpenTab`, `onNativeExportData`, `onNativeClearChats`.
