# AURA AI — Phase 5 Android Services Audit

| Service | Manifest Declaration | Runtime Behavior & OS Compliance |
|---|---|---|
| `AuraVoiceService` | `exported="false"`, `foregroundServiceType="microphone"` | Preserved for foreground mic scope; returns `START_NOT_STICKY` unless explicitly invoked |
| `AuraOverlayService` | `exported="false"` | Single-instance `WindowManager` bubble (`TYPE_APPLICATION_OVERLAY` on API 26+, `TYPE_PHONE` on API 23–25); requires `Settings.canDrawOverlays`; persists `(x,y)` & `orb_enabled` |
| `AuraNotificationListenerService` | `exported="true"`, `BIND_NOTIFICATION_LISTENER_SERVICE` | Tracks `isConnected` via `onListenerConnected`/`onListenerDisconnected`; passive unless user queries |
| `AuraAccessibilityService` | `exported="true"`, `BIND_ACCESSIBILITY_SERVICE`, `aura_accessibility_service.xml` | Tracks `isConnected`; explicitly ignores `event?.isPassword == true`; never silently bypasses OS prompts |

- **OS Boundaries Respected:** No fake unrestricted background claims; battery optimization (`ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`) is user-triggered from Permissions Hub.
