# AURA AI — Phase 6 Memory (`Yaaddasht`) Report

- **Modules:** `nayra-ai/server/lib/aura/memory.ts`, `nayra-ai/server/lib/memoryExtractor.ts`, `nayra-ai/src/localBackend.ts`
- **Verified Capabilities (`tests #14–#20`, `#72`, `#90`):**
  1. **Secret Blocking:** Rejects empty details and all credential classes (API keys, Bearer tokens, passwords, OTPs, PINs, CVVs, card numbers) before persistence.
  2. **Deduplication & Bounded History:** Key-based deduplication / in-place correction, TTL expiry (`pruneExpired`), relevance-ranked recall, and promotion of frequently used short-term entries.
  3. **Reversible Deletion & Backup/Restore:** `forget_memory` is soft/reversible by default; `backup` & `restore` never wipe existing records.
  4. **Strict Per-User Isolation:** Server routes scope by verified `actor.uid` (`requestUid.run`); embedded `LocalEmbeddedBackend` isolates `localStorage` by `nayra_embedded_backend_v1::${uid}` (`test #90`).
  5. **User Export:** `/api/maya/export` exports profile, memories, tasks, conversations, and usage cleanly (`test #88`).
