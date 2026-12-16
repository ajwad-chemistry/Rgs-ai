# NAYRA AI — Fix plan after user report

**User report (Roman Urdu):** *"Maya meri awaaz ka jawab nahi de rahi, UI mein kuch nazar nahi aa raha, itna black hai, permission dalne ki koi jagah nahi … isko theek karne ka plan banao."*

## Root causes found in the code

| # | Symptom | Real cause |
|---|---|---|
| 1 | Pure black screen | `.hero-wrap` has `opacity: 0; transform: scale(.55)` until JS adds `.entered`. If `boot()` threw before `playBootSequence()`, the hero never appeared and the black `.boot-splash` stayed on top (`z-index: 100`). |
| 2 | No place to enter URL / permission | The ⚙ control was a `TextView` with `⚙` at alpha 150 on black — effectively invisible. There was no first-run setup screen and no explicit mic-permission button. |
| 3 | Voice not heard | `window.SpeechRecognition` / `webkitSpeechRecognition` do **not exist in Android WebView**. The code fell back to `MediaRecorder` → `/api/assistant/transcribe`, which needs a configured backend. |
| 4 | No spoken reply | `speechSynthesis` is unreliable/unavailable in WebView; the previous native TTS bridge had been removed. |
| 5 | Silence on backend failure | `/api/assistant/chat` failed with no backend, and the error path only wrote to the chat log — no voice, no clear setup hint. |
| 6 | "Ready" claim was premature | The APK was technically buildable, but the default out-of-box state (no HTTPS backend URL + no provider keys) could not answer. That should have been loud and visible, not silent. |

## Phase 1 — implemented in this build ✅

1. **Never-black UI**
   - Fail-safe script runs before the app: `window.onerror` + 2.2 s timer force `.hero-wrap.entered` and hide the boot splash.
   - `boot()` wrapped in `try/catch/finally`; on error it recovers the UI and shows `UI RECOVERED · CHECK ⚙ SETTINGS`.
2. **Visible setup / permission UI**
   - Replaced invisible ⚙ with a labelled, high-contrast **⚙ SETTINGS** pill.
   - First launch opens a connection dialog automatically.
   - Dialog now shows mic permission state and a **Grant microphone permission** button.
   - A red **connection banner** appears at the top when `NAYRA_BACKEND_READY === false`, with its own ⚙ SETTINGS button.
3. **Native voice in WebView**
   - Added `SpeechRecognizer` bridge (`startListening` / `stopListening`) → transcript delivered to `window.NAYRA_NATIVE_HOOKS.onVoiceResult`.
   - Added single shared `TextToSpeech` bridge (`speak` / `stopSpeaking`).
   - `voiceCtrl.startListening()` prefers the native mic; `speakFallback()` prefers native TTS; `cancelAll()` stops native TTS.
   - Bridge methods are gated to the `https://appassets.androidplatform.net` origin.
4. **Honest offline behaviour**
   - `configResponse()` injects `NAYRA_BACKEND_READY` and a setup message.
   - If chat fails because no backend is set, Maya now **speaks**: *"Backend connect nahi hai. ⚙ Settings mein HTTPS API URL daalein, phir mic dabayein."* and shows the same text in chat.
5. **Delivery**
   - GitHub Actions rebuild succeeded: run `49889168739`, release tag [`nayra-apk-49889168739`](https://github.com/ajwad-chemistry/Rgs-ai/releases/tag/nayra-apk-49889168739). The APK is attached to the Release + Actions artifact and mirrored to Dropbox.

### Phase 1 acceptance checks
- App opens to a visible crimson UI even if JS errors occur.
- ⚙ SETTINGS is readable on first launch; first-run dialog appears.
- Mic permission can be granted from the dialog.
- Tapping mic triggers Android's native speech recognizer; recognised text enters the chat.
- Maya speaks the reply / the setup hint through Android TTS, without any backend.
- If a HTTPS backend URL is entered, `/api/*` + `/ws/*` route to it as before.

## Phase 2 — next (needs your input / credentials) ⏳

1. **Real AI replies**: set `GEMINI_API_KEY` / provider keys + `PROVIDER_VAULT_SECRET` on the Express backend, then enter that HTTPS backend URL in ⚙ SETTINGS. Without this, Phase 1 can only speak the setup hint — it cannot invent AI answers offline.
2. **Release signing**: generate your own keystore, switch from `assembleDebug` to a signed `assembleRelease` / `.aab`.
3. **Voice language**: currently `Locale.getDefault()`; add an in-app Urdu / Roman-Urdu / English selector for `EXTRA_LANGUAGE` and TTS locale.
4. **Wake-word + continuous listening**: re-enable `wakeCtrl` on the native recognizer path.
5. **Code-split the 595 KB JS bundle** for faster first paint on slower phones.
6. **Backend persistence**: replace local `data/maya-store.json` with Supabase/Postgres so a hosted backend survives restarts.
7. **Device QA**: real-phone test of mic permission denial, offline → online switching, TTS interrupt, and service-worker updates.

## Phase 3 — polish 🔧

- Proper onboarding screen with illustrations instead of an AlertDialog.
- In-app diagnostics panel (backend reachable? provider configured? mic granted? TTS available?).
- Push notifications / background sync, biometric lock, Play Store listing.

---

**Honest note:** I should not have called v1 "ready". It was *buildable*, not *usable out of the box*. This plan separates what is fixed now from what still needs your backend URL + API keys.
