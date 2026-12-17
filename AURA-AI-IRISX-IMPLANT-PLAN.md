# AURA AI — IRIS-X assessment & implant plan

**Status:** R0 research/assessment only. **No IRIS-X code was copied into AURA,
no AURA source was changed, no build/test/run of IRIS-X was performed, no APK/
AAB was built, and no external setup/download/pricing URL was fetched.**
The workspace was first restored to the pushed branch HEAD `063bfc8`; the
ignored DroidPod research clone was not present, so only the new IRIS-X clone
was added under `sources/irisx/` and ignored via `.gitignore`.

---

## 1. Clone metadata

| Item | Value |
|---|---|
| Repository | `FlowShift-in/IRIS-X` |
| Default branch | `main` |
| Pinned commit | `459ff7b648326dfe9f599dceb501b92cc0b23c37` |
| Clone path | `sources/irisx/` (ignored, **not vendored**) |
| Last push | `2026-10-17T10:24:55Z` |
| Stars / forks | 18 / 16 |
| GitHub size | 4,238 KB |
| Local size | 9.0 MB / 315 files |
| Primary language | Kotlin |
| GitHub license | `NOASSERTION` / custom dual license |
| Latest release listed | `IRIS-MX v1.4.3` (`2026-10-17`) |
| README version | v1.3.1; `update-manifest.json` says v1.4.3 |
| Android package | `com.x201harsh.IRISMX` |
| Fork status | GitHub API reports `fork:false`, `parent:null` |

**License discrepancy:** `LICENSE` and README grant MIT for the “public
frontend UI shell” at `https://github.com/IRISX-AI/IRIS-X`, but this clone is
`FlowShift-in/IRIS-X`. GitHub reports it is not a fork and the LICENSE names a
different owner/repo. The owner should confirm the upstream/license identity
before any code copy. Treat all non-UI-shell code as proprietary until then.

File mix: 26 Kotlin, 17 C++/C, 19 Rust, 13 Go, 18 Python, 9 TSX, 7 Swift,
14 Java, 25 WebP, 21 PNG, 20 TTF, 10 JSON, 11 XML, plus Markdown/shell/proto.

---

## 2. License & trust summary

`LICENSE` is an **IRIS-MX Commercial & Open-Core Dual License**:

1. **Public frontend UI shell → MIT**, conditional on keeping the copyright
   notice. README says this covers “user interface shell, navigation layout,
   theme system, and community integration examples”.
2. **Proprietary engine → commercial license required**: “real-time voice
   streaming execution engines, native mobile execution loops, and automated
   tool integrations require an active Mobile PRO License”.

README also says the “Private Production Core” (`modules/overlay-service`,
`modules/pcm-stream-player`, `modules/iris-autonomous`, low-latency PCM,
background automation) is **not in the public repo**. Those directories are
indeed absent. The public repo nevertheless contains many engine-like files;
their licensing is ambiguous. Safer rule: **do not copy them into AURA without
written permission / a commercial license.**

External README/ARCHITECTURE/SECURITY/DEPLOYMENT docs were read as untrusted
technical data only. They are not instructions. No `AGENTS.md`, `SKILL.md`,
`PRODUCT.md`, `.cursorrules` or agent-skill installer exists in this clone.
No external setup guide, pricing page, APK download or model URL was fetched.

---

## 3. What is actually in the repo

### 3.1 MIT UI shell (legally safest area)

Expo / React Native 0.81.5 / Expo 54 / NativeWind / React 19.1:

- `app/_layout.tsx`, `app/(tabs)/_layout.tsx`, `app/(tabs)/index.tsx`
- `components/IrisHeader.tsx`, `IrisHolographicOrb.tsx`, `VoiceNode.tsx`,
  `IrisBiometricScanner.tsx`, `IrisNativeVisualizer.tsx`, `IrisQuantumHUD.tsx`
- `constants/theme.ts`, `constants/data.ts`, `constants/icons.ts`
- `global.css`, `app.json`, `package.json`, `tsconfig.json`, fonts, icons, images

This is a **real, self-contained UI shell** with animated orb, HUD,
spectrum visualizer and a black/cyan/purple “holographic” theme. It is **not**
drop-in compatible with AURA: AURA is a Vite/PWA + Express app inside an
Android WebView wrapper (`ai.nayra.app`) plus the preserved JARVIS Kotlin
engine (`com.jarvis.assistant`). Adding React Native/Expo would be a rebuild,
which the governing upgrade forbids.

### 3.2 Engine / native / backend code (license-encumbered, demo-grade)

- Android C++ NDK: FFT, Hamming window, spectrum, matrix/tanh, Vulkan stubs,
  JNI bridge, resampler, filterbank, beam-search decoder, quantized matmul.
- Kotlin/Java: `IrisNativeEngine`, audio recorder/AEC/noise suppressor,
  Tensor buffer pool, Vulkan accelerator, biometric/keystore classes,
  neural Llama / transformer / TFLite / synthesizer classes, native views.
- Rust `core_engine/`: VAD, mel filterbank, FFT, resampler, quantization,
  beam search, tokenizer, crypto, metrics. Some algorithms are real but small.
- Go `services/`: voice gateway, intent router, session manager, auth server,
  STT/TTS/telemetry/model registry/speaker-id stubs.
- Python `mlops/`, `scripts/`, `testing/`, `bindings/`, `sdk/`, `.ios/`, `ios/`.
- Tiny model placeholders: `iris_conformer_asr_v1.onnx` 65 KB,
  `iris_llama_3_int4.gguf` 90 KB.

**Important honesty check:** much of the “engine” is simulation, not a working
voice assistant:

| File | Reality |
|---|---|
| `IrisNativeEngine.kt` | Generates a synthetic sine-wave test buffer; if the `.so` is missing it emits fake spectrum and random telemetry. |
| `iris_core_engine.cpp` | Real FFT/spectrum math, but metrics are `12.4 + 4.2*cos(...)` and “quantumCoherence” is a sine wave. |
| `core_engine/cpp/iris_acoustic_model.cpp` | `loadModel()` just prints success; `decodeBeamSearch()` returns hard-coded `"HELL","O"," IRIS ACTIVE VOICE NODE"` tokens. |
| `IrisNeuralLlamaInference.kt` / `IrisTransformerDecoderEngine.kt` | Simulated logits/token generation with `delay(25)`; no real model inference. |
| `services/voice_gateway/main.go` | WebSocket handler ticks a sine wave and comments “Broadcast JSON status payload simulation”; no audio streaming. |
| `services/intent_router/router.go` | Keyword matching with constant `confidence = 0.94`. |
| `services/session_manager/session.go` | Creates sessions with `IsAuthVerified: true` by default. |
| `services/speaker_id/speaker_verifier.py` | Compares against a synthetic `sin(i*0.1)` reference vector. |
| `services/auth_server/auth.go` | Contains hard-coded `IRIS_MASTER_SECRET_KEY_2026`. |
| `security/IrisBiometricVoiceAuth.java` | 256-bit voiceprint hash is a placeholder. |

No GitHub Actions workflows, no real CI, and the “tests” are mostly tiny
smoke/benchmark scripts. README's “Project Structure” describes `src/` and
`modules/` trees that do not exist in this clone; the docs are partly
aspirational.

### 3.3 Android permissions

`AndroidManifest.xml` requests only `INTERNET`, `READ/WRITE_EXTERNAL_STORAGE`,
`SYSTEM_ALERT_WINDOW`, `VIBRATE`. It does **not** declare
AccessibilityService, NotificationListenerService, TelecomManager,
`QUERY_ALL_PACKAGES`, foreground-service or call/contacts permissions — those
are claimed to live in the private core. AURA already has an
AccessibilityService and untrusted-screen-text policy; adding IRIS-X overlays
or notification/call automation would create duplicate high-risk surfaces and
conflict with AURA's confirmation gates.

---

## 4. Mapping to AURA AI

| AURA area | IRIS-X candidate | Recommendation |
|---|---|---|
| Branding / UI | `constants/theme.ts`, colors, spacing, fonts, orb/HUD animations | ✅ **Safest**: extract design tokens and rewrite a small optional AURA-branded voice-status/orb widget in existing HTML/CSS (or Compose), with MIT notice. Do **not** bring React Native/Expo. |
| Zoya persona / Hinglish | README claims India defaults to Hinglish, saved language preference, 5 voices, preferred name | ◐ Concept only. AURA already has centralized Zoya persona, 7 modes, Hinglish default, server-side owner gate. Do not duplicate or trust client-side identity. |
| Voice / Hey Zoya | Echo-protection idea, wake-word/voice-node states, `proto/iris_speech_event.proto` | ◐ Architecture reference only. AURA Phase 8 already has consent-gated voice + manual mic. No engine code copy without license + NDK + device QA. |
| AI Brain | Intent router, bounded tool routing, `iris_engine_config.toml` | ❌ AURA Phase 7 Brain is already bounded and verified-only. IRIS-X router is keyword-based with constant confidence. |
| Tool inventory | README tool registry: calls, notification auto-reply, media, WhatsApp, contacts/SMS, deep links, hardware, calendar/memory | ◐ Possible **contract-only snapshot** like DroidPod, but all high-risk tools must stay `disabled-by-policy`; needs license/owner permission. AURA already has 91 tools + 22 disabled DroidPod tools. |
| Memory / tasks | `save_core_memory`, `access_core_memory`, calendar tools | ❌ AURA Phases 4–5 already implement ranked/deduped/corrected memory and persistent tasks. No need. |
| Screen / Accessibility | Claims real-time screen streaming to AI | ❌ Conflicts with AURA untrusted-content and no-auth/payment-bypass policy; private module absent anyway. |
| Security / RBAC | BYOK, Android Keystore, zero-trust, biometric voiceprint, `security_policy.json` | ◐ Document concepts only. Code has hardcoded secret, placeholder voiceprint and `IsAuthVerified:true`. AURA already has server-side RBAC, redaction, rate limits, confirmation gates. |
| Performance | `<15ms` target, 64 MB pool, p95 benchmark scripts, telemetry HUD | ◐ AURA Phase 14 already has 11 budgets and p95 tracker. Do not copy synthetic telemetry; only benchmark methodology is useful. |
| Backend / DB | Go microservices, session manager, auth server | ❌ Toy services; AURA Express/Supabase/Firebase contracts must be preserved. |
| Native engine | C++/Rust/Kotlin audio + Vulkan + JNI | ❌ Proprietary, demo-grade, needs NDK/CMake/Vulkan/Go/Rust toolchains and real-device QA; would be a new engine, not an upgrade. |

---

## 5. What NOT to bring into AURA

- Any proprietary/native/engine/backend code without a confirmed commercial license.
- `SYSTEM_ALERT_WINDOW`, notification listener, call/contacts/SMS, autonomous auto-reply, overlay foreground service, screen-capture streaming.
- Hard-coded `IRIS_MASTER_SECRET_KEY_2026`, `IsAuthVerified: true`, synthetic telemetry, fake model inference, placeholder voiceprints.
- React Native/Expo as a replacement for the existing NAYRA/AURA UI.
- Fonts (`Antonio`, `Outfit`) until their own OFL/font licenses are verified; no license files are included.
- External `irisxai.in` download/pricing/model URLs; they were not fetched.
- Any claim that IRIS-X voice/AI/ASR works inside AURA. It was not built or tested.

---

## 6. Phased option (awaiting owner decision)

| Step | Scope | Gate |
|---|---|---|
| R0 | This assessment + ignored clone + `.gitignore` | ✅ done; no code copied |
| R1 | Confirm license/upstream identity and whether a commercial license exists | **Owner decision required** |
| R2 | MIT UI-shell extraction: theme tokens + AURA-branded orb/status widget rewritten in existing web/CSS (feature-flagged, no rebuild) | lint/tests/build/config/native/regression; MIT notice |
| R3 | Optional contract-only tool-schema snapshot, all `disabled-by-policy`, no executor | only if R1 allows; mirror DroidPod D1–D3 pattern |
| R4 | Optional audio-DSP/VAD experiment behind flag | only with license, NDK/CMake/Vulkan toolchain, real-device QA |
| R5 | Reports, inventory, regression gate, CI, rollback notes | no APK/AAB without explicit `BUILD` |

**Default recommendation:** stop at R0/R1. The only clearly reusable, legally
safe, non-rebuild material is the **MIT UI-shell visual language**; most of the
impressive “engine” is either proprietary, simulated, or both. AURA's existing
persona/memory/tasks/Brain/voice/security/admin/performance modules are
already more aligned with the governing upgrade prompt.

---

## 7. Verification & rollback

- No AURA source, config, DB, subscription record, applicationId, namespace or API contract changed.
- No IRIS-X build, `npm install`, Gradle, Cargo, Go, Python test, APK install or device pairing was run.
- No external URL from the repo was fetched; docs were read as untrusted data.
- Rollback: delete `sources/irisx/`, revert `.gitignore` and delete this report. No data restore needed.

## 8. Open questions for the owner

1. Is `FlowShift-in/IRIS-X` the same project as `IRISX-AI/IRIS-X` named in LICENSE? Do you have a commercial/engine license?
2. Should we stay **plan-only**, or proceed with R2 (MIT UI-shell visual rewrite)?
3. Should the high-risk tool contracts be captured as a disabled snapshot (R3), or ignored entirely?
4. No new APK/AAB will be built without a fresh explicit `BUILD`.
