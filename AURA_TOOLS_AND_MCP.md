# AURA AI — Tools, Capabilities & Discoverability

## 1. Discoverable `Aura Hub` UI (`nayra-ai/index.html`)

Users can open **Aura Hub** directly from the home action bar (`#open-aura-hub-btn`) or via Settings → `Aura Hub` to inspect and control:
- **Yaaddasht Memory Vault:** View, add (`POST /api/maya/memories`), and delete (`DELETE /api/maya/memories/:id`) saved memories with built-in secret filtering.
- **Tasks & Reminders:** Create (`POST /api/maya/tasks`), complete/reopen (`PATCH /api/maya/tasks/:id`), and delete (`DELETE /api/maya/tasks/:id`) reminders with live due-time notifications.
- **Capabilities & Tools (`GET /api/aura/tools`):** Displays active tools from the embedded or Express catalog (`AURA_TOOL_CATALOG` contains `91` synced tools on Express; embedded mode surfaces the `10` active in-app tools honestly).
- **System Diagnostics:** Reports real backend mode (Embedded vs Remote), auth identity, active AI provider, configured provider keys, online status, and memory/task counts.

## 2. Tool Registry & Security Guards (`server/lib/aura/tools.ts`, `droidpod.ts`)

- Consequential tools require confirmation (`requireConfirmation`).
- DroidPod native automation tools (`22` contract definitions) remain strictly disabled (`enabled: false`) unless an authorized native bridge is connected, protecting banking, password managers, auth dialogs, and AURA itself via Sensitive App Guards.
- Every server-executed tool records verified telemetry (`incrementUserUsageCounter` + `recordSupabaseUsageAndLog`).
