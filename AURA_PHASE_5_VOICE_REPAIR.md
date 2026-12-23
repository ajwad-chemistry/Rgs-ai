# AURA AI — Phase 5 Voice Engine Repair

| Bug ID | Severity | File(s) | Root Cause & Repair |
|---|---|---|---|
| `BUG-P5-01` | HIGH | `nayra-ai/index.html`, `nayra-ai/server/lib/aura/voice.ts` | Added canonical 8-state tracker (`IDLE`, `INITIALIZING`, `LISTENING`, `PROCESSING`, `RESPONDING`, `SPEAKING`, `INTERRUPTED`, `ERROR`), prevented concurrent `submitPrompt()` collisions (`inFlight` abort lock), and guarded `onNativeVoiceResult` against late callbacks after cancellation |
| `BUG-P5-02` | HIGH | `android/app/src/main/java/ai/nayra/app/MainActivity.kt` | Checked `tts.setLanguage()` return code (`LANG_MISSING_DATA` / `LANG_NOT_SUPPORTED`) with graceful `en-IN` fallback + honest `onVoiceStatus` notice; moved `stopListeningInternal()` inside `onResults`/`onError` to prevent `ERROR_RECOGNIZER_BUSY` leaks |
| `BUG-P5-03` | HIGH | `nayra-ai/server/lib/aura/persona.ts` | Expanded `hinglishMarkers` with common Roman Urdu voice terms (`subah`, `lagana`, `mera`, `aaj`, `yaad`, `dilana`, etc.) so mixed-language voice inputs map accurately to `hinglish` (`en-PK`) |
| `BUG-P5-04` | HIGH | `nayra-ai/index.html` | Fixed `voiceCtrl.startListening()` so HUD never remains in `listening` when mic permission is denied or no capture engine is available |
