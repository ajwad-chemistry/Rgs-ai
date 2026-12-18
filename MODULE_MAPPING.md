# Phase 2 — Module Mapping (AURA + AntiGem + Rakazo)

| Target Layer | Module / Feature | Source Origin | Target Location in AURA | Integration Action |
|---|---|---|---|---|
| **AURA CORE** | Auth Gate + UID Provisioning + Super Admin | Existing AURA (`firebase.ts`, `superAdminSync.ts`, `supabaseBridge.ts`) | `android/.../auth/` + `nayra-ai/` | Upgrade with native Compose onboarding & verified `/api/account/sync` UID flow |
| **AURA CORE** | Personalities (`Zoya`, `Ayesha`, `Abubakkar`, `Rasheed`) | AURA (`personalities.ts`, `persona.ts`) + Rakazo (`bots/bot-model.ts`) | `nayra-ai/server/lib/personalities.ts`, `localBackend.ts`, `android/.../persona/` | Restore Ayesha, Abubakkar, Rasheed with enable/disable + per-personality voice/model |
| **AURA CORE** | Light Red UI Design System | Phase 3 Spec + AURA Settings | `android/.../ui/theme/` + `nayra-ai/index.html` | Apply `#FCEBEC / #F5C8CB / #EFA0A6 / #C93645 / #292929` across Onboarding & Settings |
| **RAKAZO-INSPIRED** | Routines (`in_chat` / `alongside` / `endDate`) | Rakazo `packages/core/src/routines/` (Apache-2.0) | `nayra-ai/server/lib/aura/tasks.ts` + `android/.../WorkManager` | Adapt schedule & alongside-turn semantics |
| **RAKAZO-INSPIRED** | Subagent Delegation & Shared Resource Locks | Rakazo `packages/core/src/runs/` (Apache-2.0) | `nayra-ai/server/lib/aura/brain.ts` + `localBackend.ts` | Non-blocking subagent turns + inherited permissions + screen lock |
| **RAKAZO-INSPIRED** | Space Memory Boundary & Attribution | Rakazo `packages/memory/` (Apache-2.0) | `nayra-ai/server/lib/aura/memory.ts` + Room | Enforce `isolated` vs `shared` memory + context-not-permission tag |
| **RAKAZO-INSPIRED** | Action Approval (`Ask`/`Auto`/`Never` + Allow/Block) | Rakazo `packages/core/src/runs/action-approval.ts` | `nayra-ai/server/lib/aura/security.ts` + `screen.ts` | Replace coarse gates with exact Allow/Block + 30m expiry |
| **ANTIGEM WORKSPACE** | Code Editor (`Sora Editor 0.23.6`) | Upstream permissive library used by AntiGem | `android/.../workspace/editor/` (Phase 4+) | Add `sora-editor` Gradle dep directly (no GPL code copied) |
| **ANTIGEM WORKSPACE** | WebView Automation / CDP | Clean-room pattern inspired by `WebViewCdp.kt` | `android/.../workspace/browser/` (Phase 4+) | Built-in WebView + JS automation controller |
| **ANTIGEM WORKSPACE** | Linux Terminal, Go Bridge, CLI Coding Agents | AntiGem (`ag_ide_bridge`, `termux-*`, `GPL-3.0`) | External Companion App (`ai.antigem` / `ai.aura.workspace`) via Intent/MCP | **Do NOT embed GPL-3.0 / `targetSdk 28` code into `ai.nayra.app`** |
| **UNIFIED RUNTIME** | Accessibility, Overlay, Notification Listener | Existing `aura-engine/` (`JarvisAccessibilityService.kt` etc.) | `android/app/src/main/java/ai/nayra/app/services/` (Phase 3–4) | Port/declare into `android/` manifest to resolve BUG-01 |
| **UNIFIED RUNTIME** | Remote Express Parity (`/api/conversations*`, `/regenerate`, `/export`) | `nayra-ai/src/localBackend.ts` | `nayra-ai/server.ts` | Implement missing endpoints to resolve BUG-02 |
