# AURA AI — Phase 6 Known Limitations

1. **Native Android Background Scheduler (`WorkManager` / `AlarmManager`):** Not implemented inside `android/app/src/main/java/ai/nayra/app/` (`tasks.ts` handles backend persistence & state machine; `index.html` `checkDueTasks()` handles foreground reminders). Exact-second background alarms on killed Android apps are NOT promised.
2. **Archived Native Tools (`66` tools):** Preserved in `aura-engine/` (`com.jarvis.assistant`) and cataloged as `native-archived`; intentionally non-executable in the active WebView/Express runtime until explicitly integrated and device-tested.
3. **Disabled-by-Policy Tools (`5` tools):** `call_contact`, `send_whatsapp_message`, `whatsapp_call`, `search_and_play_youtube`, `youtube_accessibility_action` remain blocked per policy.
4. **Live External Model Providers & Device Execution:** Live model responses require valid user/server API keys; physical Android device QA remains **`NOT PERFORMED`** in this sandbox.
