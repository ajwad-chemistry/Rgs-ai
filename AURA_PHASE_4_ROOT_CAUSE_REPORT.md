# AURA AI — Phase 4 Root Cause Report

## 1. Historical Reports Verification vs. Current Source (`eaee890`)

- **Verified Intact:** Phase 1–3 architecture, Light Red theme (`#FCEBEC`, `#F5C8CB`, `#EFA0A6`, `#C93645`, `#292929`), Supabase schema (`202612160002_aura_uid_privacy_and_profile.sql`), Firebase Auth & Firestore rules, 91-tool registry (`20` active backend / `66` archived / `5` policy-disabled), Compose 15-section Settings & 5-step Onboarding, `AuraOverlayService`, and 90 unit/integration tests.
- **Discrepancies Found in Source:**
  1. `MainActivity.isAssetOrigin()` touched `webView.url` inside `@JavascriptInterface` calls on Android's `JavaBridge` thread (`BUG-P4-01`).
  2. `AuraComposeScreens.kt` used unkeyed `remember` in `PrivacyPolicyStep` and non-wrapping `Row` containers for 4–7 action buttons (`BUG-P4-02`).
  3. `nayra-ai/index.html` passed Firebase `info.uid` as fallback `auraUid` to native Compose and routed Compose UID retry to `mayaCtrl.refresh()` (`BUG-P4-03`).
  4. `supabaseBridge.ts` lacked a `firebase_uid` mismatch guard on email fallback, and `security.ts` lacked IPv6 private/loopback SSRF prefixes and a Map bound on `AuraRateLimiter` (`BUG-P4-04`).

## 2. Root Causes & Minimal Fixes

- **Thread-Boundary Root Cause (`BUG-P4-01`):** Android `WebView` enforces single-thread access on `getUrl()`. Updating a `@Volatile` boolean from `WebViewClient.onPageStarted`, `onPageFinished`, and `loadCurrentTarget()` preserves strict asset-origin authorization on the `JavaBridge` thread without throwing `RuntimeException`.
- **Compose State & Layout Root Cause (`BUG-P4-02`):** Keying `remember(state.privacyAccepted)` keeps Compose checkbox state synchronized with WebView updates, and `FlowRow` prevents button clipping on narrow screens (`320–360dp`).
- **UID Trust Boundary Root Cause (`BUG-P4-03`):** Only `p.auraUid || uidSnap.auraUid` (backend-issued `AURA-XXXX-XXXX`) is sent to `syncOnboardingState`, never Firebase `info.uid`.
- **Account Linking & Security Root Cause (`BUG-P4-04`):** Email fallback only matches rows whose `firebase_uid` is unset or already matches `actor.uid`; `AuraRateLimiter` caps tracked keys at `5000`; `validateExternalUrl` strips brackets and blocks IPv6 loopback/ULA/link-local/IPv4-mapped hosts.
