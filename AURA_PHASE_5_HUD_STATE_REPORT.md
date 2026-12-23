# AURA AI — Phase 5 HUD State Synchronization Report

| Canonical State (`voiceCtrl.phase`) | HUD Orb State (`currentState`) | Visual Behavior | Honesty & Guardrail |
|---|---|---|---|
| `IDLE` | `idle` | Dark-gold breathing cadence | Default resting state |
| `INITIALIZING` | `idle` (until mic confirmed) | Brief ticker feedback | Never enters `listening` before stream/recognizer starts (`BUG-P5-04`) |
| `LISTENING` | `listening` | Live mic FFT waveform / listening halo | Only active while mic stream or native `SpeechRecognizer` is running |
| `PROCESSING` | `thinking` | Thinking pulse + Stop button visible | `inFlight` lock prevents duplicate prompt submission |
| `RESPONDING` | `thinking` -> `speaking` | Streams response into chat drawer | Syncs memory/tasks mutations cleanly |
| `SPEAKING` | `speaking` | TTS audio FFT or native `onTtsStart`/`onTtsDone` pulse | Barge-in tap cancels TTS cleanly before reopening mic |
| `INTERRUPTED` | `idle` or `listening` | Immediate stop & cleanup | Aborts `fetch`, stops `SpeechRecognizer` & `TTS` |
| `ERROR` | `anger` (2.6s) -> `idle` | Error message in ticker + retry card | Restores `idle` automatically |
