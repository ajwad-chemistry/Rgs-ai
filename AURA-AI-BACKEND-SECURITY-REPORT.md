# AURA AI — Phase 12: Backend & security report

**Scope:** additive AURA-only guards. Existing `/api/maya/*`, `/api/assistant/*`, `/api/admin/overview`, auth, login, DB, subscriptions and archived Safepay data were **not** modified. No database migration was required (see §5).

---

## 1. Server-side RBAC

- `resolveAuraRole()` uses only **server-side environment allowlists** (`AURA_OWNER_UIDS`, `NAYRA_ADMIN_UIDS`, `NAYRA_ADMIN_EMAILS`) or a **server-verified role value** (`owner|super_admin|admin|staff`).
- The owner allowlist does **not** fall back to admin UIDs: an admin never inherits owner privileges.
- Username, prompt, memory, conversation, screen text and retrieved content are never used for role decisions — matching `aura-config.json` `owner.neverTrust`.
- `GET /api/aura/security/audit` is gated by `requireAdmin()`; denied attempts are themselves audited.
- Native parity: `aura-engine/.../aura/AuraSecurity.kt` accepts only a verified backend role string.

## 2. Confirmation gates

`isConsequentialAction()` + `requireConfirmation()` cover financial actions, permanent deletion, consequential communications, and account/credential/role/subscription changes. A missing confirmation returns **HTTP 428** with an audited denial. Screen and proactive layers have their own matching gates.

## 3. Networking, secrets and reliability

| Guard | Implementation |
|---|---|
| Secure networking | `validateExternalUrl()` — HTTPS only, no loopback/private/link-local hosts (SSRF guard) |
| API keys | `redactSecrets()` masks `sk-/pk-/api-` keys, Bearer tokens, password/OTP/PIN/CVV assignments, long card-like numbers |
| Rate limiting | bounded in-memory `AuraRateLimiter` → HTTP 429 + `Retry-After`, configurable per AURA context |
| Security headers | `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: no-referrer` on `/api/aura/*` only |
| Version compatibility | `checkApiVersion()` with `x-aura-api-version`, currently supports `1` |
| Logging / health | `GET /api/aura/security/health` returns Node version, uptime, limiter/audit/tool/brain stats, subscription policy |
| Audit | existing bounded `auraAudit` extended with security events; admin-only read |

## 4. HTTP surface (7 additive routes)

`GET /api/aura/security/policy`, `/health`, `/role`, `/audit`;
`POST /validate-action`, `/validate-url`, `/redact`.
Plus the `/api/aura` middleware.

## 5. Database migration report

**Not applicable.** Phase 12 added no schema, column, table, user record, subscription record, Firebase ID, Supabase ID, or `maya-store.json` key change. All new state is in-memory and optional; rollback is a code revert with no data cleanup.

## 6. Verification

| Check | Result |
|---|---|
| `npm run lint` | ✅ |
| `npm test` | ✅ **67/67** (5 new security tests) |
| `npm run build` | ✅ PWA 10 precache entries / 1037.59 KiB |
| Owner/admin/user role resolution, admin audit gate | ✅ |
| Consequential confirmation (428), secret redaction, HTTPS/SSRF guard, version check | ✅ |
| Rate limiting (429 + retry) and security headers | ✅ |
| `scripts/check-aura-native.sh` | ✅ |
| Real production auth (Firebase/Supabase), App Check, release signing | ❌ not configured — no credentials supplied |
| Live provider/network/device security test | ❌ not tested |

## 7. Known limitations

- The rate limiter is per-process in-memory; a multi-instance deployment needs a shared store.
- `AURA_OWNER_UIDS` and admin allowlists are environment configuration and are currently unset by default; no one receives an elevated role without server-side configuration.
- App Check, release signing, and production auth credentials are not configured.
- The existing `/api/admin/overview` endpoint retains its original authorization behaviour; it was not audited/changed in this phase.
