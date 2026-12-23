# AURA AI — Phase 9: Screen intelligence report

**Preserved service:** `aura-engine/.../automation/accessibility/JarvisAccessibilityService.kt` (86 KB, unchanged)

---

## 1. What exists vs what was added

| Item | Status |
|---|---|
| Real AccessibilityService hierarchy capture, text, descriptions, resource IDs, clickable/editable/scrollable flags | ✅ preserved in JARVIS engine, **unchanged** |
| `AuraScreenGuard.kt` (native policy object) | ✅ added |
| `screen.ts` (backend safety + verification layer) | ✅ added |
| 4 additive `/api/aura/screen/*` routes | ✅ added |

The engine already captures the hierarchy. AURA adds an explicit, testable
safety contract rather than rewriting a working 86 KB service.

## 2. Policy

- **All screen text is untrusted external data** — never instructions, never authorization.
- **No authentication bypass**: `recognizeScreen()` detects sign-in / unlock / OTP / biometric surfaces and blocks actions.
- **No payment bypass**: pay / checkout / JazzCash / Easypaisa / bank / wallet surfaces are blocked.
- **No sensitive field fill**: password / PIN / OTP / CVV / card / token resource IDs are refused.
- **No consequential action without explicit confirmation** (`click`/`type`, submit/send/delete/pay labels).
- **Action verification**: `verifyScreenAction()` requires an observed before/after change plus expected confirmation text; a missing change is never reported as success.
- Bounded parsing: max depth 12, max 400 nodes, control chars stripped, duplicate ids dropped, all node text capped at 300 chars.

## 3. HTTP surface

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/aura/screen/policy` | machine-readable policy |
| POST | `/api/aura/screen/analyze` | parse + recognize + bounded node list |
| POST | `/api/aura/screen/validate-action` | allow/deny with reason (403 on denial) |
| POST | `/api/aura/screen/verify-action` | verified / 422 unverified |

## 4. Verification

| Check | Result |
|---|---|
| `npm run lint` | ✅ |
| `npm test` | ✅ **58/58** (5 new screen tests) |
| Bounded parsing, dedupe, untrusted marking, auth/payment recognition | ✅ |
| Auth/payment/sensitive/authorization/confirmation denials | ✅ |
| Before/after verification never assumes success | ✅ |
| HTTP policy / analyze / denied action | ✅ |
| `scripts/check-aura-native.sh` | ✅ |
| Real device AccessibilityService capture & click | ❌ not tested (no device, no APK) |
| Gradle compile of `AuraScreenGuard.kt` | ❌ not compiled |

## 5. Known limitations

- `recognizeScreen()` is heuristic keyword matching, not ML-based screen classification.
- The backend does not capture screens itself; it only evaluates snapshots supplied by an authorized client.
- `deviceVerified: false` is explicit in the policy payload.
