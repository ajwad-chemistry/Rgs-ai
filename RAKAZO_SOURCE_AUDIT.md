# Phase 2 — Rakazo Source Audit

- **Repository:** `https://github.com/elie222/rakazo`
- **Local Reference Clone:** `sources/rakazo/` (excluded via `.gitignore`, original `.git` history preserved)
- **Branch:** `main` · **Commit:** `9cbc236b3266eff1929d32649a21ee6414c94e38`
- **Version:** `0.1.0` (latest tag `v0.35.0`)
- **License:** `Apache-2.0` (`sources/rakazo/LICENSE` + `sources/rakazo/NOTICE` crediting OpenMausBot Apache-2.0 & Nous Research MIT)

## 1. Monorepo Architecture

| Package / App | Stack | Role |
|---|---|---|
| `packages/core` | Pure TypeScript + Zod (`32` domain dirs) | Bot identities, prompts, routines, subagent runs, action approvals, memory boundaries, skill/plugin rules, threads, schedules. |
| `packages/memory` | TypeScript | Space-scoped memory (`Isolated` vs `Shared`), speaker/provider attribution, untrusted-context labeling. |
| `packages/db` | **Prisma 7.10.1 + PostgreSQL (`pg`)** | **186 Prisma models** (`schema.prisma`), migrations, field encryption. |
| `packages/adapters` | TypeScript (`29` provider categories) | Models, browsers, Docker/E2B/Boxd/Boat cloud computers, email, messaging, telephony, billing, voice. |
| `apps/api` & `apps/worker` | Node 24+, **Hono 4.13.27**, **oRPC**, `@modelcontextprotocol/sdk`, `sharp` | HTTP API server, background worker queue, MCP server/client, sandbox orchestration. |
| `apps/mobile` | **Expo 58 / React Native 0.88.2**, `expo-router`, `@tanstack/react-query`, native Swift/Android modules | iOS + Android mobile client talking to Rakazo API server. |

## 2. Subsystem Audit & Phone-Only Adaptability

- **Persistent Bot Identities (`packages/core/src/bots`):** Each bot owns a continuous thread, avatar, look, instructions, per-bot model + thinking level (`bot-model.ts`, `bot-templates.ts`). **100% adaptable to AURA** (maps directly to Zoya + restored personalities Ayesha / Abubakkar / Rasheed!).
- **Agent Memory (`packages/memory`):** Strict Space access boundary; `Isolated` (bot-only) vs `Shared` (explicit Space pool); enforces *"memory is context, not permission"* with speaker/provider attribution. **100% adaptable** into AURA's Yaaddasht memory (`memory.ts` + Room/SQLite).
- **Conversations & Threads (`packages/core/src/threads`, `asks`):** Non-blocking pending question/approval cards — user can keep chatting while approvals wait. **100% adaptable** to AURA's chat & Brain state machine.
- **Background Routines (`packages/core/src/routines`):** Two distinct modes: `in_chat` (waits up to 5 min for active turn, then hands off) vs `alongside` (runs on schedule independently, reads latest chat + own prior output, supports `endDate` auto-cleanup). **100% adaptable** on Android via `WorkManager` + `AlarmManager` + local DB!
- **Task Execution & Subagent Delegation (`packages/core/src/runs`):** Subagents inherit parent conversation context, permissions, and privacy boundaries (never escalating privileges), coordinate shared screen/computer locks (`run-state.ts`), and handle late results after cancellation/new instructions. **100% adaptable** to AURA's `Brain` + `localBackend` + Android Kotlin runtime!
- **Approval Engine (`packages/core/src/runs/action-approval.ts`):** `Ask` / `Auto` / `Never ask` modes + exact `Allow` / `Block` tool/site lists + 30-min expiry for unattended runs + prompt-injection taint awareness. **Directly reusable** in AURA's Security & Screen Guard layers.
- **Tool Integrations, MCP, Browser, Terminal, File Management:** In Rakazo, browser/terminal/sandbox files execute inside **remote Linux containers** (`infra/sandboxes/computer`, E2B, Docker, Postgres). **Cannot run as-is on phone**; must be mapped to Android local file sandbox, WebView/CDP, or optional Termux workspace.
- **Mobile Application (`apps/mobile`):** React Native / Expo (`0.88.2`) — incompatible UI runtime with AURA's WebView + Kotlin Android native shell unless rewritten in Kotlin/Compose or TypeScript core.

## 3. Verdict

Rakazo's **PostgreSQL/Prisma (186 models)**, **Docker/E2B computers**, and **Expo/RN shell** must **NOT** be imported into AURA. However, its **Apache-2.0 TypeScript domain logic** (`packages/core/src/{bots,routines,runs}` and `packages/memory`) is extraordinarily clean, well-tested, license-compatible, and directly adaptable into AURA's TypeScript core (`nayra-ai/`) and Kotlin runtime (`android/`).
