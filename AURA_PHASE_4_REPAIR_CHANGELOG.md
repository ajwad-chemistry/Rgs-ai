# AURA AI — Phase 4 Repair Changelog

- **Branch:** `arena/60821046-rgs-ai`
- **Base Checkpoint:** `aura-phase4-pre-checkpoint` (`eaee890`)

| File | Change Summary | Bug ID |
|---|---|---|
| `android/app/src/main/java/ai/nayra/app/MainActivity.kt` | Replaced cross-thread `webView.url` read in `isAssetOrigin()` with `@Volatile currentPageIsAssetOrigin` updated on UI thread in `onPageStarted`, `onPageFinished`, and `loadCurrentTarget()` | `BUG-P4-01` |
| `android/app/src/main/java/ai/nayra/app/AuraComposeScreens.kt` | Keyed `remember(state.privacyAccepted)` in `PrivacyPolicyStep`; converted Role, Location Policy, Zoya 7 Modes, and Voice/Language button rows to `FlowRow` (`ExperimentalLayoutApi`) | `BUG-P4-02` |
| `nayra-ai/index.html` | Wired `NAYRA_NATIVE_HOOKS.onNativeRetryUid` to `NAYRA_CLOUD.retryUidProvisioning()`; removed Firebase `info.uid` fallback from `syncOnboardingState` `auraUid` and enforced `privacyPolicyVersion === '2026.12.1'` | `BUG-P4-03` |
| `nayra-ai/server/lib/aura/supabaseBridge.ts` | Added `firebase_uid` conflict guard on `findProfileByEmail` lookup inside `syncFirebaseActorToSupabase` | `BUG-P4-04` |
| `nayra-ai/server/lib/aura/security.ts` | Added IPv6 loopback/ULA/link-local/IPv4-mapped SSRF checks to `validateExternalUrl` and bounded `AuraRateLimiter` at 5000 keys | `BUG-P4-04` |
