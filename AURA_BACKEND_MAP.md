# AURA AI — Phase 1: Backend & Embedded Engine API Map

## 1. Embedded In-App Engine (`nayra-ai/src/localBackend.ts`)

Runs inside WebView/browser whenever `window.NAYRA_API_BASE` is empty:
- `GET /admin/health`, `/api/aura/health`
- `GET /api/maya/state`, `PATCH /api/maya/profile`, `DELETE /api/maya/history`, `GET /api/maya/export`
- `POST /api/account/sync`, `GET /api/aura/tools`
- `GET/POST /api/conversations`, `PATCH/DELETE /api/conversations/:id`, `POST /api/conversations/:id/activate`
- `POST /api/maya/memories`, `DELETE /api/maya/memories/:id`, `POST /api/maya/tasks`, `PATCH/DELETE /api/maya/tasks/:id`
- `GET /api/providers/gemini/keys`, `PATCH /api/providers/gemini/keys/active`, `PUT/DELETE /api/providers/gemini/keys/:slot`
- `GET /api/providers`, `PATCH /api/providers/prefs`, `POST/DELETE /api/providers/:id/key`, `GET /api/providers/:id/models`, `POST /api/providers/:id/test`
- `POST /api/assistant/chat`, `POST /api/assistant/regenerate`, `POST /api/assistant/speak` (returns `{ useNativeTts: true }`)
- `GET/POST /api/agent/jobs`, `PATCH /api/agent/limits`

## 2. Express Server (`nayra-ai/server.ts`) — Core & Super Admin Routes

- **Auth Middleware (`/api/*`):** `resolveActorFromRequest()` verifies Bearer `nayra_dev_*` HMAC device tokens, Supabase `/auth/v1/user` JWTs, or Firebase RS256 ID tokens (`email_verified === true`); production rejects anonymous requests.
- **Moderation Gate:** `checkCombinedServerModeration(actor.uid)` blocks `banned` / active `suspended` actors with `403` (exempting `POST /api/account/sync` and `GET /api/maya/state`).
- **Core Routes (~45 routes):** `/api/providers*`, `/api/agent/jobs*`, `/api/mcp`, `/api/admin/overview`, `/api/meta`, `/api/tools/weather`, `/api/bridge/*`, `/api/maya/*` (state, brief, profile, memories, tasks, macros, missions, journal, leads, relay, history), `/api/assistant/{chat,vision,transcribe,speak}`, `/api/account/sync`. *(Missing: `/api/conversations*`, `/api/assistant/regenerate`, `/api/maya/export`.)*
- **Super Admin Routes (`server/lib/aura/superAdminRoutes.ts`):** `GET /admin/health`, `POST /admin/users/:uid/moderate`, `POST /admin/messages`, `POST /admin/announcements`, `GET /admin/ai/metrics`, `GET /admin/tools` (protected by `AURA_BACKEND_ADMIN_TOKEN`).

## 3. Additive AURA Subsystem Routes (`nayra-ai/server/lib/aura/http.ts` — 62 Routes)

- **Status:** `GET /api/aura/status`
- **Memory (10):** `GET /memory`, `GET /memory/summary`, `POST /memory/remember`, `POST /memory/recall`, `POST /memory/search`, `PATCH /memory/:id`, `DELETE /memory/:id`, `GET /memory/backup`, `POST /memory/restore`, `POST /memory/prune`
- **Tasks (7):** `GET /tasks`, `GET /tasks/summary`, `POST /tasks/schedule`, `PATCH /tasks/:id`, `DELETE /tasks/:id`, `POST /tasks/:id/execute`, `POST /tasks/:id/do-silently`
- **Tools (3):** `GET /tools`, `GET /tools/:id`, `POST /tools/:id/execute`
- **Brain (5):** `POST /brain/plan`, `GET /brain`, `GET /brain/:id`, `POST /brain/:id/run`, `POST /brain/:id/cancel`
- **Voice (4):** `GET /voice/config`, `GET /voice/status`, `POST /voice/detect`, `POST /voice/event`
- **Screen (4):** `GET /screen/policy`, `POST /screen/analyze`, `POST /screen/validate-action`, `POST /screen/verify-action`
- **Proactive (4) & Study (7):** `/proactive/{policy,status,consent,evaluate}`, `/study/{policy,session,:id,:id/note,:id/summary,:id/quiz,:id/answer}`
- **Security (7) & Admin (2):** `/security/{policy,health,role,audit,validate-action,validate-url,redact}`, `/admin/{policy,overview}`
- **Performance (4) & DroidPod (4):** `/performance/{budgets,report,record,cache}`, `/droidpod/{policy,tools,validate,outcome}`

## 4. WebSocket Endpoints (`nayra-ai/server/lib/authAndBridge.ts`)

- `/ws/bridge` (device pairing & real-time events) and `/ws/live` (Gemini Live audio proxy).
