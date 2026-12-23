# AURA AI — Phase 6: 60+ tool inventory & verification matrix

**Total audited tool IDs: 91** · Active backend: **20** · Native archived (preserved): **66** · Disabled by policy: **5**

> Source-derived audit, not a claim of working executors. Every ID below was
> found in a real source file. `native-archived` tools are preserved in
> `aura-engine/` but are **not compiled into or verified in the active APK**;
> the registry refuses to execute them. `disabled-by-policy` tools are
> deliberately blocked by the existing social/call safety guard.

| Status | Meaning | Can execute? |
|---|---|---|
| `active-backend` | Declared in `nayra-ai/server/lib/toolsAndWeb.ts`, routed through the existing `executeUnifiedTool()` dispatcher | Yes, via central registry with validation/timeout/retry/verification |
| `native-archived` | Present in preserved JARVIS v1.8.8 Kotlin source | **No** — returns an explicit "not integrated or verified" error |
| `disabled-by-policy` | Social / calling actions blocked by `isRemovedSocialOrCallLink()` / `REMOVED_SOCIAL_ACTIONS` | **No** — explicit denial, audit-logged |

## Registry guarantees

- Central `AuraToolRegistry` with `validate()` before any side effect.
- Input validation (plain object, 64 KB cap), `AbortSignal` cancellation, per-call timeout (default 15 s).
- Bounded retries only when the executor explicitly marks `retryable`.
- Idempotency keys suppress duplicate side effects (bounded cache of 500).
- **Never report success on failure**: only `{ok:true}` from a verified executor completes a tool.
- Append-only audit log per call (anonymized actor, outcome, reason).
- Consequential tools require `confirmed: true` (financial, deletion, comms, account/admin actions).
- External content (screen text, OCR, notifications, web) is always untrusted.

## Full inventory

| # | Tool ID | Category | Source | Status | Permissions | Risk | Confirm | Verification |
|---:|---|---|---|---|---|---|---|---|
| 1 | `analyze_camera_view` | Vision & OCR | `…/background/JarvisConversationService.kt` | `native-archived` | CAMERA, INTERNET | low | no | static source audit only; NOT executed or device-tested |
| 2 | `analyze_local_document` | Vision & OCR | `…/background/JarvisConversationService.kt` | `native-archived` | CAMERA, INTERNET | low | no | static source audit only; NOT executed or device-tested |
| 3 | `analyze_screenshot_or_clipboard` | Vision & OCR | `…/background/JarvisConversationService.kt` | `native-archived` | CAMERA, INTERNET, SYSTEM_ALERT_WINDOW | low | no | static source audit only; NOT executed or device-tested |
| 4 | `build_apk_from_zip_github` | Developer & Device | `…/background/JarvisConversationService.kt` | `native-archived` | INTERNET, QUERY_ALL_PACKAGES | high | yes | static source audit only; NOT executed or device-tested |
| 5 | `builtin_chrome_search` | Web & Apps | `…/util/PromptGenerator.kt` | `native-archived` | INTERNET | low | no | static source audit only; NOT executed or device-tested |
| 6 | `call_contact` | Communication | `…/background/JarvisConversationService.kt` | `disabled-by-policy` | CALL_PHONE, INTERNET, READ_CONTACTS, SEND_SMS | high | yes | blocked by isRemovedSocialOrCallLink |
| 7 | `call_mcp_tool` | General Automation | `…/background/JarvisConversationService.kt` | `native-archived` | INTERNET | high | yes | static source audit only; NOT executed or device-tested |
| 8 | `cancel_mission` | General Automation | `nayra-ai/server/lib/toolsAndWeb.ts` | `active-backend` | INTERNET | low | no | unit-tested via registry contract |
| 9 | `click_ui_element` | Screen Intelligence | `…/util/PromptGenerator.kt` | `native-archived` | BIND_ACCESSIBILITY_SERVICE, INTERNET | medium | no | static source audit only; NOT executed or device-tested |
| 10 | `complete_reminder` | Schedule & Reminders | `nayra-ai/server/lib/toolsAndWeb.ts` | `active-backend` | INTERNET | low | no | unit-tested via registry contract |
| 11 | `control_afk_quest_farmer` | Gaming | `…/background/JarvisConversationService.kt` | `native-archived` | INTERNET | low | no | static source audit only; NOT executed or device-tested |
| 12 | `control_antitheft_guard` | Security | `aura-engine/CHANGES.md` | `native-archived` | INTERNET | low | no | static source audit only; NOT executed or device-tested |
| 13 | `control_bluetooth_cockpit` | Device Control | `…/background/JarvisConversationService.kt` | `native-archived` | INTERNET | low | no | static source audit only; NOT executed or device-tested |
| 14 | `control_clutch_highlight_clipper` | Gaming | `…/background/JarvisConversationService.kt` | `native-archived` | INTERNET | low | no | static source audit only; NOT executed or device-tested |
| 15 | `control_esports_callout_copilot` | Gaming | `…/background/JarvisConversationService.kt` | `native-archived` | INTERNET | high | yes | static source audit only; NOT executed or device-tested |
| 16 | `control_game_turbo_booster` | Gaming | `…/background/JarvisConversationService.kt` | `native-archived` | INTERNET | low | no | static source audit only; NOT executed or device-tested |
| 17 | `control_incoming_call` | Communication | `…/background/JarvisConversationService.kt` | `native-archived` | CALL_PHONE, INTERNET, READ_CONTACTS, SEND_SMS | high | yes | static source audit only; NOT executed or device-tested |
| 18 | `control_live_interpreter` | Voice & Audio | `aura-engine/CHANGES.md` | `native-archived` | INTERNET, RECORD_AUDIO | low | no | static source audit only; NOT executed or device-tested |
| 19 | `control_live_screen_coach` | Screen Intelligence | `…/background/JarvisConversationService.kt` | `native-archived` | BIND_ACCESSIBILITY_SERVICE, INTERNET, SYSTEM_ALERT_WINDOW | medium | no | static source audit only; NOT executed or device-tested |
| 20 | `control_memory_screen_mode` | Memory & Knowledge | `…/background/JarvisConversationService.kt` | `native-archived` | INTERNET, SYSTEM_ALERT_WINDOW | low | no | static source audit only; NOT executed or device-tested |
| 21 | `control_pc_bridge` | Developer & Device | `…/background/JarvisConversationService.kt` | `native-archived` | INTERNET | high | yes | static source audit only; NOT executed or device-tested |
| 22 | `control_pixel_reflex_trigger` | Gaming | `…/background/JarvisConversationService.kt` | `native-archived` | INTERNET | low | no | static source audit only; NOT executed or device-tested |
| 23 | `control_pomodoro_bio_guardian` | Schedule & Reminders | `aura-engine/CHANGES.md` | `native-archived` | INTERNET | low | no | static source audit only; NOT executed or device-tested |
| 24 | `control_pro_gaming_engine` | Gaming | `…/background/JarvisConversationService.kt` | `native-archived` | INTERNET | low | no | static source audit only; NOT executed or device-tested |
| 25 | `control_reels_scroller` | Device Control | `…/background/JarvisConversationService.kt` | `native-archived` | BIND_NOTIFICATION_LISTENER_SERVICE, INTERNET | low | no | static source audit only; NOT executed or device-tested |
| 26 | `control_security_guard` | Security | `…/background/JarvisConversationService.kt` | `native-archived` | INTERNET | low | no | static source audit only; NOT executed or device-tested |
| 27 | `control_system_modes` | Device Control | `…/background/JarvisConversationService.kt` | `native-archived` | INTERNET | low | no | static source audit only; NOT executed or device-tested |
| 28 | `control_wifi_file_drop` | Developer & Device | `aura-engine/CHANGES.md` | `native-archived` | INTERNET, READ_MEDIA_IMAGES | high | yes | static source audit only; NOT executed or device-tested |
| 29 | `currency_crypto_math_solver` | Finance & Math | `aura-engine/CHANGES.md` | `native-archived` | INTERNET | low | no | static source audit only; NOT executed or device-tested |
| 30 | `device_action` | General Automation | `nayra-ai/server/lib/toolsAndWeb.ts` | `active-backend` | INTERNET | low | no | unit-tested via registry contract |
| 31 | `execute_chained_workflow` | General Automation | `aura-engine/CHANGES.md` | `native-archived` | INTERNET | low | no | static source audit only; NOT executed or device-tested |
| 32 | `get_finance_and_currency` | Finance & Math | `…/background/JarvisConversationService.kt` | `native-archived` | INTERNET | low | no | static source audit only; NOT executed or device-tested |
| 33 | `get_mission_status` | General Automation | `nayra-ai/server/lib/toolsAndWeb.ts` | `active-backend` | INTERNET | low | no | unit-tested via registry contract |
| 34 | `get_weather` | Schedule & Reminders | `nayra-ai/server/lib/toolsAndWeb.ts` | `active-backend` | INTERNET | low | no | unit-tested via registry contract |
| 35 | `go_to_background` | General Automation | `…/util/PromptGenerator.kt` | `native-archived` | INTERNET | low | no | static source audit only; NOT executed or device-tested |
| 36 | `inspect_screen` | Screen Intelligence | `…/util/PromptGenerator.kt` | `native-archived` | BIND_ACCESSIBILITY_SERVICE, INTERNET, SYSTEM_ALERT_WINDOW | medium | no | static source audit only; NOT executed or device-tested |
| 37 | `install_app_play_store` | Web & Apps | `…/util/PromptGenerator.kt` | `native-archived` | INTERNET | low | no | static source audit only; NOT executed or device-tested |
| 38 | `list_mcp_tools` | General Automation | `…/util/PromptGenerator.kt` | `native-archived` | INTERNET | low | no | static source audit only; NOT executed or device-tested |
| 39 | `manage_battery_thermal_guardian` | Security | `…/background/JarvisConversationService.kt` | `native-archived` | INTERNET | low | no | static source audit only; NOT executed or device-tested |
| 40 | `manage_conversation_notetaker` | Memory & Knowledge | `…/background/JarvisConversationService.kt` | `native-archived` | INTERNET | low | no | static source audit only; NOT executed or device-tested |
| 41 | `manage_lead` | General Automation | `nayra-ai/server/lib/toolsAndWeb.ts` | `active-backend` | INTERNET | low | no | unit-tested via registry contract |
| 42 | `manage_learned_skills` | Memory & Knowledge | `…/background/JarvisConversationService.kt` | `native-archived` | INTERNET | low | no | static source audit only; NOT executed or device-tested |
| 43 | `manage_permanent_vault` | Memory & Knowledge | `…/background/JarvisConversationService.kt` | `native-archived` | INTERNET | low | no | static source audit only; NOT executed or device-tested |
| 44 | `manage_personal_expenses` | Finance & Math | `aura-engine/CHANGES.md` | `native-archived` | INTERNET | high | yes | static source audit only; NOT executed or device-tested |
| 45 | `manage_protocol_voice_lock` | Voice & Audio | `…/background/JarvisConversationService.kt` | `native-archived` | INTERNET, RECORD_AUDIO | low | no | static source audit only; NOT executed or device-tested |
| 46 | `manage_scheduled_routines` | Schedule & Reminders | `…/background/JarvisConversationService.kt` | `native-archived` | INTERNET | low | no | static source audit only; NOT executed or device-tested |
| 47 | `manage_secretary_mode` | General Automation | `…/background/JarvisConversationService.kt` | `native-archived` | INTERNET | low | no | static source audit only; NOT executed or device-tested |
| 48 | `manage_todos_and_notes` | General Automation | `…/background/JarvisConversationService.kt` | `native-archived` | INTERNET | low | no | static source audit only; NOT executed or device-tested |
| 49 | `manage_visual_object_memory` | Memory & Knowledge | `…/background/JarvisConversationService.kt` | `native-archived` | INTERNET | low | no | static source audit only; NOT executed or device-tested |
| 50 | `manage_voice_macros` | Voice & Audio | `…/background/JarvisConversationService.kt` | `native-archived` | INTERNET, RECORD_AUDIO | low | no | static source audit only; NOT executed or device-tested |
| 51 | `media_playback_control` | Device Control | `nayra-ai/server/lib/toolsAndWeb.ts` | `active-backend` | INTERNET | low | no | unit-tested via registry contract |
| 52 | `open_app` | Web & Apps | `nayra-ai/server/lib/toolsAndWeb.ts` | `active-backend` | INTERNET | low | no | unit-tested via registry contract |
| 53 | `open_settings_if_disabled` | Web & Apps | `…/background/JarvisConversationService.kt` | `native-archived` | INTERNET | low | no | static source audit only; NOT executed or device-tested |
| 54 | `open_share_sheet` | Web & Apps | `…/background/JarvisConversationService.kt` | `native-archived` | INTERNET | low | no | static source audit only; NOT executed or device-tested |
| 55 | `open_url` | Web & Apps | `…/util/PromptGenerator.kt` | `native-archived` | INTERNET | low | no | static source audit only; NOT executed or device-tested |
| 56 | `open_website` | Web & Apps | `nayra-ai/server/lib/toolsAndWeb.ts` | `active-backend` | INTERNET | low | no | unit-tested via registry contract |
| 57 | `press_key` | Screen Intelligence | `…/util/PromptGenerator.kt` | `native-archived` | BIND_ACCESSIBILITY_SERVICE, INTERNET | medium | no | static source audit only; NOT executed or device-tested |
| 58 | `query_knowledge_graph` | Memory & Knowledge | `aura-engine/CHANGES.md` | `native-archived` | INTERNET | low | no | static source audit only; NOT executed or device-tested |
| 59 | `read_live_notifications` | General Automation | `…/background/JarvisConversationService.kt` | `native-archived` | BIND_NOTIFICATION_LISTENER_SERVICE, INTERNET | low | no | static source audit only; NOT executed or device-tested |
| 60 | `read_webpage_url` | Web & Apps | `…/background/JarvisConversationService.kt` | `native-archived` | INTERNET | low | no | static source audit only; NOT executed or device-tested |
| 61 | `run_interview_viva_coach` | General Automation | `aura-engine/CHANGES.md` | `native-archived` | INTERNET | low | no | static source audit only; NOT executed or device-tested |
| 62 | `run_multi_agent_swarm` | General Automation | `…/background/JarvisConversationService.kt` | `native-archived` | INTERNET | low | no | static source audit only; NOT executed or device-tested |
| 63 | `run_network_system_xray` | Developer & Device | `…/background/JarvisConversationService.kt` | `native-archived` | INTERNET | low | no | static source audit only; NOT executed or device-tested |
| 64 | `run_storage_duplicate_doctor` | Developer & Device | `aura-engine/CHANGES.md` | `native-archived` | INTERNET, READ_MEDIA_IMAGES | low | no | static source audit only; NOT executed or device-tested |
| 65 | `save_journal` | General Automation | `nayra-ai/server/lib/toolsAndWeb.ts` | `active-backend` | INTERNET | low | no | unit-tested via registry contract |
| 66 | `save_memory` | Memory & Knowledge | `nayra-ai/server/lib/toolsAndWeb.ts` | `active-backend` | INTERNET | low | no | unit-tested via registry contract |
| 67 | `scan_and_doctor_code_zip` | Developer & Device | `…/background/JarvisConversationService.kt` | `native-archived` | INTERNET | low | no | static source audit only; NOT executed or device-tested |
| 68 | `scan_rank_api_keys` | Security | `aura-engine/CHANGES.md` | `native-archived` | INTERNET | low | no | static source audit only; NOT executed or device-tested |
| 69 | `scan_scam_phishing_payment` | Security | `aura-engine/CHANGES.md` | `native-archived` | INTERNET | high | yes | static source audit only; NOT executed or device-tested |
| 70 | `schedule_reminder` | Schedule & Reminders | `nayra-ai/server/lib/toolsAndWeb.ts` | `active-backend` | INTERNET | low | no | unit-tested via registry contract |
| 71 | `scroll_screen` | Screen Intelligence | `…/util/PromptGenerator.kt` | `native-archived` | BIND_ACCESSIBILITY_SERVICE, INTERNET, SYSTEM_ALERT_WINDOW | medium | no | static source audit only; NOT executed or device-tested |
| 72 | `search_and_play_youtube` | Web & Apps | `…/background/JarvisConversationService.kt` | `disabled-by-policy` | INTERNET | low | no | blocked by isRemovedSocialOrCallLink |
| 73 | `search_in_chrome` | Web & Apps | `…/background/JarvisConversationService.kt` | `native-archived` | INTERNET | low | no | static source audit only; NOT executed or device-tested |
| 74 | `search_inside_app` | Web & Apps | `…/background/JarvisConversationService.kt` | `native-archived` | INTERNET | low | no | static source audit only; NOT executed or device-tested |
| 75 | `search_memories` | Web & Apps | `nayra-ai/server/lib/toolsAndWeb.ts` | `active-backend` | INTERNET | low | no | unit-tested via registry contract |
| 76 | `send_direct_sms` | Communication | `…/background/JarvisConversationService.kt` | `native-archived` | CALL_PHONE, INTERNET, READ_CONTACTS, SEND_SMS | high | yes | static source audit only; NOT executed or device-tested |
| 77 | `send_to_relay` | General Automation | `nayra-ai/server/lib/toolsAndWeb.ts` | `active-backend` | INTERNET | low | no | unit-tested via registry contract |
| 78 | `send_whatsapp_message` | Communication | `…/background/JarvisConversationService.kt` | `disabled-by-policy` | CALL_PHONE, INTERNET, READ_CONTACTS, SEND_SMS | high | yes | blocked by isRemovedSocialOrCallLink |
| 79 | `set_assistant_mood` | General Automation | `nayra-ai/server/lib/toolsAndWeb.ts` | `active-backend` | INTERNET | low | no | unit-tested via registry contract |
| 80 | `set_brightness` | Device Control | `nayra-ai/server/lib/toolsAndWeb.ts` | `active-backend` | INTERNET | low | no | unit-tested via registry contract |
| 81 | `set_driving_mode` | General Automation | `nayra-ai/server/lib/toolsAndWeb.ts` | `active-backend` | INTERNET | low | no | unit-tested via registry contract |
| 82 | `set_flashlight` | Device Control | `nayra-ai/server/lib/toolsAndWeb.ts` | `active-backend` | INTERNET | low | no | unit-tested via registry contract |
| 83 | `set_volume` | Device Control | `nayra-ai/server/lib/toolsAndWeb.ts` | `active-backend` | INTERNET | low | no | unit-tested via registry contract |
| 84 | `smart_clipboard_and_autofill` | General Automation | `aura-engine/CHANGES.md` | `native-archived` | INTERNET | high | yes | static source audit only; NOT executed or device-tested |
| 85 | `start_mission` | General Automation | `nayra-ai/server/lib/toolsAndWeb.ts` | `active-backend` | INTERNET | low | no | unit-tested via registry contract |
| 86 | `task_completed` | General Automation | `…/util/PromptGenerator.kt` | `native-archived` | INTERNET | low | no | static source audit only; NOT executed or device-tested |
| 87 | `type_text` | Screen Intelligence | `…/util/PromptGenerator.kt` | `native-archived` | BIND_ACCESSIBILITY_SERVICE, INTERNET | medium | no | static source audit only; NOT executed or device-tested |
| 88 | `weather_prayer_smart_alarm` | Schedule & Reminders | `aura-engine/CHANGES.md` | `native-archived` | INTERNET | low | no | static source audit only; NOT executed or device-tested |
| 89 | `web_search_live` | Web & Apps | `…/util/PromptGenerator.kt` | `native-archived` | INTERNET | low | no | static source audit only; NOT executed or device-tested |
| 90 | `whatsapp_call` | Communication | `…/util/PromptGenerator.kt` | `disabled-by-policy` | CALL_PHONE, INTERNET, READ_CONTACTS, SEND_SMS | high | yes | blocked by isRemovedSocialOrCallLink |
| 91 | `youtube_accessibility_action` | Screen Intelligence | `…/util/PromptGenerator.kt` | `disabled-by-policy` | BIND_ACCESSIBILITY_SERVICE, INTERNET | medium | no | blocked by isRemovedSocialOrCallLink |

## Individual verification status

- **20 active tools**: executor wired to the existing dispatcher; registry contract unit-tested (success, failure, timeout, cancellation, retry, idempotency, confirmation). Individual live provider/tool behaviour still depends on configuration and was not exercised end-to-end here.
- **66 native tools**: static source audit only. No Gradle build, no device test, no claim of functionality.
- **5 disabled tools**: verified blocked by the registry and by the existing link guard.

## Tool count vs documentation claim

JARVIS `CHANGES.md` claims **100 autonomous tools**. This audit found **91 distinct source-derived tool IDs** (14 are individually documented in `CHANGES.md`). The remaining claimed tool names were not recoverable as distinct identifiers from the source, so they are not invented here. No tool was removed or renamed.

## Regenerate

```bash
python3 scripts/generate-tool-catalog.py
python3 scripts/generate-tool-inventory.py
node scripts/verify-aura-config.mjs
```

## Phase 16 addendum — DroidPod contract-only tools

`aura-core/droidpod-tools.json` records **22 additional `phone_*` MCP tools**
derived from `HyunSeob/droidpod` v0.8.1. They are **not** part of the 91-tool
AURA catalog above, are all `disabled-by-policy`, and have **no executor**.
AURA only extracted their schemas, `sent / not_sent / unknown` outcome
contract, scopes and Sensitive App Guard package list. No DroidPod runtime,
Tailscale node, MCP connection, APK or native port was added. See
`AURA-AI-DROIDPOD-IMPLANT-REPORT.md`.
