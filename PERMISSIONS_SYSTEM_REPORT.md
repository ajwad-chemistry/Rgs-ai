# Permissions System & Manifest Audit Report

## 1. BUG-01 Fix: AndroidManifest Service & Permission Declarations
Updated `android/app/src/main/AndroidManifest.xml`, `android/app/src/main/res/xml/aura_accessibility_service.xml`, `android/app/src/main/res/values/strings.xml`, and `android/app/src/main/java/ai/nayra/app/AuraServices.kt`:
- **Declared Services:**
  - `.AuraVoiceService` (`foregroundServiceType="microphone"`)
  - `.AuraOverlayService` (`exported="false"`)
  - `.AuraNotificationListenerService` (`BIND_NOTIFICATION_LISTENER_SERVICE`)
  - `.AuraAccessibilityService` (`BIND_ACCESSIBILITY_SERVICE`, referencing `@xml/aura_accessibility_service`)
- **Added Permissions:** `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_MICROPHONE`, optional `ACCESS_COARSE_LOCATION`, optional `ACCESS_FINE_LOCATION` (with `<uses-feature android:name="android.hardware.location.gps" android:required="false" />`).

## 2. Honest Native Permission Center (Zero Fake Grants)
- `MainActivity.kt` queries real Android OS state:
  - Microphone: `ContextCompat.checkSelfPermission(..., RECORD_AUDIO)`
  - Overlay: `Settings.canDrawOverlays(this)`
  - Notifications: `POST_NOTIFICATIONS` on Android 13+
  - Accessibility: `Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES`
  - Notification Reader: `Settings.Secure.enabled_notification_listeners`
  - Battery Optimization: `PowerManager.isIgnoringBatteryOptimizations(packageName)`
  - Optional Location: `ACCESS_COARSE_LOCATION` / `ACCESS_FINE_LOCATION` (only requested when user explicitly taps Allow)
- Rendered both in WebView (`Permissions` tab in `nayra-ai/index.html`) and natively in Jetpack Compose (`PermissionOnboardingStep` and Settings Section 12 in `AuraComposeScreens.kt`).
- No permission is simulated or pre-marked `GRANTED` without OS verification.
