# AURA AI — Phase 5 Language & Transcription Tests

| Language / Script | Sample Input | Detected Locale (`voice.ts` / `persona.ts`) | Transcript Preservation (`normalizeTranscript`) | Automated Result |
|---|---|---|---|---|
| Urdu (Perso-Arabic) | `میرا ٹاسک یاد دلانا` | `ur` -> `ur-PK` | Preserved (`میرا ٹاسک 123` verified) | **PASS** (Unit Test #8, #38, #91) |
| Hindi (Devanagari) | `नमस्ते ज़ोया` | `hi` -> `hi-IN` | Preserved without destructive transliteration | **PASS** (Unit Test #8) |
| Roman Urdu / Hinglish | `kal subah alarm lagana please` | `hinglish` -> `en-PK` | Preserved (`kal subah alarm lagana please`) | **PASS** (Unit Test #91) |
| English | `Open the schedule dashboard` | `en` -> `en-US` | Preserved | **PASS** (Unit Test #91) |

- **TTS Pack Honesty (Android `MainActivity.kt`):** If `tts?.setLanguage(locale)` returns `LANG_MISSING_DATA` or `LANG_NOT_SUPPORTED`, `speakWithLang` falls back to `Locale("en", "IN")` and reports `TTS FALLBACK · <tag> PACK MISSING` instead of failing silently. Physical device TTS playback remains `NOT PERFORMED`.
