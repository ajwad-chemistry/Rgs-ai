# 15-Section Settings System Report

## 1. Native Jetpack Compose 15-Section Settings (`AuraSettings15Screen`)
Implemented in `android/app/src/main/java/ai/nayra/app/AuraOnboardingModels.kt` (`AURA_SETTINGS_SECTIONS_15`) and `android/app/src/main/java/ai/nayra/app/AuraComposeScreens.kt`, synced bi-directionally with `nayra-ai/index.html`:

1. **Google Account & Trusted UID** — Session details, immutable `auraUid`, Sign-In / Sign-Out.
2. **Privacy Policy & Consent** — Version `2026.12.1` status & re-review/accept action.
3. **Personal Profile Setup** — Name, Age (`13–120`), About Me, Role, and `shareProfileWithAi` toggle.
4. **AI Personalities** — Ayesha, Abubakkar, and Rasheed activation & enable/disable toggles.
5. **Zoya 7 Conversation Modes** — Normal, Dost, Professional, Study, Technical, Serious, Funny.
6. **Voice & Language** — Kore / Puck / Charon voices + Hinglish / Urdu / English / Hindi / Punjabi / Auto.
7. **Wake Word & Voice Controls** — `Hey Zoya` hands-free toggle & barge-in support.
8. **AI Providers & 12-Model Failover** — Primary provider selection & local key vault.
9. **Gemini 5-Slot Rotation** — Slots 1–5 key management & health test.
10. **Yaaddasht Memory Vault** — Auto-learn memory toggle & vault entries.
11. **Tasks & Reminders** — Proactive reminders & pending task manager.
12. **Android Permission Center** — Real OS status & system settings launchers.
13. **Location Policy (Optional)** — `none` (default), `approximate`, `precise`.
14. **Export & Local Data Controls** — Full JSON export (`GET /api/maya/export`) & Clear Local Chats.
15. **Embedded Backend & Remote Bridge** — Built-in engine diagnostics & optional HTTPS server URL override.

## 2. WebView Settings Parity (`nayra-ai/index.html`)
- Preserves the 5-tab drawer (`Config`, `AURA`, `Perms`, `Account`, `Zoya`) styled in the Phase 3 Light Red theme, plus fixes `BUG-04` (`refreshAgentJobs`) and `BUG-05` (`#admin-shortcut-card` verified-admin gate).
