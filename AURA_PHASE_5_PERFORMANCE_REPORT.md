# AURA AI — Phase 5 Voice & Orb Performance Report

- **Polling Avoidance:** Zero background polling loops added for voice or Floating Orb; Android callbacks use OS event listeners (`RecognitionListener`, `UtteranceProgressListener`, `MotionEvent`, `onListenerConnected`, `onServiceConnected`).
- **Resource & Leak Fixes:**
  - `SpeechRecognizer` is now cancelled and destroyed immediately inside `onResults()` and `onError()` as well as `onPause()` and `onDestroy()`, freeing mic & binder handles promptly.
  - `pendingTtsTimer` and `nativeListenTimer` are cleared on every completion, cancellation, or error.
  - `checkDueTasks()` skips DOM/scheduler work when `document.hidden === true`.
- **Runtime Device Measurements (Latency / Memory / CPU / Battery):** **`NOT PERFORMED`** — requires physical Android hardware and profiler (`adb` / Android Studio Profiler unavailable in sandbox).
