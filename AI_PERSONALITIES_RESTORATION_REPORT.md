# AI Personalities Restoration Report (Ayesha, Abubakkar, Rasheed)

## 1. Restored Personalities
All three core AURA AI personalities are restored with independent metadata, greetings, voice defaults, language defaults, and enable/disable controls in `nayra-ai/server/lib/personalities.ts`, `nayra-ai/src/localBackend.ts`, `nayra-ai/index.html`, and `AuraOnboardingModels.kt`:

| Internal ID | Display Title | Default Label | Default Voice | Default Language | Greeting |
|---|---|---|---|---|---|
| `girlfriend` | **Ayesha** | `AYESHA AI V6` | `Kore` | `hinglish` | "Assalam-o-Alaikum! Main Ayesha hoon — bolo aaj kya scene hai?" |
| `boyfriend` | **Abubakkar** | `ABUBEKER AI` | `Puck` | `hinglish` | "Salam dost! Abubakkar hazir hai — batao kya plan hai aaj ka?" |
| `jarvis_pro` | **Rasheed** | `RASHEED AI` | `Charon` | `en` | "Rasheed online. Share the goal and constraints — let us solve it cleanly." |

## 2. Enable / Disable & Resolution Rules
- **Toggle Controls:** Each personality has an independent `enabled` flag stored in `enabledPersonalities` and `personalityConfigs[id].enabled`.
- **At-Least-One Guard:** UI toggles (`index.html` + `MainActivity.kt` `onTogglePersonality`) prevent disabling all three personalities simultaneously.
- **Backend Enforcement:**
  - `PATCH /api/maya/profile` in both `server.ts` and `localBackend.ts` returns `HTTP 400` if a client attempts to activate a disabled personality.
  - `resolveActivePersonality()` automatically falls back to the first enabled personality if the currently selected one is disabled.
- **Zoya 7 Modes Preserved:** All 7 conversation modes (`normal`, `dost`, `professional`, `study`, `technical`, `serious`, `funny`) remain intact and verified by `verify-aura-config.mjs`.
