# AURA AI — Phase 4 UI & Interaction Audit

## 1. Light Red Theme Verification

Verified across `nayra-ai/index.html` and `android/app/src/main/java/ai/nayra/app/AuraTheme.kt`:
- Background: `#FCEBEC`
- Cards: `#F5C8CB`
- Accent: `#EFA0A6`
- Primary Action: `#C93645`
- Text: `#292929`

## 2. Interactive Controls & Tabs Audit (`nayra-ai/index.html`)

- **60 ID-addressed buttons/links** audited by automated script:
  - 56 wired directly by ID listeners.
  - `home-chat-send` submits `#home-chat-form`.
  - `toggle-pers-girlfriend`, `toggle-pers-boyfriend`, `toggle-pers-jarvis_pro` wired dynamically by `pid` loop.
  - Zero dead or unbound button IDs.
- **5 Settings Tabs (`.maya-tab`):** `config`, `aura`, `permissions`, `account`, `zoya` — all wired via `switchMayaTab()`.
- **Auth, UID & Privacy Gates:**
  - `#aura-uid-loading-gate` wired to 5-stage `onUidProvisioningChange`, `#aura-uid-retry-btn`, `#aura-uid-signout-btn`.
  - `#aura-privacy-gate` enforces `privacyPolicyAccepted === true && privacyPolicyVersion === '2026.12.1'` (`BUG-P4-03` sync fix applied).
  - `#aura-moderation-gate` takes priority over all other gates when banned/suspended.

## 3. Jetpack Compose UI (`AuraComposeScreens.kt`)

- Fixed `PrivacyPolicyStep` async checkbox sync (`remember(state.privacyAccepted)`) and replaced horizontal-clipping `Row` containers with `FlowRow` for Role, Location Policy, Zoya 7 Modes, and Voice/Language controls (`BUG-P4-02`).
- **Real OS Permissions:** `MainActivity.permissionStatusJson()` checks real Android `ContextCompat.checkSelfPermission`, `Settings.canDrawOverlays`, `Settings.Secure`, and `PowerManager.isIgnoringBatteryOptimizations` — zero faked statuses.
