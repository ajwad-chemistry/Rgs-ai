# AURA AI — Phase 2: Brand migration report

**Rule applied:** *"Do not blindly replace every NAYRA — inspect each reference."*
Only **user-visible labels** changed. Identifiers, contracts and storage names
were deliberately **preserved**.

**Identity:** AURA AI · *Now Aura in Your Pocket.* · **Zoya** · **Abdurrehman Sir**

---

## 1. Reference classification (decision matrix)

| Category | Example | Count (approx.) | Decision | Why |
|---|---|---|---|---|
| Visible app title / wordmark | `<title>`, boot wordmark, `<h1>` | 3 | ✅ Changed to AURA AI | Branding requirement |
| Visible helper / install copy | "Message NAYRA AI…", "Install NAYRA AI…" | 6 | ✅ Changed to Zoya / AURA AI | User-facing |
| Visible voice HUD / notifications | "NAYRA IS TALKING", "NAYRA AI Reminder" | 2 | ✅ Changed to ZOYA / AURA AI | User-facing |
| PWA manifest `name` / `short_name` / `description` | `vite.config.ts` | 3 | ✅ Changed | Install prompt is user-facing |
| Android launcher label | `android/.../strings.xml @string/app_name` | 1 | ✅ Changed | Launcher is user-facing |
| Engine launcher label | `aura-engine/.../strings.xml app_name`, `jarvis_title` | 2 | ✅ Changed | Launcher is user-facing |
| Default assistant display name | `assistantName: 'NAYRA'`, `|| 'NAYRA'` fallbacks | 4 | ✅ Changed to `Zoya` | Zoya identity |
| Wake-word detection fallback | `said.includes('nayra')` | 1 | ✅ **Extended**, not removed (now also `zoya` / `hey zoya`) | Backward compatibility with existing installs |
| `window.NAYRA_*` JS bridge globals | `NAYRA_NATIVE`, `NAYRA_REVEAL_UI`, `NAYRA_API_BASE`, `NAYRA_CLOUD`, … | 37 | ⛔ **PRESERVED** | Native bridge contract; renaming would break the APK |
| `/api/maya/*` API routes | `/api/maya/state`, `/api/maya/memories`, … | 25 | ⛔ **PRESERVED** | API contract / client compatibility |
| `maya-store.json` filename + all 14 store keys | `profile`, `memories`, `tasks`, … | 14 | ⛔ **PRESERVED** | Avoid data loss; no DB migration |
| CSS class / element IDs | `.brand-nayra`, `#brand-nayra`, `.maya-input`, `openMayaDrawer` | ~200 | ⛔ **PRESERVED** | UI stability, no reason to rename |
| `applicationId` / namespace / packages | `ai.nayra.app`, `com.jarvis.assistant` | 2 | ⛔ **PRESERVED** | Master prompt: preserve IDs |
| Firebase / Supabase / D1 / DB IDs | `imagined-vertex-m9brs`, `public.nayra_user_data`, `orvex` | 6 | ⛔ **PRESERVED** | Backend + user-record compatibility |
| `NAYRA-INV-` invoice prefix | archived spec | 1 | ⛔ **PRESERVED** | Financial record compatibility |
| CI env / config keys | `NAYRA_APP_URL`, `NAYRA_ADMIN_UIDS`, `NAYRA_ADMIN_EMAILS` | 3 | ⛔ **PRESERVED** | Deploy compatibility |
| Legacy persona labels | AYESHA AI V6 / RASHEED AI / ABUBEKER AI | 3 | ⛔ **PRESERVED** | Existing feature; Zoya added as canonical identity on top |
| `nayra-config.js` filename | runtime shim | 1 | ⛔ **PRESERVED** | Native `configResponse()` intercepts this exact path |
| `npm` package name `nayra-ai` | `package.json` | 1 | ⛔ **PRESERVED** | Internal identifier |
| Archived docs / specs | `README-APK.md`, `FIX-PLAN.md`, `SPEC-SUBSCRIPTIONS.md` | — | ⛔ **PRESERVED** | Historical record; AURA docs added alongside |

## 2. Files changed (Phase 2)

| File | Change |
|---|---|
| `nayra-ai/index.html` | 19 user-visible string replacements; added `.brand-tagline` element inside existing `<h1>`; extended wake-word match; no DOM IDs/classes/API paths changed |
| `nayra-ai/vite.config.ts` | PWA manifest `name`, `short_name`, `description` |
| `nayra-ai/metadata.json` | Display name → `AURA AI (formerly NAYRA AI)` |
| `nayra-ai/public/nayra-config.js` | Added additive `window.AURA_BRAND` object |
| `android/app/src/main/res/values/strings.xml` | `app_name` → AURA AI; added tagline / assistant / owner strings |
| `android/app/src/main/java/ai/nayra/app/MainActivity.kt` | `configResponse()` now also injects `window.AURA_BRAND` (native WebView parity) |
| `aura-engine/app/src/main/res/values/strings.xml` | `app_name`, `jarvis_title` → AURA AI; added tagline / assistant / owner strings |

## 3. What was NOT changed

- No API endpoint renamed, no request/response field renamed.
- No database table, collection, store key or user record touched.
- No `window.NAYRA_*` global removed (37 occurrences still present in `index.html`).
- No Android `applicationId`, namespace, Kotlin/Java package or Firebase ID changed.
- No subscription price, plan rule or entitlement changed.
- No existing UI component removed; the tagline is an additive `<small>` inside the existing header.

## 4. Verification performed

- All 2 inline `<script>` blocks in `index.html`: `node --check` ✅
- Both `strings.xml` files: `xml.etree.ElementTree` parse ✅
- `window.AURA_BRAND` present in web shim **and** native `configResponse()` ✅
- `npm run lint`, `npm test`, `npm run build` — see `AURA-AI-TEST-RESULTS.md`.
- WebView/device visual check: **not performed** (no device; no APK built).

## 5. Known limitation

The v2 debug APK already installed on a device still shows NAYRA until an
AURA build is produced — which is intentionally deferred to Phase 16 pending
explicit owner approval.
