# Phase 2 — Three-Repository Comparison (AURA vs AntiGem vs Rakazo)

| Dimension | AURA AI (Primary App) | AntiGem (`antigem/antigem`) | Rakazo (`elie222/rakazo`) |
|---|---|---|---|
| **Commit / Version** | `dcbd951` (Phase 16 + Master Upgrade) | `a2d1a86` (`v2.0.8` / `2.0.9-beta.7`) | `9cbc236` (`v0.1.0` / tag `v0.35.0`) |
| **License** | Repository `nayra-ai/LICENSE` (MIT) + proprietary/AURA assets | **GPL-3.0-or-later** | **Apache-2.0** (+ `NOTICE`) |
| **Primary Platform** | Android APK (`ai.nayra.app`, `targetSdk 35`) + Web PWA + Express | Android native IDE APK (`ai.antigem`, **`targetSdk 28`**) | Full-stack SaaS/self-hosted Node + Expo Mobile |
| **UI Stack** | WebView (`index.html` Reactor Orb + Light Settings) + unbuilt `aura-engine/` XML | **Jetpack Compose** (Material 3, `navigation3`) | React/Web + **Expo 58 / React Native 0.88.2** |
| **Database** | `localStorage` + JSON Vault + Firestore (named DB) + Supabase Postgres (13 tables) + `aura-engine/` Room v1 | JSON/DataStore + Go `modernc.org/sqlite` | **PostgreSQL + Prisma 7.10.1 (186 models)** |
| **AI Personalities / Bots** | Zoya (7 modes) + legacy Ayesha / Abubakkar / Rasheed to restore | Coding agents (`claude`, `codex`, `opencode`, `dsh`, `agy`) + Teams members | Persistent Bots with per-bot model, thinking level, templates |
| **Memory** | Yaaddasht (`memory.ts`, secret filter, 428 confirmation) + Room `MemoryDatabase.kt` | `AgentMemory.kt` + Go `pkg/memory` | `packages/memory` (Space `Isolated`/`Shared`, untrusted attribution) |
| **Task / Routines / Subagents** | `tasks.ts` + `brain.ts` (multi-step state machine) | `JarvisTasks.kt`, `MessageQueueManager.kt`, `ui/teams/RoutinesUi.kt` | `routines` (`in_chat`/`alongside`, `endDate`), `runs` (non-blocking subagents, screen locks) |
| **Terminal / Editor / Git** | `aura-engine` `CodeZipDoctor`, `GitHubDevCommander` (unbuilt) | **Termux `proot`/glibc + Go PTY + Sora Editor 0.23.6 + `GitApiClient`** | Cloud Docker/E2B shell + remote workspace |
| **Browser & Automation** | `toolsAndWeb.ts` + unbuilt `JarvisAccessibilityService.kt` | **WebView + CDP Mux (`WebViewCdp.kt`) + `AutomationAccessibilityService.kt` + Shizuku** | Remote Playwright/Chromium inside sandboxed computer |
| **Voice** | Android `TextToSpeech` + `SpeechRecognizer` + `AudioFocus` + Gemini Live WS | `AgyVoiceCallService.kt`, `JarvisController.kt`, `AndroidSpeechTranscriber.kt` | `expo-speech`, `expo-speech-recognition`, `rakazo-live-audio` |
| **Server Dependency** | **Optional** (`LocalEmbeddedBackend` runs standalone on phone!) | **None** (runs locally on phone via `agy_ide_bridge`; optional PC bridge) | **Mandatory** (Hono API + Worker + Postgres + Sandbox containers) |
