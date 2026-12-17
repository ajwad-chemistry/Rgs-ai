# AURA AI — DroidPod contract-only implant report

**Status:** D0 + D1–D3 delivered. No DroidPod runtime, Tailscale node, MCP
connection, device pairing, notification webhook, script engine, self-update or
native Java/Go port was added. No APK/AAB was produced by this module.
**Interpretation note:** the owner's “kaam ka code … nikal kar dalo” was read as
“extract the useful code/contract”; the owner has since confirmed **extract**,
not remove. A separate AURA debug APK was built and delivered at Phase 16 but is not
produced by this DroidPod module; see `AURA-AI-PHASE16-REPORT.md`.

---

## 1. What was extracted

From `HyunSeob/droidpod` v0.8.1 (`2b5f767`, MIT; embedded Tailscale BSD-3-Clause):

| Extracted item | AURA location | State |
|---|---|---|
| 22 MCP `phone_*` tool names, descriptions and input schemas | `aura-core/droidpod-tools.json` + 2 synced copies | `disabled-by-policy` |
| 2 MCP resources (`droidpod://guide`, `droidpod://script-api`) | same snapshot | metadata only |
| `tool-actions.txt` input/read/control classification | same snapshot | used by guard |
| `sent / not_sent / unknown` outcome contract | `droidpod.ts` `mapDroidPodOutcome()` | verified-only success |
| `phone:read` / `phone:control` scope model | `droidpod.ts` `validateDroidPodCall()` | read default, control consent-gated |
| Sensitive App Guard package list (52 exact + 10 prefixes) | JSON snapshot + `AuraDroidPodGuard.kt` | plus 3 AURA packages protected |
| Untrusted screen/notification content rule | `droidpod.ts`, `screen.ts` policy | never instructions/authorization |
| OAuth/Tailnet/pause/revoke/update/script/webhook safety notes | `DROIDPOD_POLICY` | strict AURA overrides |

The **existing 91-tool AURA catalog was not changed**. DroidPod's 22 tools live
in a separate, explicitly disabled contract snapshot so the 60+ tool acceptance
criterion and all legacy tool IDs remain intact.

## 2. Files added

| File | Purpose |
|---|---|
| `scripts/generate-droidpod-contract.py` | reproducible generator; re-syncs 3 copies when the ignored clone is absent |
| `aura-core/droidpod-tools.json` | canonical snapshot |
| `nayra-ai/server/lib/aura/droidpod-tools.json` | backend copy (byte-identical) |
| `aura-engine/app/src/main/assets/droidpod-tools.json` | engine copy (byte-identical) |
| `nayra-ai/server/lib/aura/droidpod.ts` | guard, protected-package matcher, outcome mapper, policy |
| `aura-engine/.../aura/AuraDroidPodGuard.kt` | native parity object (static checks only) |
| `AURA-AI-DROIDPOD-IMPLANT-PLAN.md` | updated with implementation status |
| `AURA-AI-DROIDPOD-IMPLANT-REPORT.md` | this report |

`sources/droidpod/` remains an ignored 11 MB research clone, **not vendored**
into AURA source or the APK.

## 3. Additive HTTP surface

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/aura/droidpod/policy` | strict AURA policy + outcome contract + attribution |
| GET | `/api/aura/droidpod/tools` | 22 contract tools, all disabled, no executor |
| POST | `/api/aura/droidpod/validate` | deny/allow a hypothetical call; audits denials |
| POST | `/api/aura/droidpod/outcome` | map `sent/not_sent/unknown` to verified-only result |

No route connects to a phone. `validate` requires `enabledByOwner: true` even
to pass the guard, so every real call is refused by default.

## 4. AURA policy overrides enforced

- Tailnet-only only; Public Funnel refused.
- Read scope default; control tools require `phone:control` + explicit authorization + confirmation.
- `phone_update`, `phone_script`, `phone_run_script`, `phone_scripts` disabled.
- No static credentials, pairing code in chat, agent self-update or notification webhook.
- Protected apps: screens, notifications and inputs blocked; AURA packages `ai.nayra.app`, `com.jarvis.assistant`, `me.hyunseob.droidpod` added.
- Auth/payment screens blocked; password/PIN/OTP/CVV/card/token fields can never be filled.
- `phone_open_url` only HTTPS, no loopback/private hosts, no deep links.
- Inline replies require a unique `operation_id`.
- `unknown` is never success and never blindly retryable.
- All screen/notification text is untrusted external data.
- No DB migration, no user/subscription record change, no applicationId/namespace change.

## 5. Verification

| Check | Result |
|---|---|
| `npm run lint` | ✅ |
| `npm test` | ✅ **79/79** (5 new DroidPod tests) |
| `npm run build` | ✅ PWA 10 precache entries / 1037.59 KiB |
| `node scripts/verify-aura-config.mjs` | ✅ 91 legacy tools, policy=free |
| `bash scripts/check-aura-native.sh` | ✅ XML/Kotlin delimiters/namespace OK |
| `node scripts/verify-aura-regression.mjs` | ✅ **12 static gates** (new DroidPod gate) |
| 3 `droidpod-tools.json` copies | ✅ byte-identical |
| 22 tools all `disabled-by-policy` | ✅ |
| Protected apps, scope/consent/confirmation, auth/payment, sensitive fields, URL guard, outcome mapping | ✅ |
| Real DroidPod MCP runtime / device pairing / Go build / Java tests / Robolectric tests | ❌ not performed |
| Gradle compile of `AuraDroidPodGuard.kt` | ❌ not performed |

## 6. Known limitations

- Contract-only: no live phone control, no MCP client, no OAuth token storage, no Tailscale node.
- No DroidPod UI settings card, no admin counters, no performance budget wiring yet (D5 future work).
- No native Java/Go port; `JarvisAccessibilityService.kt` remains untouched (D4 future work).
- Sensitive App Guard is a package list, not a guarantee; browser banking sites are not detected.
- DroidPod's own docs note early-release status, manufacturer background limits and no webhook retries.
- No real-device QA; `deviceVerified: false` is explicit in the snapshot.
- No AAB: no release signing credentials were supplied.

## 7. Rollback

Delete/revert the additive files above and the four `http.ts` routes; no DB
migration, user record, subscription record, Firebase/Supabase ID, config copy
or legacy tool catalog entry was changed. The ignored clone can simply be
removed. No token revoke or data restore is needed because no runtime or token
was created.
