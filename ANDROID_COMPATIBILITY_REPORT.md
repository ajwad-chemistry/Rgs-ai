# Phase 2 — Android Compatibility Report

## 1. Platform & SDK Matrix

| Capability | Android 13–15 (`targetSdk 35`) Reality | Status for AURA Phone-Only APK |
|---|---|---|
| **Google Sign-In + Firebase Auth** | Supported natively via Credential Manager / Google Sign-In SDK + WebView OAuth popup (`appassets.androidplatform.net`) | **Compatible** (needs native Google Sign-In or `google-services.json` + SHA-1 fingerprint for native Compose Auth). |
| **Jetpack Compose + Material 3** | Native first-class Android UI (`minSdk 23+`) | **Compatible** (requires adding Compose BOM + compiler plugin to `android/app/build.gradle.kts`). |
| **Room SQLite + WorkManager + AlarmManager** | Local persistent DB & background routines without server | **Compatible** (`WorkManager` + `SCHEDULE_EXACT_ALARM` prompt on Android 12+). |
| **Android AccessibilityService & NotificationListener** | Supported on Android 8–15, **must be declared in `android/app/src/main/AndroidManifest.xml`** & enabled manually by user in System Settings | **Compatible** once declared in `android/` (currently BUG-01: declared only in `aura-engine/`). |
| **Floating Overlay (`SYSTEM_ALERT_WINDOW`)** | Supported; user must toggle "Display over other apps" in System Settings | **Compatible** once `OverlayService` is added to `android/`. |
| **WebView CDP / Browser Automation** | `WebView.setWebContentsDebuggingEnabled` + JS injection (`BrowserAutomationScripts` pattern) works without root | **Compatible** on phone without Playwright/Node! |
| **Termux / `proot` / Arbitrary ELF Execution (`agy_ide_bridge`)** | **Blocked on `targetSdk >= 29`** by Android W^X (`execute_no_trans` on writable app data) unless binaries are packaged in `jniLibs` (`lib/*.so`) or executed from a `targetSdk 28` companion APK | **Incompatible inside `targetSdk 35` APK** without companion APK or `jniLibs` packaging. |
| **LiteRT-LM On-Device LLM** | Supported on `arm64-v8a` Android 10+ devices with ≥6–8 GB RAM | **Compatible (Optional Download)** — keep out of base APK to prevent +22 MB / +2 GB model bloat. |
| **Docker / E2B / Headless Chromium / Postgres** | Requires x86_64/Linux kernel namespaces & server daemon | **Incompatible on non-rooted Android phone**. |
