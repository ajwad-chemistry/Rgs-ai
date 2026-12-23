# AURA AI — Phase 5 Known Limitations

1. **Physical Device Runtime Verification Pending:** Microphone STT latency, Google Voice typing / OEM `SpeechRecognizer` Urdu/Roman Urdu accuracy, `TextToSpeech` Urdu voice pack presence, Bluetooth/audio-focus ducking, and `AuraOverlayService` touch/drag across Android OEMs (MIUI/OneUI/ColorOS) have **`NOT PERFORMED`** physical-device verification in this sandbox.
2. **Continuous Hands-Free Wake Word inside WebView:** True low-power always-on `"Hey Zoya"` hotword detection is not active inside WebView; `wakeCtrl.start` surfaces an explicit manual-tap / Gemini Live notice rather than faking background wake-word listening.
3. **Android Background Execution:** `AuraOverlayService` & `AuraVoiceService` obey Android 13–15 `SYSTEM_ALERT_WINDOW` and microphone foreground-service restrictions; unrestricted background execution is never promised.
