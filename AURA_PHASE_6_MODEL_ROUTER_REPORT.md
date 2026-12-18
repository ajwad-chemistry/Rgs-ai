# AURA AI — Phase 6 Model Router Report

- **File:** `nayra-ai/server/lib/providers.ts` & `nayra-ai/src/localBackend.ts`

## Verified Architecture & Behavior

1. **12 Registered Providers + 5 Encrypted Gemini Key Slots:**
   - Gemini (5 user-selectable encrypted slots + server `GEMINI_API_KEY` env var), Groq, Cerebras, OpenRouter, NVIDIA NIM, GitHub Models, SambaNova, Mistral AI, DeepSeek, OpenAI, Claude, and Server Custom OpenAI-compatible API.
2. **Encryption & Key Safety:**
   - `ProviderKeyVault` encrypts user keys with AES-256-GCM and exposes only `maskApiKey()` previews (`test #68`, `#69`).
3. **Failover & Honesty (`routeChatWithFailover` / `callProviderOnce`):**
   - `buildProviderOrder` promotes `primaryProviderId`, respects `enabled` and `priority`.
   - Enforces `assertAllowedProviderUrl` (HTTPS-only + exact `allowedHost`), 25s request timeouts (`AbortSignal.timeout`), and fails over on HTTP 429 / upstream failures (`test #71`).
   - Missing credentials or unconfigured providers return explicit error messages (`API key is missing` / `Configure CUSTOM_API_BASE_URL`) — never fabricated responses.
4. **Local Models:**
   - Zero large local LLM downloads; respects device RAM/CPU/thermal limits.
