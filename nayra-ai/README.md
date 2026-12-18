# NAYRA AI — upgraded workspace

This is the Dropbox NAYRA project with its original single obsidian/crimson reactor theme and existing Express backend retained. The app has no separate character/avatar model or theme chooser.

## What is implemented

- Existing 11 named AI providers plus a server-configured custom OpenAI-compatible endpoint, editable model IDs, provider key vault, provider health/test, and failover.
- Five per-user Gemini key slots, encrypted at rest, with an active-slot selector. **Multiple slots do not bypass Google quotas or rate limits.** Gemini Live Voice still uses the server-managed `GEMINI_API_KEY`.
- One-command checkpointed queue for research, writing, and planning; up to two jobs per account; scheduled tasks; pause/resume/cancel/retry; saved checkpoints; human confirmation gate for requests that look like external side effects. The worker does not execute arbitrary shell/code or perform external side effects.
- Daily request/token limits and optional rough cost estimates. Set a provider-specific billing cap at the provider as well; a local estimate is not a bill.
- MCP-style JSON-RPC endpoint at `POST /api/mcp` with `initialize`, `tools/list`, and `tools/call` (`start_task`, `list_tasks`, `cancel_task`, `provider_status`).
- Supabase email/password auth added alongside existing Firebase Google sign-in. Supabase-owned data uses `public.nayra_user_data` with owner-only RLS. Role-gated admin diagnostics read `admin_roles`; an explicit UID/email environment allowlist is also supported.
- API state is separated by authenticated user UID on persistent Node storage. Production rejects unauthenticated API requests (except Android pairing redemption); local preview remains available outside production.
- Social-media destination URLs and YouTube/WhatsApp/call link actions are removed or blocked. Existing Firebase/Firestore sync, Gemini Live Voice, Android bridge, memory tools, and app layout remain in place.
- The selector now has exactly three fixed personas: AYESHA AI V7 (Pakistani companion), RASHEED AI (outsmart assistant), and ABUBEKER AI (Pakistani male companion). Users can rename their displayed labels; the persona prompts remain fixed. Ayesha's typed V4–V7 Personality Studio provides six submodes and a six-layer prompt composition with adaptive conversation context. Studio edits are PIN-gated, persisted to Supabase/local storage, and surfaced as a personality tag in the Admin user list. Ayesha activation after PIN verification plays the provided full-screen intro while the rest of the app is temporarily inert; the optimized clip is bundled and precached for offline use.

## Run locally

**Node.js 24.12+ is recommended.** This archive's current Firebase/Google packages declare newer Node engine requirements than Node 20.

1. Copy `.env.example` to `.env`.
2. Set the server secrets you have: `GEMINI_API_KEY`, `PROVIDER_VAULT_SECRET`, and optional provider keys. Never commit `.env`.
3. For Supabase email auth, set both `SUPABASE_URL` / `SUPABASE_ANON_KEY` for the server and `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` for the browser. The publishable key is designed for browser use; never put a Supabase secret/service-role key in a `VITE_` variable.
4. Install and start:
   ```sh
   npm install
   npm run dev
   ```
5. Validate:
   ```sh
   npm run lint
   npm run test
   npm run build
   ```

The Supabase project migrations are mirrored under `supabase/migrations/`. They were applied to the connected NAYRA Cloud Monitoring project as additive changes: the user-data RLS table and a self-read-only policy for existing admin roles. Existing monitoring tables were left untouched.

## Environment settings

- `PROVIDER_VAULT_SECRET`: stable random server secret used to derive the provider-key encryption key. Keep it unchanged across restarts/deployments or saved encrypted keys cannot be decrypted.
- `CUSTOM_API_BASE_URL`, `CUSTOM_API_KEY`, `CUSTOM_API_MODEL`: optional, operator-configured HTTPS OpenAI-compatible endpoint. The hostname is pinned server-side; arbitrary browser-provided URLs are not accepted.
- `NAYRA_ADMIN_UIDS` / `NAYRA_ADMIN_EMAILS`: optional comma-separated admin allowlist. Supabase administrators may instead receive an allowed `admin_roles.role` (`admin`, `staff`, `super_admin`, or `owner`).
- `NAYRA_ESTIMATED_COST_PER_1K_USD`: optional rough per-1K-token estimate for enforcing the app-side cost threshold. Provider billing limits remain authoritative.

## Important deployment notes

- No provider API keys were supplied for this work. Provider calls, model catalog responses, and Live Voice need authorized API credentials before they can be verified end-to-end.
- The Supabase Auth project currently permits the local URL. Add the final production origin/redirect URL in Supabase Auth before deploying the browser app.
- The Express backend uses persistent local files and WebSockets for the Android bridge. A serverless deployment with ephemeral storage or no WebSocket support is not equivalent; deploy to a persistent Node host or finish a Supabase-backed server-storage adapter first. Do not deploy the local `.env` file.
- Admin diagnostics remain hidden/denied until a valid Supabase role or server allowlist entry is configured.

## Native Android APK

A GitHub Actions workflow in this repository builds a native WebView APK from this
source. See [`../README-APK.md`](../README-APK.md) for the build steps, the deep-scan
bug-fix list, and how to point the APK at your HTTPS backend. The APK loads the
bundled `dist/` over a secure `WebViewAssetLoader` origin; use the in-app ⚙ settings
to configure a hosted page URL or a separate API base URL.
