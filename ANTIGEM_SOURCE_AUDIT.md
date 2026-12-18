# Phase 2 — AntiGem Source Audit

- **Repository:** `https://github.com/antigem/antigem`
- **Local Reference Clone:** `sources/antigem/` (excluded via `.gitignore`, original `.git` history preserved)
- **Branch:** `standalone` · **Commit:** `a2d1a86a16fb4201ea2f9ec8af6758fac4419de0`
- **Version:** `2.0.8` (beta `2.0.9-beta.7`, tag `v3.0.0-alpha.2` in tags)
- **License:** `GPL-3.0-or-later` (`sources/antigem/LICENSE`)

## 1. Codebase Composition

| Component | Stack | File Count | Real Capability |
|---|---|---|---|
| **Android App (`app/`)** | Kotlin 2.3.20 + Java, **Jetpack Compose** (`compose.bom:2026.11.01`, `navigation3`, `glance-appwidget`), `compileSdk = 37`, `minSdk = 24`, **`targetSdk = 28`** | 732 `.kt`, 8 `.java` | Full IDE workspace, chat feed, themes, settings search, floating bubble/pet, virtual screen, browser, Sora editor, accessibility service, Jarvis voice. |
| **Go IDE Bridge (`agy_ide_bridge/`)** | Go `1.26.12`, `creack/pty`, `gorilla/websocket`, `modernc.org/sqlite` | 298 `.go` (with `netcap`) | Cross-compiled to `android/arm64` (`agy_ide_bridge.xz`), spawns/bridges CLI agents (`claude`, `codex`, `opencode`, `dsh`, `agy`), Git API, checkpoints, local LLM host, memory DB, PTY, WebSocket hub. |
| **Network Interceptor (`netcap/`)** | Go `1.26.12` | Included in 298 `.go` | Local HTTP/HTTPS capture & MCP proxy (downloaded or bundled in debug). |
| **Terminal (`termux-terminal-emulator*`, `termux-am*`)** | C/Java/Kotlin Termux fork + `glibc-min-arm64.tar.xz` / `proot` / optional chroot | Native + Java | Real on-device Linux shell without root (`proot`), or rooted Ubuntu chroot. |

## 2. Inspected Subsystems & Android Feasibility

- **Jetpack Compose Architecture:** Uses `androidx.compose.material3`, `androidx.navigation3`, `DataStore`, and `SwipeRefresh`. **Feasible in AURA**, though AURA `android/` currently has zero Compose dependencies (`minSdk 23`, `targetSdk 35`, AGP ~8.x vs AntiGem AGP `9.5.1`).
- **Go Bridge + Linux Terminal:** Compiles to ARM64 Android binary, **but relies critically on `targetSdk = 28`** so Android does not enforce W^X `SELinux` `execute_no_trans` blocks on binaries extracted into app data (`LocalServerManager`). Cannot be directly embedded into a Play-compliant `targetSdk = 35` APK without Play rejection or Termux-style process/companion isolation.
- **Code Editor:** `Sora Editor 0.23.6` (`io.github.Rosemoe.sora-editor:*` + TextMate + jcodings). **Directly reusable on Android** (Apache-2.0/MIT-style library, pure JVM/View wrapped in Compose).
- **Browser, Playwright & Puppeteer Integration:** AntiGem does **not** run Node/Chromium Playwright inside the Android JVM; instead `BrowserScreen.kt`, `WebViewCdp.kt`, `CdpBrowserMux.kt`, `BrowserMcp.kt`, and `CdpEndpoint.kt` expose a Chrome DevTools Protocol (CDP) WebSocket mux over Android `WebView` + BrowserMCP on ports `8767/8768` so external Playwright/Puppeteer or agent MCP clients can drive the built-in WebView. **High-value, phone-local pattern.**
- **MCP Servers, Plugins & Skills:** `JarvisMcp.kt`, `AgentSkillsClient.kt`, `PluginBridge.kt`, `CascadeMcpCatalogDialog.kt` — JSON-RPC/HTTP/stdio MCP orchestration. HTTP/in-process MCP is phone-safe; `stdio` Node/Python MCP servers require the Termux/glibc runtime.
- **Coding Agents (`claude`, `codex`, `opencode`, `dsh`, `agy`):** Invoked as external CLI binaries via `agy_ide_bridge` inside `proot`/Linux. Requires Termux bootstrap (~hundreds of MB + user-installed CLI tools).
- **Local Model Support:** `LocalLlmEngine.kt` uses Google AI Edge `litertlm-android:0.18.1` (22 MB native `.so` downloaded at runtime) for on-device GPU inference. **Phone-compatible** on 64-bit ARM devices with ≥6–8 GB RAM.
- **Android Automation:** `AutomationAccessibilityService.kt` + `AndroidAutomation.kt` + `Shizuku 13.1.5` + `VScreen` (virtual display). **Directly adaptable** via standard Android Accessibility + MediaProjection/VirtualDisplay; `WRITE_SECURE_SETTINGS` requires ADB/Shizuku.
- **Voice Assistant (`jarvis/` & `voice/`):** `JarvisController.kt`, `AndroidSpeechTranscriber.kt`, `AgyVoiceCallService.kt`. Overlaps heavily with AURA's `aura-engine/` (`com.jarvis.assistant`) and `MainActivity.kt` voice bridge.

## 3. Verdict

AntiGem's **GPL-3.0-or-later** license and **`targetSdk = 28`** Termux/Go bridge prevent blind code merging into AURA (`targetSdk = 35`). Its **Sora Editor**, **WebView CDP/BrowserMCP pattern**, **LiteRT-LM on-device model contract**, **Compose UI patterns**, and **workspace tool contracts** should be integrated **modularly** (either via clean-room AURA modules or an optional, license-isolated GPL companion plugin/bridge), never overwriting AURA's core APK.
