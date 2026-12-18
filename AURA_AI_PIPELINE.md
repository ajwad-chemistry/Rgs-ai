# AURA AI — AI Pipeline & Provider Routing

## 1. Dual Execution Architecture

1. **Embedded In-App Engine (`nayra-ai/src/localBackend.ts`):**
   - Active by default inside the Android APK (`window.NAYRA_API_BASE === ""`) so Zoya works immediately with zero external server deployment.
   - Supports **5 personal Gemini key slots** + **12 AI providers** (Google Gemini, Groq, Cerebras, OpenRouter, NVIDIA NIM, GitHub Models, SambaNova, Mistral AI, DeepSeek, OpenAI, Anthropic Claude, Custom OpenAI-compatible HTTPS API) with automatic failover.
   - Includes offline local skills (`remember`, `remind me`, `flashlight`, `battery`, `open settings`, `time/date`).
2. **Express Server Pipeline (`nayra-ai/server.ts`):**
   - Auto-memory regex extraction (`extractAutoMemories` with secret protection)
   - Zoya 7-mode instruction composition (`buildZoyaInstruction` + subordinate legacy persona support)
   - Native Gemini Search Grounding + Unified Function Calling (`getUnifiedToolDeclarations`), falling back across the 12-provider router (`routeChatWithFailover`).
   - Records real AI and tool counters to Firestore (`incrementUserUsageCounter`) and Supabase (`recordSupabaseUsageAndLog`).

## 2. Multi-Conversation & Streaming UX

- Active conversation auto-titles from the first user prompt.
- Users can create (`+ New`), search (`GET /api/conversations?q=...`), rename (`PATCH /api/conversations/:id`), switch (`POST /api/conversations/:id/activate`), delete (`DELETE /api/conversations/:id`), stop generation mid-flight (`AbortController`), regenerate replies (`POST /api/assistant/regenerate`), and retry failed prompts.
