# AURA AI — Phase 1: UI & Screen Inventory

## 1. Active App Screens (`nayra-ai/index.html` + `android/.../MainActivity.kt`)

| Screen / Surface | Theme | Interactive Controls | Wiring Status |
|---|---|---|---|
| **Boot Splash (`#boot-splash`)** | Black / Crimson | `Skip Intro` button + 2.2s fail-safe timer | Wired & verified |
| **Connection Banner (`#connection-banner`)** | Crimson Alert | `⚙ SETTINGS` button (`NAYRA_BACKEND_READY === false`) | Wired |
| **Main Home Screen (`#app`)** | Black (`#050507`) & Crimson (`#FF1E42`) | Topbar (`#top-inbox-btn` unread dot, `AURA AI` title + tagline, `#top-account-btn`), `#aura-announcement-banner`, interactive `#hero-wrap` Reactor Orb (drag rotate, tap listen / interrupt speaking), `#transcript-ticker`, `#status-pill`, `#mic-btn`, `#waveform`, persistent `#home-chat-form` (`#home-chat-input`, `#home-stop-btn`, `#home-chat-send`), bottom buttons (`#open-chat-btn`, `#open-aura-hub-btn`, `#hub-btn`) | Wired (`index.html`) |
| **Neural Log & Conversations Drawer (`#chat-drawer`)** | Dark Obsidian | Header (`Chats`, `+ New`, `Clear`, `Close`), collapsible `#conv-panel` (`#conv-search-input`, `#conv-list` with Switch/Rename/Del), message stream (timestamps, Markdown/code copy, Copy, Share, Speak, Regenerate, Retry), `#chat-form` with `#chat-stop-btn` | Wired (`localBackend.ts`); remote Express lacks `/api/conversations*` & `/regenerate` |
| **Settings Drawer — Tab 1: `API & AI`** | Light (`#f8fafc` / `#ffffff`) | Primary provider select, Gemini Key Slots 1–5 (`#gemini-slot-grid`, save/test/clear), 12-provider accordion (enable toggle, model, Fetch Models, Test Key, API key save/remove) | Wired |
| **Settings Drawer — Tab 2: `Aura Hub`** | Light | Yaaddasht Memory add/delete, Tasks & Reminders add/done/delete, Capabilities & Tools list (`/api/aura/tools`), System Diagnostics summary | Wired |
| **Settings Drawer — Tab 3: `Permissions`** | Light | Microphone, Floating Overlay, Accessibility Service, Notification Access, App Notifications, Unrestricted Battery | Mic/Notif/Battery valid; Overlay/Accessibility/NotifListener broken in `ai.nayra.app` manifest |
| **Settings Drawer — Tab 4: `Account`** | Light | Avatar, Name, Email, Status badge (`ACTIVE`/`SUSPENDED`/`BANNED`/`FREE`), Copyable UID, Created/Last Login dates, AI & Tool counters, Privacy & Alert toggles, Export Data, Clear Local Chats, Announcements, Admin Inbox, `#admin-shortcut-card` (hidden) | Wired except `#admin-shortcut-card` permanently `display:none` |
| **Settings Drawer — Tab 5: `Zoya`** | Light | Zoya 7 modes, Language (6), Voice (6), Preset Style (3), Wake Word toggle, Voice AI toggle, Sound FX toggle, Gemini Live WS toggle, Test Voice, Clear Chat, Install App, Custom HTTPS Server URL | Wired |
| **Auth Gate & Moderation Overlays** | Light modal overlays | `#aura-auth-gate` (Google Sign-In, Settings bypass), `#aura-moderation-gate` (Banned/Suspended reason + expiry + Sign Out) | Wired & enforced |
| **Native Settings Dialog (`MainActivity.kt`)** | Light (`Theme_DeviceDefault_Light_Dialog_Alert`) | Mic/Overlay/Accessibility buttons + optional remote HTTPS API URL input | Wired |

## 2. Preserved Unbuilt Native UI (`aura-engine/` — XML ViewBinding, NOT in APK)

- **Activities (11):** `MainActivity`, `SettingsActivity`, `MemoryActivity`, `VoiceEnrollmentActivity`, `ApiConnectionActivity`, `PersonaActivity`, `PermissionActivity`, `OverlayAvatarActivity`, `PrivacyShieldActivity`, `HandsFreeActivity`, `McpSettingsActivity`.
- **Fragments/Sheets (5):** `HomeFragment`, `ChatFragment`, `SettingsFragment`, `UpdatesFragment`, `ChatHistoryBottomSheet`, `ThemeSelectionBottomSheet`.
- **Jetpack Compose Screens:** **0** (none in `android/` or `aura-engine/`).
