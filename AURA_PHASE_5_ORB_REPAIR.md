# AURA AI — Phase 5 Floating Orb Repair

- **File:** `android/app/src/main/java/ai/nayra/app/AuraServices.kt` (`AuraOverlayService`) & `nayra-ai/index.html` (`#hero-wrap`)

## Repairs Verified in Source

1. **Permission Boundary:** Enforces `Settings.canDrawOverlays(this)` on Android M+; stops immediately (`START_NOT_STICKY`) if overlay permission is missing.
2. **Single-Instance Guard:** `if (orbView != null) return START_STICKY` prevents duplicate overlay bubbles.
3. **Drag vs. Tap vs. Long-Press Separation:**
   - **Tap (`moved < 16px`, `< 550ms`):** Launches `MainActivity` with `ACTION_AURA_VOICE_TAP` -> triggers `NAYRA_NATIVE_HOOKS.onNativeVoiceTap()` (voice listening).
   - **Long-Press (`550ms` while `moved < 16px`):** Launches `MainActivity` with `ACTION_AURA_OPEN_CHAT` -> triggers `NAYRA_NATIVE_HOOKS.onNativeOpenChat()` (opens Zoya Chat Drawer).
   - **Drag (`moved >= 16px`):** Updates `WindowManager.LayoutParams` clamped to screen bounds (`[0..maxX]`, `[0..maxY]`), cancels long-press, never fires tap, and persists `(orb_x, orb_y)` in `SharedPreferences("nayra_settings")`.
4. **In-App Orb (`#hero-wrap`):** Tap triggers `triggerOrbVoiceTap()` (barge-in or start/stop voice); 600ms long-press opens Chat Drawer.
5. **Lifecycle Recovery:** `onTaskRemoved` respects `orb_enabled` preference; `onDestroy` removes callbacks and calls `removeViewImmediate()`.
6. **Hardware Note:** Physical touch/drag testing on an Android device is `NOT PERFORMED` (no hardware in sandbox).
