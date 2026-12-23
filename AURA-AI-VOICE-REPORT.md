# AURA AI — Phase 8: Voice engine report

**Wake word:** "Hey Zoya" · **Manual mic:** always available · **Hands-free:** consent + authorization required

---

## 1. Shared contract

| Layer | File | What it provides |
|---|---|---|
| Canonical config | `aura-core/aura-config.json` → `voice` | wake word, consent, languages, hybrid mode, echo note |
| Web backend | `server/lib/aura/voice.ts` | `buildVoiceConfig`, `matchWakeWord`, `detectVoiceLanguage`, `shouldBargeIn`, bounded `VoiceSession` state machine, `VOICE_CAPABILITIES` |
| Web shim | `public/nayra-config.js` | additive `window.AURA_VOICE` (all `NAYRA_*` globals preserved) |
| Active WebView wrapper | `android/.../MainActivity.kt` `configResponse()` | same `window.AURA_VOICE` injected in the APK |
| Preserved engine | `aura-engine/.../aura/AuraVoice.kt` | Kotlin wake/locale/barge-in contract |
| Preserved engine | `aura-engine/.../aura/ZoyaPersona.kt` | wake-word + consent line in Zoya's system instruction |

## 2. Requirement mapping

| Requirement | Implementation | Verified? |
|---|---|---|
| "Hey Zoya" wake word | `matchWakeWord()` with consent + authorization gate; variants `zoya / hi zoya / hello zoya / suno zoya / زویا` | ✅ unit-tested |
| Backward compatibility | JARVIS engine wake phrases **extended**, not replaced: Vosk grammar, `VALID_WAKE_PHRASES`, stop commands, `CommandParser`, `DomainNormalizer`, `MemoryManager` and `PromptGenerator` now accept both "Hey Jarvis" and "Hey Zoya" | 🟡 static source check |
| Manual mic | always available regardless of wake consent (`manualMicAlwaysAvailable: true`) | ✅ config-tested |
| Authorized hands-free | `wakeWordRequiresConsent` + `handsFreeRequiresAuthorization`; HTTP detect denies without both | ✅ integration-tested |
| Urdu / Roman Urdu / English / Hinglish | `detectVoiceLanguage()` → `ur-PK / hi-IN / en-PK / en-US`; exact-token detection avoids "thi"-in-"this" false positives | ✅ unit-tested |
| TTS | existing native `TextToSpeech` bridge (v2 APK) preserved; voice name from profile | 🟡 existing, not device-tested |
| Barge-in | `shouldBargeIn()` only while `speaking`, with confidence ≥ 0.3; state machine counts interruptions | ✅ unit-tested |
| Echo / noise handling | `echoSuppressed` flag during listening/speaking, `noiseSuppression: true`, `echoCancellation` requirement recorded | 🟡 logic only; hardware verification pending |
| Hybrid online/offline | config documents Vosk on-device wake/STT + online provider; no model was retrained | 🟡 documented |
| External content | screen/OCR/notification text is never treated as authorization | ✅ persona rules |

## 3. HTTP surface (additive)

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/aura/voice/config` | shared config + honest capabilities |
| GET | `/api/aura/voice/status` | current bounded session state |
| POST | `/api/aura/voice/detect` | transcript → wake match + language + audit |
| POST | `/api/aura/voice/event` | bounded state transition |

## 4. Verification

| Check | Result |
|---|---|
| `npm run lint` | ✅ |
| `npm test` | ✅ **53/53** (5 new voice tests) |
| Wake consent/authorization gate, multilingual variants, locale mapping, barge-in, state machine | ✅ |
| HTTP config / detect denial / accepted wake / session events | ✅ |
| Native Kotlin delimiter balance vs original archive | ✅ deltas 0 for braces, +3/+3 parens (additive conditions) |
| `scripts/check-aura-native.sh` | ✅ |
| Real device mic → STT → reply → TTS → barge-in | ❌ **not tested** (no device, no APK built) |
| Gradle compile of Vosk grammar / wake phrases | ❌ **not compiled** (no Android SDK) |

## 5. Known limitations

- `AuraVoice.kt` and the Zoya wake phrases are **source-level** changes; they need a Gradle build and on-device QA before anyone should claim "Hey Zoya" works.
- `deviceTested: false` is intentionally exposed in `/api/aura/voice/config`.
- No acoustic echo cancellation implementation was added; only the requirement and a state flag.
- Wake-word listening is battery-sensitive; the config requires explicit consent rather than enabling it by default.
