# AURA AI — System Architecture

## 1. High-Level Topology

```
Android APK (MainActivity.kt / WebViewAssetLoader)
   └── https://appassets.androidplatform.net/index.html
         ├── Firebase Auth (Google Sign-In, emailVerified == true)
         ├── Super Admin Firestore DB (imagined-vertex-m9brs / ai-studio-auraaisuperadmin-d275b47a-65f1-4866-b9a9-88b3fa7c6303)
         │     ├── /users/{uid} (real-time status, usage counters, timestamps)
         │     ├── /users/{uid}/messages (Admin Inbox + read receipts)
         │     └── /announcements (active == true)
         ├── Embedded Backend (src/localBackend.ts) — default standalone APK mode
         │     ├── 5 Gemini key slots + 12 AI providers over direct HTTPS
         │     ├── Multi-conversation store, Yaaddasht memories, Tasks, Usage counters
         │     └── Offline voice/device skills (torch, battery, reminders, memory)
         └── Optional Remote Express Backend (nayra-ai/server.ts)
               ├── RS256 Firebase ID Token + Supabase JWT + HMAC Device Token verification
               ├── Combined Moderation Gate (Firestore + Supabase)
               ├── 12-Provider Auto-Failover + Unified Tools + /api/aura/* + /admin/*
               └── Server-Only Supabase Bridge (bxmofvjkaimwcbgnhuxk via Service Role)
```

## 2. Core Design Rules

- **In-Place Upgrade:** All existing `NAYRA_*` native hooks, `aura-engine/` Kotlin trees, Express routes, and Supabase tables are preserved.
- **No Secret Leakage:** `SUPABASE_SERVICE_ROLE_KEY`, `FIREBASE_SERVICE_ACCOUNT_JSON`, and `AURA_BACKEND_ADMIN_TOKEN` exist only on the server; client code uses only public Firebase config (`firebase-applet-config.json`) and optional `VITE_SUPABASE_ANON_KEY`.
- **Single Source of Truth Config:** `aura-core/aura-config.json`, `nayra-ai/server/lib/aura/aura-config.json`, and `aura-engine/app/src/main/assets/aura-config.json` are verified byte-identical by `scripts/verify-aura-config.mjs`.
