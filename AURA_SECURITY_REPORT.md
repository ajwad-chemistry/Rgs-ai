# AURA AI — Security & Privacy Report

## 1. Key & Secret Hygiene

- Zero service-role keys, Firebase service accounts, or AI keys are bundled in `nayra-ai/dist`, `nayra-ai/firebase-applet-config.json`, or `android/`.
- User-entered AI keys in embedded mode stay in local app storage and are excluded from `/api/maya/export` (verified by unit test).
- Server-side provider keys are encrypted at rest with AES-256-GCM (`ProviderKeyVault`).
- Secret-like strings (passwords, OTPs, PINs, CVVs, `sk-`/`AIza` keys) are blocked from Yaaddasht memory extraction (`SECRET_PATTERN` / `containsSensitiveSecret`).

## 2. Auth, Moderation & RLS Verification

- **Firebase JWT Verification (`authAndBridge.ts`):** Verifies RS256 signature against Google SecureToken x509 certs, `aud`, `iss`, `exp`, `iat`, `sub`, and `email_verified === true`.
- **Firestore Contract (`superAdminContract.ts`):** Client `/users/{uid}` updates never touch locked fields (`uid`, `email`, `status`, `aiUsageCount`, `toolExecutionCount`, `banReason`, `suspendReason`, `suspendExpiresAt`, `createdAt`).
- **Supabase RLS (`bxmofvjkaimwcbgnhuxk`):** All 13 tables (`9` existing + `4` new `aura_*` tables) have `ENABLE` + `FORCE ROW LEVEL SECURITY`, restricting `anon` access and scoping rows by `auth.uid()` or `is_staff()`.
- **Server Moderation Gate:** Blocked (`banned` / active `suspended`) actors receive HTTP `403` on assistant, agent, and aura APIs.
- **Admin Endpoints:** Protected by constant-time (`crypto.timingSafeEqual`) Bearer token verification against `AURA_BACKEND_ADMIN_TOKEN`.
