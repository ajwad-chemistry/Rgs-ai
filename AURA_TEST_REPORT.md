# AURA AI — Automated Test & CI Verification Report

## 1. Test Execution Summary (`npm --prefix nayra-ai test`)

- **Command:** `tsx --test server/lib/unifiedBackend.test.ts server/lib/aura/aura.test.ts src/hypnosisMath.test.ts firestore.rules.test.ts src/superAdminAndLocalBackend.test.ts`
- **Result:** **88 / 88 passed, 0 failed, 0 skipped.**

## 2. Verified Coverage Areas

- Firestore security rules & blueprint schema invariants (`firestore.rules.test.ts`)
- AURA config parity, Zoya 7 modes, multilingual detection, owner role guard, free policy (`aura.test.ts`)
- Yaaddasht memory secret filtering, deduplication, recall, expiry, backup/restore (`aura.test.ts`)
- Task scheduling, execution verification, silent policy denial (`aura.test.ts`)
- 91-tool registry verification, timeout/cancellation, retry bounds, DroidPod 22-tool guard (`aura.test.ts`)
- Brain bounded planner, Voice consent/barge-in state machine, Screen guard, Proactive/Study guards, Security/Admin/Performance (`aura.test.ts`)
- 12-provider AES-256-GCM vault, failover router, pairing codes, HMAC device tokens (`unifiedBackend.test.ts`)
- Hypnosis Orb math (`hypnosisMath.test.ts`)
- Super Admin Firestore contract (`hasOnly` create/update payloads, moderation + expiry restore, inbox read receipt), Express `/admin/*` Bearer auth, Supabase UID bridge + moderation + usage logging, and `LocalEmbeddedBackend` multi-conversation CRUD, search, regenerate, tools catalog, and key-redacted data export (`superAdminAndLocalBackend.test.ts`)

## 3. Build & Static Regression Gates

- `npm --prefix nayra-ai run lint` (`tsc --noEmit`): **PASS**
- `npm --prefix nayra-ai run build` (`vite build` + PWA `generateSW`): **PASS** (`dist/index.html`, `dist/assets/index-CRrPsqGO.js`)
- `node scripts/verify-aura-config.mjs`: **PASS** (3 config copies byte-identical)
- `bash scripts/check-aura-native.sh`: **PASS** (XML well-formed, Kotlin balanced, namespace preserved)
- `node scripts/verify-aura-regression.mjs`: **PASS** (**12 / 12** static gates passed)
