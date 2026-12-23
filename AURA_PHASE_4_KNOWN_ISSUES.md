# AURA AI — Phase 4 Known Issues & Phase 5 Handoff

## 1. Known Issues & Environment Limitations

1. **Physical Android Hardware & Gradle Unavailable in Sandbox:** `java`, `javac`, `gradle`, `adb`, and Android SDK are absent in the sandbox environment. Kotlin files are statically validated (syntax/delimiter/API audit), while device runtime tests remain `NOT PERFORMED`.
2. **Firebase App Check & Release Keystore:** Not configured (no credentials supplied; debug signing only in CI).
3. **Optional External Services:** Remote Supabase sync and live Gemini/provider responses depend on configured environment secrets / user API keys.

## 2. Phase 5 Handoff Dependencies (Voice Engine, Orb, HUD & Android Services)

Phase 4 core stability, auth/UID, UI, and security repairs are complete. Phase 5 will inspect and repair:
1. Complete `MICROPHONE -> SpeechRecognizer -> Transcription -> Brain -> Response -> TTS` pipeline and strict 8-state voice model (`IDLE`, `INITIALIZING`, `LISTENING`, `PROCESSING`, `RESPONDING`, `SPEAKING`, `INTERRUPTED`, `ERROR`).
2. Multilingual transcription honesty (`ur-PK`, `Roman Urdu`, `en-IN/PK/US`, mixed-language) & TTS voice/language checks + audio focus echo prevention.
3. `AuraOverlayService` Floating Orb drag/tap/long-press/position persistence/background recovery & `#hero-wrap` HUD state synchronization (`LISTENING` only when actually listening).
4. Android `AccessibilityService`, `NotificationListenerService`, `AuraVoiceService` FGS boundaries, and WebView bridge validation.
