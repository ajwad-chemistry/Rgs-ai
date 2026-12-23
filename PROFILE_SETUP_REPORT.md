# Profile Setup & Privacy Controls Report

## 1. Profile Fields & Validation
Implemented consistently across Supabase PostgreSQL (`public.profiles`), `nayra-ai/server.ts`, `nayra-ai/src/localBackend.ts`, `nayra-ai/index.html`, and Jetpack Compose `ProfileSetupStep`:
- **Display Name (`bossName`):** Sanitized string (`<= 60` chars, fallback `'Boss'`).
- **Age (`age`):** Optional integer validated in `[13, 120]` at both UI (`ProfileSetupStep` + `index.html`) and backend (`PATCH /api/maya/profile` returns `400` for `< 13` or `> 120`; PostgreSQL `CHECK (age >= 13 AND age <= 120)`).
- **About Me (`aboutMe`):** Optional context bounded to `400` chars.
- **Role (`userRole`):** Enumerated allowlist: `student`, `developer`, `creator`, `professional`, `other` (enforced in TS, LocalBackend, and Supabase `CHECK` constraint).
- **AI Context Privacy Toggle (`shareProfileWithAi`):** Boolean (`true` by default). When `false`, `buildUnifiedSystemInstruction()` (`personalities.ts`) and `buildZoyaPrompt()` (`localBackend.ts`) omit `userRole`, `age`, and `aboutMe` from LLM system instructions.
- **Teen Safety Safeguard:** When `shareProfileWithAi` is `true` and `13 <= age < 18`, system instructions explicitly include strict age-appropriate safe/educational guardrails.
- **Location Policy (`locationMode`):** Optional `none` (default) | `approximate` | `precise` (never requested automatically without explicit user toggle/action).

## 2. Database Columns Added (Live Supabase `bxmofvjkaimwcbgnhuxk`)
Migration `202612160002_aura_uid_privacy_and_profile.sql` added to `public.profiles`:
- `aura_uid`, `age`, `about_me`, `user_role`, `share_profile_with_ai`, `privacy_policy_version`, `privacy_consent_at`, `location_mode`, `enabled_personalities`, `personality_configs`.
