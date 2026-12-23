# AURA AI — Phase 6 Complete Tool Inventory (Revalidated)

- **Catalog File:** `nayra-ai/server/lib/aura/tool-catalog.json`
- **Total Historical Distinct IDs:** `91` (verified against current catalog)

| Classification | Count | Execution Status | Notes |
|---|---|---|---|
| **ACTIVE AND VERIFIED** (`active-backend`) | **20** | Registered via `auraToolRegistry` + Express `executeUnifiedTool` | `cancel_mission`, `complete_reminder`, `device_action`, `get_mission_status`, `get_weather`, `manage_lead`, `media_playback_control`, `open_app`, `open_website`, `save_journal`, `save_memory`, `schedule_reminder`, `search_memories`, `send_to_relay`, `set_assistant_mood`, `set_brightness`, `set_driving_mode`, `set_flashlight`, `set_volume`, `start_mission` |
| **ARCHIVED** (`native-archived`) | **66** | **NOT EXECUTABLE** | Legacy `aura-engine` JARVIS tools; `registerExecutor` rejects registration and `validate()` denies execution |
| **DISABLED BY POLICY** (`disabled-by-policy`) | **5** | **BLOCKED BY POLICY** | `call_contact`, `search_and_play_youtube`, `send_whatsapp_message`, `whatsapp_call`, `youtube_accessibility_action` |

- **Revalidation Repairs (`BUG-P6-01`):**
  - Updated `localBackend.ts` `/api/aura/tools` from a decorative 10-item summary to accurate `91`-tool stats (`20 active-backend`, `66 native-archived`, `5 disabled-by-policy`).
  - Updated `renderAuraHub()` in `nayra-ai/index.html` to display real `ACTIVE` / `DISABLED` / `ARCHIVED` status badges and `stats.total`.
