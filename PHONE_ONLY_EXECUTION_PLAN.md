# Phase 2 — Phone-Only Execution Plan

## 1. Local Android Alternatives for Server-Dependent Features

| Feature | Source Server Dependency | Phone-Only Local Execution Path | Cannot Run Locally? |
|---|---|---|---|
| **AI Chat & Reasoning** | Remote API server / Rakazo Hono API | `LocalEmbeddedBackend` (`nayra-ai/src/localBackend.ts`) calling user BYOK APIs directly over HTTPS, plus optional LiteRT-LM on-device GPU download for offline chat. | Large frontier models (GPT-5, Claude, Gemini) still require optional online model APIs (kept cleanly separate from local core). |
| **Yaaddasht Memory & Multi-Conv Chat** | Rakazo PostgreSQL (186 Prisma models) | Local Room SQLite (`MemoryDatabase.kt`) + `localStorage` / encrypted file store on Android; cloud sync is optional/additive. | Full 186-table multi-tenant org Postgres schema is unnecessary and omitted. |
| **Background Routines & Reminders** | Rakazo `@rakazo/worker` + Bull/cron | Android `WorkManager` (`PeriodicWorkRequest` / `OneTimeWorkRequest`) + `AlarmManager` (`SCHEDULE_EXACT_ALARM`) + local routine state. | Webhooks from external SaaS services while phone has no public IP require optional cloud relay. |
| **Browser Automation** | Rakazo Docker Chromium + Playwright container | Android `WebView` + injected DOM/accessibility scripts + local JS CDP bridge (no Node/Chromium binary needed). | Multi-tab headless desktop Chromium extensions / Playwright server farm cannot run natively on non-rooted Android. |
| **Phone & Screen Automation** | AntiGem `AutomationAccessibilityService` / DroidPod | Native Android `AccessibilityService`, `NotificationListenerService`, `SYSTEM_ALERT_WINDOW`, `AudioManager`, `Intent` launcher inside `ai.nayra.app`. | `WRITE_SECURE_SETTINGS` & ADB-level actions require user granting Shizuku or ADB manually. |
| **Terminal & CLI Coding Agents** | AntiGem `proot`/glibc + `targetSdk 28` + Go bridge | Basic SAF file/git viewer + Sora Editor run inside AURA; full Linux terminal (`claude`, `codex`, `opencode`) delegates via `Intent`/MCP to optional GPL-3.0 Companion APK (`ai.antigem`) when installed. | Arbitrary `execve` Linux binaries inside `targetSdk 35` Play-compliant APK. |
| **Hosted Meetings / Telephony / Cloud Sandboxes** | Rakazo `adapters/computer`, `telephony`, `meeting` | **Explicitly marked Cloud-Only / Optional:** Do not bundle or require VPS, Docker, E2B, or Twilio on phone. | Yes — cloud sandboxes, PSTN telephony, and hosted bot emails require remote infrastructure. |
