# Phase 2 — License Compliance & Legal Boundary Report

## 1. License Inventory

| Project | License | Copyleft Strength | Key Obligations |
|---|---|---|---|
| **AURA AI (`nayra-ai/` + `android/`)** | MIT (`nayra-ai/LICENSE`) + AURA project terms | Permissive | Preserve MIT copyright & permission notice. |
| **AntiGem (`sources/antigem/`)** | **GPL-3.0-or-later** (+ Termux GPLv3) | **Strong Copyleft** | Any derivative work or compiled binary statically/dynamically linked with GPL-3.0 Kotlin/Go code **must be licensed and distributed as complete corresponding source under GPL-3.0-or-later**. |
| **Rakazo (`sources/rakazo/`)** | **Apache-2.0** (+ `NOTICE` for OpenMausBot Apache-2.0 & Nous Research MIT) | Permissive + Patent Grant + `NOTICE` retention | Retain copyright, license, `NOTICE` attributions, and state modifications (`Apache-2.0 §4`). Compatible with MIT/AURA and one-way compatible with GPL-3.0. |
| **Third-Party Libraries (Selected)** | Sora Editor (MIT/Apache), OkHttp/Retrofit/Room/Compose/Firebase (Apache-2.0), LiteRT-LM (Apache-2.0) | Permissive | Standard Apache-2.0 / MIT attribution in About/Licenses screen. |

## 2. Hard Integration Rules (Legal & Technical Boundary)

1. **NEVER copy-paste or compile AntiGem GPL-3.0 source files directly into AURA's closed/MIT core APK (`ai.nayra.app`)** unless the owner explicitly elects to release the entire combined AURA APK source under `GPL-3.0-or-later`.
2. **Safe AntiGem Integration Paths:**
   - **Path A (Recommended — Clean IPC / Companion Boundary):** Keep AntiGem's GPL-3.0 workspace/terminal/Go bridge as an **independent companion app or isolated GPL-3.0 package** (`ai.antigem` / `ai.aura.workspace`) communicating over explicit Android `Intent` / localhost WebSocket / MCP protocol, OR
   - **Path B (Permissive Upstream Libraries Only):** Import the **permissive upstream dependencies** AntiGem uses (e.g., `Sora Editor 0.23.6`, `LiteRT-LM 0.18.1`, `OkHttp`, `AndroidX Compose`, `Shizuku`) directly into AURA, and author clean-room AURA Kotlin implementations for CDP browser control & workspace tools.
3. **Safe Rakazo Integration Path:**
   - Adapt Rakazo's **Apache-2.0** TypeScript modules (`bots`, `routines`, `runs`, `memory`, `action-approval`) into AURA with clear file-header attribution and preservation of `NOTICE` entries in AURA's `NOTICE` / About screen.
4. **Security & Compliance Implications:**
   - Bundling AntiGem's `WRITE_SECURE_SETTINGS`, `MANAGE_EXTERNAL_STORAGE`, `REQUEST_INSTALL_PACKAGES`, and `sharedUserId` triggers Google Play Store rejection; keeping those in an optional sideloaded developer workspace companion protects AURA's Play Store & mainstream Android distribution.
