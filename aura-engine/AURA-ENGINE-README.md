# AURA engine — preserved JARVIS v1.8.8 native source

This directory is a **byte-for-byte extraction** of the tracked archive
`JARVIS-v1.8.8-65Upgrades-JarvisOS-Ultimate-Edition (1).zip` (341 entries),
with exactly one exception:

| Excluded | Reason | How to restore |
|---|---|---|
| `app/src/main/assets/model-spk/final.ext.raw` (14,929,171 B) | Large binary Vosk speaker model; the archive is already tracked and holds it compressed | `bash scripts/restore-aura-engine-model.sh` |

Everything else — 340 files, 148 Kotlin sources, all 174 `res/` + `assets/`
UI files, Gradle wrapper, manifest, Room memory, AccessibilityService,
`JarvisConversationService`, `GeminiLiveWebSocket`, `MultiProviderAiRouter` —
is preserved here so the engine can be upgraded in place rather than rebuilt.

## Owner decision (2026-12-16)

> "Yar Jarvis v1.8 native isko mene kha tha backend ki trah use karo to jab
> upgrade Karna ha Zoya ki to isme karo or ye nayra user interface se ataach ho"

So: **this tree is the engine/backend**. Zoya upgrades go here. The
**NAYRA UI stays** and is attached to this engine (see
`AURA-AI-ARCHITECTURE.md`). Neither tree is discarded or replaced.

## What is new in this tree (added during the AURA upgrade)

- `app/src/main/java/com/jarvis/assistant/aura/AuraConfig.kt` — loads `aura-config.json`.
- `app/src/main/java/com/jarvis/assistant/aura/ZoyaPersona.kt` — centralized Zoya persona / 7 modes.
- `app/src/main/java/com/jarvis/assistant/aura/AuraToolRegistry.kt` — tool registry façade.
- `app/src/main/java/com/jarvis/assistant/aura/AuraBrain.kt` — bounded task state machine.
- `app/src/main/java/com/jarvis/assistant/aura/AuraBridge.kt` — JS bridge contract.
- `app/src/main/java/com/jarvis/assistant/aura/AuraWebActivity.kt` — hosts the attached NAYRA UI.
- `app/src/main/assets/aura-config.json` — copy of `aura-core/aura-config.json`.
- `app/src/main/res/values/strings.xml` — `app_name` / tagline branding only.

## Build status

**Not built in this environment.** The sandbox has no Android SDK / JDK / Gradle;
the Kotlin and XML changes were statically checked by
`bash scripts/check-aura-native.sh`. A real Gradle build requires the manually
authorized Phase 16 workflow. Do not claim these modules work on a device until
then.
