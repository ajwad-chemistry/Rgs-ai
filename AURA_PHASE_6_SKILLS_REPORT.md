# AURA AI — Phase 6 Skills Engine Report

- **Implementation:** Built-in & user skills (`macros`) in `nayra-ai/server.ts` (`DEFAULT_STORE.macros`, `/api/maya/macros`) and `nayra-ai/src/localBackend.ts` (`/api/aura/skills`).
- **Audited Built-In Skills (6):**
  1. `macro-morning` (`Morning Briefing`) -> steps: `get_weather`, `search_memories`
  2. `macro-driving` (`Driving Mode`) -> step: `set_driving_mode`
  3. `macro-torch` (`Flashlight Toggle`) -> step: `set_flashlight`
  4. `macro-focus` (`Focus Mode`) -> step: `set_assistant_mood`
  5. `macro-roast` (`Roast / Funny Mode`) -> step: `set_assistant_mood`
  6. `macro-debrief` (`Daily Debrief`) -> step: `save_journal`
- **Verification Status:** Exposed cleanly in `/api/aura/skills` (`test #92`); zero decorative placeholder skills added. Built-in macros are protected against accidental deletion (`server.ts` line 2088).
