# AURA AI — Phase 1: Backup, canonical source & target architecture

**Date:** 2026-12-16 · **Branch:** `arena/60821046-rgs-ai`
**Mode:** Sequential Engineering · **Strategy:** Existing Project Upgrade — NEVER REBUILD
**Checkpoint:** `aura-phase0-checkpoint` (`fe735aa`) → Phase 0 audit at `741eac4`

---

## 1. Owner decisions that define this architecture

| Question | Owner answer | Consequence |
|---|---|---|
| Which tree is the existing project? | *"Jarvis v1.8 native isko mene kha tha backend ki trah use karo to jab upgrade Karna ha Zoya ki to isme karo or ye nayra user interface se ataach ho"* | **JARVIS v1.8.8 native = engine/backend.** Zoya upgrades go into that tree. **NAYRA UI is attached to it.** Neither tree is discarded. |
| Subscription prices | *"Abhe free jab ziayda log ajai tab paid"* | **Free for now.** No payment gate, no price change, archived Safepay rules preserved untouched. |
| Phase scope | Full sequential Phase 1→15 with per-phase checkpoints | Proceed through all phases in order. |
| APK | Ask again at Phase 16 | **No APK built.** CI changed to manual-only with a `BUILD` token. |

### Corrections to the Phase 0 assumption
Phase 0 concluded the canonical tree was unresolved. It is now resolved by the
owner: the archived JARVIS project is the **engine**, not a replacement app.
The active PWA/Express app is the **UI + API layer**, not a throwaway wrapper.
The upgrade is therefore an **integration**, not a migration or rebuild.

---

## 2. Backup / checkpoint

| Item | Value |
|---|---|
| Local tag | `aura-phase0-checkpoint` → `fe735aa7a8651282287e8321fdd79546ab079cf4` |
| Original archive (tracked, unchanged) | `JARVIS-v1.8.8-65Upgrades-JarvisOS-Ultimate-Edition (1).zip` (14,894,578 B, 341 entries) |
| Preserved extraction | `aura-engine/` — 340 files / 148 Kotlin files, byte-identical to the archive except the excluded Vosk model |
| Excluded asset | `aura-engine/app/src/main/assets/model-spk/final.ext.raw` (14,929,171 B) — restored by `scripts/restore-aura-engine-model.sh` |
| Other untouched archives | `nayra-full-stack-source.zip`, `nayra-ai.zip`, `sources/nayra-android-pwa-source.zip` |
| Active source preserved | `nayra-ai/`, `android/`, `FIX-PLAN.md`, `README-APK.md` |

Rollback: `git reset --hard aura-phase0-checkpoint` (or `git checkout aura-phase0-checkpoint -- <path>`).

---

## 3. Target architecture (both trees preserved)

```mermaid
flowchart TB
  subgraph UI["AURA UI — existing NAYRA interface (preserved)"]
    HTML["nayra-ai/index.html<br/>AURA-branded PWA UI"]
    DIST["nayra-ai/dist/<br/>bundled UI + sw.js"]
    EXPRESS["nayra-ai/server.ts<br/>Express API + WS + provider router"]
    AURACORE["aura-core/aura-config.json<br/>single source of truth"]
    AURATS["server/lib/aura/*<br/>Zoya · Yaaddasht · Tasks · Tools · Brain · Security"]
  end

  subgraph ENGINE["AURA ENGINE — JARVIS v1.8.8 native (preserved)"]
    WEBACT["aura/…/AuraWebActivity.kt<br/>hosts the attached NAYRA UI"]
    BRIDGE["aura/…/AuraBridge.kt<br/>AURA_NATIVE extends NAYRA_NATIVE"]
    ZOYA["aura/…/ZoyaPersona.kt<br/>centralized Zoya identity + 7 modes"]
    REGISTRY["aura/…/AuraToolRegistry.kt<br/>100 archived tools catalogued"]
    BRAIN["aura/…/AuraBrain.kt<br/>bounded state machine"]
    NATIVE["148 existing Kotlin files<br/>Room · Accessibility · Voice · Vision · Router"]
    ROOM[("Room memory / EncryptedMemoryVault")]
  end

  AURACORE -->|"byte-identical asset"| ENGINE
  AURACORE --> AURATS
  AURATS --> EXPRESS
  HTML --> DIST --> WEBACT
  WEBACT -->|"JS bridge"| BRIDGE
  BRIDGE --> ZOYA
  BRIDGE --> REGISTRY
  REGISTRY --> NATIVE
  BRAIN --> REGISTRY
  NATIVE --> ROOM
  WEBACT -.->|"/api, /ws (HTTPS)"| EXPRESS
```

**Integration contract (additive only):**
1. `AuraWebActivity` is a **new** activity in the engine; the existing
   `.ui.home.MainActivity` and all 10 other activities remain untouched.
2. `AURA_NATIVE` **extends** `NAYRA_NATIVE`; no existing JS global is removed
   or renamed. The active `android/` wrapper continues to work independently.
3. `aura-config.json` is copied byte-for-byte into the engine assets;
   `scripts/verify-aura-config.mjs` enforces sync.
4. All existing API paths, store keys, Firebase/Supabase IDs and DB names stay.
5. Tool IDs from the engine are **catalogued** in the shared registry; only
   tools with a verified executor are marked executable. Nothing is reported
   as working without a test.

---

## 4. Identity / ownership contract

| Field | Value |
|---|---|
| Product | AURA AI |
| Tagline | Now Aura in Your Pocket. |
| Assistant | Zoya |
| Creator / Owner | Abdurrehman Sir |
| Birthday | 5 November |
| Default language | Hinglish (+ Urdu, Roman Urdu, English) |
| Modes | Normal, Dost, Professional, Study, Technical, Serious, Funny |
| Owner role | **Server-side only.** Never derived from username, prompt, memory, conversation, screen text or web content. |
| Explicit confirmation | Financial actions, permanent deletion, consequential messages/calls, account changes, admin/subscription changes. |

---

## 5. Subscription policy (owner-authorized change)

- **Current policy: free.** `enforcePayment: false`. No user is blocked, no plan
  gate is added, no entitlement check is introduced in the active backend.
- Archived `SPEC-SUBSCRIPTIONS.md` (PKR 999 / 2499 / 4999, Safepay, one UID,
  payment-based activation, grace/expiry rules) is **left untouched** for the
  future paid phase. The conflict with the master prompt's PKR 300/1499 is
  recorded, not silently resolved.
- `preserveSafepay: true`, `oneUidPerAccount: true`, `activation: none`.
- No DB migration is performed. No existing subscription record is altered.

---

## 6. APK build gate

`.github/workflows/build-apk.yml` is now **`workflow_dispatch` only** and the
job is guarded by `if: inputs.confirm_build == 'BUILD'`. A normal `git push`
cannot produce an APK. A new `validate-aura.yml` runs lint / tests / build and
static native checks on every push **without producing an APK**.
Phase 16 will ask the owner again before any build is dispatched.

---

## 7. Phase plan and status

| Phase | Deliverable | Status |
|---|---|---|
| 0 | Full repository audit | ✅ `AURA-AI-PHASE0-AUDIT.md` |
| 1 | Backup, canonical source, architecture | ✅ this document |
| 2 | AURA brand migration (preserve IDs) | 🔄 |
| 3 | Zoya identity + centralized persona | ⏸ |
| 4 | Yaaddasht memory | ⏸ |
| 5 | Task automation | ⏸ |
| 6 | 60+/100-tool registry + inventory | ⏸ |
| 7 | AI Brain / multi-step execution | ⏸ |
| 8 | Voice engine (Hey Zoya) | ⏸ |
| 9 | Screen intelligence | ⏸ |
| 10 | Proactive intelligence | ⏸ |
| 11 | Study Mode | ⏸ |
| 12 | Security + backend | ⏸ |
| 13 | Subscription + admin | ⏸ |
| 14 | Performance | ⏸ |
| 15 | Regression + test report | ⏸ |
| 16 | Final build / delivery | ⏸ **requires explicit owner approval** |

---

## 8. Verification limits (honest statement)

- No Android SDK / JDK / Gradle in this environment → the engine's Kotlin is
  **statically checked only** (`scripts/check-aura-native.sh`), not compiled.
- The 100 archived tools are **catalogued, not individually executed**.
- No real device voice, TTS, wake-word, accessibility or camera test.
- No live AI replies without a hosted HTTPS backend + provider keys.
- The last delivered APK remains the v2 debug build; it is **not** an AURA build.
