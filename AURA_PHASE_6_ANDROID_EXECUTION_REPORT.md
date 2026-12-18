# AURA AI — Phase 6 Native vs. Backend Execution Report

- **Backend Execution (`nayra-ai/server.ts` + `http.ts`):**
  - Express `executeUnifiedTool` executes server-side operations (`save_memory`, `search_memories`, `schedule_reminder`, `complete_reminder`, `save_journal`, `manage_lead`, `get_weather`, `start_mission`, `get_mission_status`, `cancel_mission`, `set_assistant_mood`, `send_to_relay`) and queues client `DeviceAction[]` commands for the frontend/Android client.
- **Native Execution (`nayra-ai/index.html` `deviceActionCtrl` + `android/MainActivity.kt`):**
  - Device actions (`open_website`, `get_location`, `set_flashlight`, `set_volume`, etc.) run on the client/Android layer and respect OS permissions & user privacy gates (e.g. `get_location` refuses when `locationMode === 'none'`).
  - **Honesty Guarantee:** A backend JSON `{ ok: true }` queueing a `DeviceAction` is never treated as proof that a phone hardware action succeeded without client/native verification.
  - **DroidPod Guard (`droidpod.ts`):** Disabled by default (`22` contract tools), enforces Protected Apps (`Sensitive App Guard`) and auth/payment boundaries (`tests #62–#66`).
