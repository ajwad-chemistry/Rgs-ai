# AURA AI — Voice & Audio System

## 1. Zoya Multilingual Support

- Supports Urdu (`ur-PK`), Hindi/Hinglish (`en-IN` / `hi-IN`), Pakistani English (`en-PK`), and US English (`en-US`), plus automatic language detection (`detectLanguage` in `server/lib/aura/persona.ts`).
- 7 Zoya personality modes (`normal`, `dost`, `professional`, `study`, `technical`, `serious`, `funny`) selectable from Settings → Zoya.

## 2. Native Android Voice Bridge (`MainActivity.kt`)

- **Audio Focus Management:** Requests transient assistant speech audio focus (`AudioFocusRequest` on API 26+, `AudioManager.requestAudioFocus` on older APIs) before TTS/STT and abandons focus on completion, error, stop, or `onDestroy()`.
- **Barge-In Support:**
  - In `index.html`, tapping the Reactor Orb (`triggerOrbVoiceTap()`) while Zoya is `speaking` interrupts TTS immediately and transitions straight to `listening`.
  - In `MainActivity.kt`, `startListeningWithLang` halts active `TextToSpeech` playback before starting `SpeechRecognizer`.
- **Duplicate Transcript Guard:** `MainActivity.kt` debounces identical `onResults` transcripts arriving within `1800ms` so duplicate Android callbacks never send duplicate prompts.
- **Permission & Wake Safety:** Manual tap-to-talk is always available; wake-word listening (`"Hey Zoya"`) requires explicit consent (`wakeWordEnabled`).
