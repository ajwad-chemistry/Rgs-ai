# AURA AI — Phase 5 Voice Architecture

## End-to-End Voice Pipeline

`MICROPHONE -> Android SpeechRecognizer / Web Speech / MediaRecorder -> Transcription -> AI Brain (/api/assistant/chat) -> Response -> Gemini TTS / Native Android TextToSpeech`

1. **Android WebView Path (`MainActivity.kt` + `nayra-ai/index.html`):**
   - `voiceCtrl.startListening()` prefers `window.NAYRA_NATIVE.startListeningWithLang(lang)` because Android WebView does not expose browser `SpeechRecognition`.
   - `MainActivity` requests `AudioFocus` (`AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK`), stops active TTS (barge-in), launches `SpeechRecognizer` with locale from `resolveSpeechLocale(langCode)`, forwards partial results (`onVoiceStatus`), final results (`onVoiceResult`), and errors (`onVoiceError`), then immediately destroys `SpeechRecognizer` and abandons audio focus.
   - `speakFallback()` prefers `window.NAYRA_NATIVE.speakWithLang(text, lang)` with `UtteranceProgressListener` (`onTtsStart` / `onTtsDone`) and an 18s max safety timeout.
2. **Browser / PWA Path:**
   - Optional `GeminiLiveVoiceClient` WebSocket -> Web `SpeechRecognition` -> `MediaRecorder` (`/api/assistant/transcribe`) -> server `/api/assistant/speak` WAV FFT playback -> Web `speechSynthesis`.
3. **Contract Layer (`nayra-ai/server/lib/aura/voice.ts`):**
   - Canonical 8-state mapping (`toCanonicalVoiceState`), multilingual detection (`detectVoiceLanguage`), consent-gated wake-word matching (`matchWakeWord`), and echo-suppressed transitions (`transitionVoice`).
