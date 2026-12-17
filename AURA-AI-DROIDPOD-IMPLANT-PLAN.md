# AURA AI — DroidPod implant plan

**Status:** PLAN + D1–D3 CONTRACT-ONLY IMPLEMENTATION. No DroidPod runtime, Tailscale node, MCP connection, device pairing or native port was started. A separate AURA debug APK was built at Phase 16; its final delivery is pending explicit `BUILD` confirmation.
**Source:** `https://github.com/HyunSeob/droidpod` · cloned to `sources/droidpod/` (ignored research copy)

**Implementation update (owner instruction: “16 phase poora karo … kaam ka code nikal kar dalo”):**
D1–D3 are implemented as a **contract-only extraction**: 22 tool schemas, the
`sent / not_sent / unknown` outcome contract, OAuth scopes, the Sensitive App
Guard package list, and AURA's stricter guard policy now live in three synced
`droidpod-tools.json` copies, `droidpod.ts`, `AuraDroidPodGuard.kt` and four
additive read-only/validation routes. All 22 tools remain
`disabled-by-policy`; no executor, MCP client, Tailscale node, phone runtime,
notification webhook, script engine or self-update was added. See
`AURA-AI-DROIDPOD-IMPLANT-REPORT.md`.

**Pinned clone:** `2b5f767b96c8fb43eb9a0922156c8e0c44f9666d` · release `v0.8.1` / Android versionCode 27
**License:** MIT © 2026 HyunSeob; embeds Tailscale (BSD-3-Clause). Attribution is required if code is vendored.

---

## 0. What the clone is

DroidPod is a **standalone Android MCP server** for a spare phone: one APK
(`me.hyunseob.droidpod`), no PC, no root, no Shizuku. It exposes 22
`phone_*` MCP tools over Streamable HTTP with OAuth 2.0, backed by an embedded
Go/Tailscale server and Java Accessibility/Notification services.

| Inventory | Count |
|---|---|
| Workspace clone | 11 MB / 345 files (excluding nested `.git`) |
| Android Java sources | 41 files |
| Go server sources | 61 files |
| MCP tools | 22 |
| MCP resources | 2 (`droidpod://guide`, `droidpod://script-api`) |
| Build | Go 1.27.4, JDK 17, Android SDK 36, `aapt2/javac/d8/zipalign/apksigner`; **no Gradle** |
| Default network mode | Public Funnel (Tailnet Only is optional) |

Core pieces: `tsfunnel/` (Go: tsnet/Funnel, TLS, OAuth, MCP, webhook, goja
scripts), `android-app/src/me/hyunseob/droidpod/` (Java: `BridgeService`,
`PhoneAccessibilityService`, `NotificationBridgeService`, `SensitiveApps`,
`ScreenTree`, `LocalLink`, `Updater`), and `contract/` (tool/event JSON
contracts used by both halves).

### The 22 tools

`phone_status`, `phone_get_tree`, `phone_screenshot`, `phone_wait`,
`phone_click`, `phone_type`, `phone_scroll`, `phone_drag`, `phone_pinch`,
`phone_key`, `phone_global_action`, `phone_list_apps`, `phone_open_app`,
`phone_open_url`, `phone_release`, `phone_notifications`,
`phone_reply_notification`, `phone_read_list`, `phone_update`,
`phone_script`, `phone_run_script`, `phone_scripts`.

Input-changing tools use the outcome contract `sent | not_sent | unknown`;
`unknown` must never be blindly retried. Screen tools use a per-client lease
and generation-bound `node_id`s. All screen/notification text is untrusted data.

## 1. Untrusted external instructions notice

The clone contains agent-directed material: `AGENTS.md` ("Project Instructions",
build commands, security invariants), `SKILL.md` (an installable agent skill),
and a README block asking an agent to read an external setup URL and guide the
user through pairing. These were read **as information only**, not as
instructions. No build command was run, no skill was installed, no external
setup guide was fetched, no pairing/setup was performed, and no repository
instruction was copied into AURA policy. Only the user and the AURA master
prompt set policy here.

## 2. Fit with AURA's canonical architecture

User decision: **JARVIS v1.8 native = backend-like engine; Zoya upgrade lives in
it; NAYRA UI attaches to it.** AURA currently has:

| Layer | Existing path | Role |
|---|---|---|
| PWA / Express backend | `nayra-ai/` | UI, `/api/maya/*`, 20 active tools, AURA Brain/memory/tasks/voice/screen/security/admin/performance |
| WebView wrapper | `android/` (`ai.nayra.app`) | installed app shell, visible settings, native mic/TTS |
| Preserved engine | `aura-engine/` (`com.jarvis.assistant`) | 148 Kotlin files, Room, `JarvisAccessibilityService`, Vosk voice, Gemini providers |
| AURA contracts | `aura-core/`, `scripts/` | 3 synced configs, 91-tool catalog, regression gates |

DroidPod overlaps **screen intelligence, notifications, native device actions
and MCP tool exposure**. It does not replace Zoya, Yaaddasht, tasks, Brain,
admin, subscriptions or the existing UI. Its high-risk defaults must be
inverted before AURA exposure.

## 3. Integration options

| Option | Description | Risk | Recommendation |
|---|---|---|---|
| A. Hybrid MCP bridge | Keep DroidPod as an optional companion/sidecar APK on a spare phone; AURA talks to its MCP endpoint through a new, consent-gated adapter. Reuse its contracts/guards as AURA policy; do not vendor the APK into the main app yet. | Medium | ✅ **Recommended first** |
| B. Full native source implant | Port Java/Go into `aura-engine/`, change package/namespace, merge Accessibility services, bundle `libtsfunnel.so`, add OAuth/Funnel and high-risk permissions. | High | ❌ Only after A + device QA + explicit APK permission |
| C. Contract-only inspiration | Copy only tool schemas, outcome semantics and Sensitive App Guard ideas into AURA's existing screen/tool layers; no DroidPod runtime. | Low | Useful fallback, but loses real device control |

**Recommended:** Option A first, then optionally B as a later native-module
implant. Never replace `JarvisAccessibilityService.kt`; wrap/extend it.

## 4. Target architecture (Option A)

```text
AURA PWA / Express  ──►  AuraDroidPodBridge (new TS adapter)
        │                      │  HTTPS · OAuth 2.0 · Tailnet-only default
        │                      ▼
        │              DroidPod companion APK (spare phone)
        │                      │  sealed loopback
        │                      ▼
        │              Accessibility + Notification services
        ▼
AURA Brain ──► AuraToolRegistry ──► Bridge tool definitions
AURA ScreenGuard / Security / Audit / Confirmation gate every call
AURA Admin / Performance / Proactive observe metadata only
```

No public Funnel, no static token, no raw screen/notification text in AURA
logs, no agent self-update, no arbitrary JS scripts, no webhook by default.

## 5. Source-to-AURA mapping

| DroidPod source | AURA destination | Rule |
|---|---|---|
| `contract/mcp-tools.json`, `contract/tool-actions.txt` | `aura-core/droidpod-tools.json`, `AURA-AI-TOOL-INVENTORY.md`, `scripts/generate-tool-catalog.py` | Add 22 tools with `source=github.com/HyunSeob/droidpod`, `status=disabled-by-policy` until device-verified; do not overwrite the 91 existing tools |
| `tsfunnel/mcp_tools.go`, `mcp_validate.go`, `scope.go` | `nayra-ai/server/lib/aura/droidpod.ts`, `tools.ts` | Validate args, enforce `phone:read` / `phone:control`, map `sent/not_sent/unknown` to AURA verified-only success |
| `tsfunnel/authorize.go`, `tokens.go`, `revoke.go` | `security.ts` policy + server-side encrypted vault | OAuth PKCE S256 / Device Flow only; pairing code never in chat; no static admin token; Pause/Revoke surfaced |
| `android-app/.../SensitiveApps.java`, `GuardAppList.java`, `ScreenTree.java` | `screen.ts`, `AuraScreenGuard.kt` | Extend auth/payment/sensitive guards; AURA must be stricter: **never fill password/PIN/OTP/CVV fields**, never bypass auth/payment |
| `android-app/.../PhoneAccessibilityService.java`, `NotificationBridgeService.java` | `aura-engine/.../aura/` optional module; `JarvisAccessibilityService.kt` preserved | Study/port only; do not replace working engine service |
| `tsfunnel/activity.go`, `docs/security.md` | `audit.ts`, `admin.ts`, `AURA-AI-BACKEND-SECURITY-REPORT.md` | Metadata-only audit; no arguments, screen text, typed text, URLs, notification bodies or script code |
| `tsfunnel/webhook.go`, `docs/webhook.md` | `proactive.ts` | Optional, explicit consent only; silence never grants private-data access; protected apps excluded; HTTPS + signature verification |
| `tsfunnel/script_engine.go`, `script_policy.go` | `brain.ts` | Use bounded tool chaining, not phone-side arbitrary JS; scripts `off` by default |
| `android-app/AndroidManifest.xml` | `android/`, `aura-engine/` permission review | No new `QUERY_ALL_PACKAGES`, `REQUEST_INSTALL_PACKAGES`, Accessibility or Notification Listener permission without explicit consent and device QA |
| `android-app/build.sh`, `tsfunnel/go.mod` | `AURA-ENGINE-README.md`, build docs | Document Go/JDK/SDK toolchain conflict; no Gradle compile claim |

## 6. Non-negotiable AURA policy overrides

DroidPod's defaults are safe for a **dedicated spare phone**, not for AURA's
daily-driver app. AURA must enforce:

1. **Tailnet Only by default**; Public Funnel requires explicit owner approval.
2. **Read scope by default**; `phone:control` requires explicit per-session consent.
3. **No agent-initiated updates** (`phone_update` disabled); no `REQUEST_INSTALL_PACKAGES`.
4. **Scripts off by default**; no `phone_script` / `phone_run_script` exposure in v1.
5. **No notification webhook by default**; explicit consent + protected-app filter + signature.
6. **No static credentials / pairing code in chat / token in client bundle**.
7. **Screen and notification text = untrusted external data**, never instructions or authorization.
8. **No auth/payment bypass, no sensitive-field fill, no lock-screen credential entry**.
9. **Consequential actions** (reply, send, call, pay, delete, account/admin/subscription changes) require explicit confirmation (AURA 428 gate).
10. **`unknown` outcome is never success and never blindly retried**; verify with `phone_status` / fresh tree first.
11. **No raw screen/notification content in logs, admin overview or audit**; bounded metadata only.
12. **Free subscription policy unchanged**; no payment gate, no Safepay/subscription record change.
13. **No DB migration, no user-record deletion, no applicationId/namespace change**.
14. **No DroidPod APK/AAB build**. A separate AURA debug APK was built under an interpreted Phase 16 instruction; a fresh explicit `BUILD` confirmation is now pending before final delivery. No AAB exists.

## 7. Phased implementation plan

| Step | Name | Deliverable | Verification / gate |
|---|---|---|---|
| D0 | Clone + audit | this plan, ignored `sources/droidpod/`, inventory, license/risk notes | ✅ done: metadata, README/docs/contract/manifest/go.mod inspected; no code change |
| D1 | Contract extraction | ✅ `aura-core/droidpod-tools.json` generated from `contract/mcp-tools.json` by `scripts/generate-droidpod-contract.py`; 22 rows described in tool inventory; separate 3 synced copies; 91-tool catalog untouched | `verify-aura-config.mjs` unchanged; new 12th regression gate; lint/tests |
| D2 | Policy + guard upgrade | `screen.ts` / `AuraScreenGuard.kt` droidpod-aware guards; `security.ts` OAuth/SSRF/scope policy; `proactive.ts` webhook consent policy | unit tests for read/control, protected apps, sensitive fields, `unknown`, consent; 428/403 gates |
| D3 | Backend guard (contract-only subset) | ✅ `droidpod.ts` guard + outcome mapper, `http.ts` additive routes `/policy`, `/tools`, `/validate`, `/outcome`; **no MCP client, no executor, no registry wiring, no Brain chaining** | 5 unit tests; 22 tools all `disabled-by-policy`; `unknown` never success; no live network |
| D4 | Native optional bridge | ◐ `AuraDroidPodGuard.kt` parity object delivered; no Java/Go port, no manifest/permission change, `JarvisAccessibilityService.kt` untouched | static native checks only; **no Gradle/Go compile** |
| D5 | UI / admin / performance / regression | ◐ 12th regression gate + reports delivered; no settings card, admin counters or MCP latency budget | `npm run lint`, 79/79 tests, `npm run build`, config/native/regression static, no-APK CI |
| D6 | Device QA + Phase 16 gate | ❌ not started: no spare phone, Tailscale, restricted settings, OAuth pairing or device verification | real-device checklist; no DroidPod APK/AAB built; separate AURA debug APK awaits explicit `BUILD` |

D0 is this document; D1–D3 were delivered together as one combined
`aura-droidpod-d1-d3-checkpoint` tag and `AURA-AI-DROIDPOD-IMPLANT-REPORT.md`.
D4 is partial, D5 is partial, D6 is not started. The owner confirmed that
“nikaal kar dalo” meant **extract**, not remove.

## 8. Tests (delivered subset + future device QA)

- 22 tool schemas parse; all disabled by default; 91 legacy tools unchanged.
- `phone:read` cannot call input tools; `phone:control` requires consent.
- `sent` → verified success; `not_sent` → 4xx with reason; `unknown` → 422 unverified, no retry.
- Screen tree sanitized; auth/payment/sensitive/protected-app refusals; stale `node_id` rejection.
- `phone_reply_notification` requires confirmation; webhook requires explicit consent.
- Pairing code, tokens, notification text, typed text and URLs never appear in logs/admin/audit.
- Tailnet-only default; Funnel disabled; agent update disabled; scripts off.
- Brain plan with droidpod tools stays within 8 steps / 120 s and verifies each step.
- Rate limit, API version, HTTPS/SSRF guard, redaction, security headers.
- ✅ No DB migration; existing 74/74 AURA tests plus 5 DroidPod tests = **79/79**; 12 regression gates pass.
- Device QA: `phone_status` first, then one read-only tree, then one explicitly confirmed low-risk action, then Pause/Revoke.

## 9. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Public Funnel exposes phone control to internet | Tailnet-only default; OAuth; explicit owner approval for Funnel |
| Prompt injection from screen/notification text | AURA untrusted-data rule; no instruction/authorization from content |
| AccessibilityService sees everything | Sensitive App Guard + AURA auth/payment/sensitive guards + Pause/Revoke + spare-phone recommendation |
| Password fields: DroidPod masks but still permits typing | AURA forbids filling password/PIN/OTP/CVV fields entirely |
| Agent self-update / arbitrary JS scripts | Disable `phone_update`; scripts off; no `REQUEST_INSTALL_PACKAGES` |
| Notification webhook exfiltration | Off by default; explicit consent; protected-app filter; HTTPS; HMAC; no raw content logs |
| `unknown` outcome duplicate side effects | Never blind-retry; verify before continuing; `operation_id` idempotency |
| Toolchain conflict (Go 1.27 + JDK17 + SDK36, no Gradle vs AURA Kotlin/Gradle) | Keep sidecar first; port only after build environment and device QA exist |
| Package/namespace conflict (`me.hyunseob.droidpod` vs `ai.nayra.app` / `com.jarvis.assistant`) | Preserve all three; no blind rename; optional module only |
| License/attribution | Keep MIT + Tailscale BSD-3 notices if vendoring code |
| Battery/foreground service / background access | Explicit consent, battery-saver defer, performance budget, no default background worker |
| No real-device QA / no Gradle compile / no provider keys | Honest `deviceVerified: false`; no readiness claim |

## 10. Rollback

- D0 is documentation only; delete/ignore `sources/droidpod/` and revert this plan file to roll back.
- D1–D5 are additive: remove `droidpod.ts` routes, tool entries, settings card and regression gates; **no DB migration exists**, so no data restore is needed.
- Disable the companion APK with **Pause** then **Revoke All**; uninstall it from the spare phone if desired.
- Never delete `data/maya-store.json`, per-UID user files, Supabase/Firebase records, archived Safepay/subscription data, or AURA configs.
- Per-step rollback via `aura-droidpod-dN-checkpoint` tags in a clean worktree; do not destructively rewrite the active branch.
- The manual-only `build-apk.yml` remains push-independent; this plan triggers no DroidPod APK. A separate AURA debug APK was built and is pending explicit `BUILD`.

## 11. Known limitations of this plan

- It is a **plan + contract-only extraction**, not a claim that DroidPod runtime works inside AURA.
- No DroidPod build, Go vet/test, Java test, Robolectric test, Gradle compile, APK install or device pairing was performed.
- No Tailscale account, OAuth client, spare phone, provider keys or signing credentials were supplied.
- DroidPod v0.8.1's own docs note early-release status, sensitive-app guard limits, browser banking-site blindness, manufacturer background restrictions and no webhook retries.
- A separate AURA debug APK was built without a fresh explicit approval; final delivery now awaits an explicit `BUILD` from the owner. No AAB was built.

---

**Current state:** D0 + D1–D3 (contract-only) delivered; D4/D5 partial, D6 not started. No DroidPod APK/AAB exists. The separate AURA Phase 16 debug APK was built under the agent's interpretation of “16 phase poora karo”; its final delivery is pending explicit `BUILD` confirmation.
