# Phase 2 — AURA Integration Architecture (Target Blueprint)

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                        AURA AI ANDROID APP (ai.nayra.app)                   │
│                     "Now Aura in Your Pocket" · targetSdk 35                │
├─────────────────────────────────────────────────────────────────────────────┤
│  1. AURA CORE (Native Compose Onboarding + Existing Orb Shell)              │
│     • Mandatory Google Login (Firebase Auth) + Backend UID Provisioning     │
│     • Versioned Privacy Consent + Native Profile Setup                      │
│     • Personalities: Zoya (default) + Ayesha + Abubakkar + Rasheed          │
│     • Light Red UI Theme (#FCEBEC / #F5C8CB / #EFA0A6 / #C93645 / #292929)  │
│     • 15-Section Settings Parity + Super Admin Firestore/Supabase Sync      │
├─────────────────────────────────────────────────────────────────────────────┤
│  2. UNIFIED AURA RUNTIME (Phone-First Execution Engine)                     │
│     • Tool Registry (91+ tools) & Skill Registry (Playbooks)                │
│     • Yaaddasht Memory (Space-Isolated vs Shared; Context != Permission)    │
│     • Task Queue + WorkManager Scheduler + Execution Verification           │
│     • Permission Manager (Live OS state; never faked) + Error Recovery      │
├─────────────────────────────────────────────────────────────────────────────┤
│  3. RAKAZO-INSPIRED AGENT SYSTEM (Apache-2.0 Adapted TS + Kotlin)           │
│     • Persistent Personality/Bot Configs (model, thinking level, voice)     │
│     • Routines: `in_chat` (5m handoff) & `alongside` (background + endDate) │
│     • Non-Blocking Subagent Delegation (inherited permissions, screen lock) │
│     • Action Approvals (`Ask` / `Auto` / `Never ask` + Allow/Block lists)   │
├─────────────────────────────────────────────────────────────────────────────┤
│  4. ANTIGEM WORKSPACE (Modular / License-Isolated Developer Tier)           │
│     • In-App Permissive: Sora Code Editor, Local Git/SAF Files, WebView CDP │
│     • Optional Companion App (GPL-3.0 IPC via Intent/MCP): Linux Terminal,  │
│       Go IDE Bridge, `proot`/chroot CLI agents (`claude`, `codex`, `opencode`)│
└─────────────────────────────────────────────────────────────────────────────┘
```

## Architectural Guarantees

1. **AURA Identity First:** AntiGem and Rakazo never replace AURA's name, package `ai.nayra.app`, Zoya persona, or Reactor Orb main experience.
2. **Modular & Reversible:** Every Rakazo-inspired domain module lives under isolated `aura/` packages (`server/lib/aura/` & `ai.nayra.app.aura.*`); AntiGem workspace features stay behind an optional workspace capability adapter + companion IPC boundary.
3. **Cloud Optional for Local Execution:** Auth/UID/Moderation syncs with Firebase + Express/Supabase cleanly, while chat, Yaaddasht memory, routines, local tools, and 12-provider BYOK continue working directly on the phone via `LocalEmbeddedBackend` + Kotlin Room/DataStore.
