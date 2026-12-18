# AURA AI — Phase 5 Accessibility Report

- **Service Class:** `ai.nayra.app.AuraAccessibilityService`
- **Config XML:** `android/app/src/main/res/xml/aura_accessibility_service.xml` (`typeWindowStateChanged|typeWindowContentChanged|typeViewClicked`, `flagRetrieveInteractiveWindows`, `canRetrieveWindowContent="true"`, `notificationTimeout="120"`).
- **Safety & Privacy Controls:**
  - User must explicitly enable Accessibility inside Android System Settings (`openAccessibilitySettings()`).
  - Real connection status tracked via `AuraAccessibilityService.isConnected` (`onServiceConnected` / `onDestroy`) alongside `Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES`.
  - `onAccessibilityEvent` ignores `event?.isPassword == true` and does not capture or exfiltrate background screen streams.
  - Screen automation rules in `nayra-ai/server/lib/aura/screen.ts` block auth/payment bypasses and sensitive fields (`tests #41–#45` pass).
