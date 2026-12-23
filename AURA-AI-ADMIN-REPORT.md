# AURA AI — Phase 13: Admin panel & subscription policy report

**Free now, paid later.** No payment gate, no subscription-record migration, no
change to archived Safepay/plan rules. Existing `/api/admin/overview` remains
byte-for-byte behaviourally unchanged; AURA adds a separate, read-only
`/api/aura/admin/overview`.

---

## 1. Server-side verified admin access

- `requireAdmin()` from Phase 12 uses:
  - `AURA_OWNER_UIDS` (owner only),
  - `NAYRA_ADMIN_UIDS` / `NAYRA_ADMIN_EMAILS` (admin),
  - a **server-verified role** from the existing Supabase `admin_roles` table.
- `server.ts` now injects `resolveServerRole()` into the AURA context: a 5-second
  bounded Supabase lookup using the caller's bearer token. A client-supplied role
  header is never accepted.
- Denied admin/audit access is recorded in the bounded audit log.

## 2. Read-only aggregate (no raw records)

`buildAdminOverview()` exposes **only aggregates and redacted/hashed values**:

| Required admin view | Included |
|---|---|
| Users / UID / status | hashed UID list, count, `oneUidPerAccount`, aggregate-only note |
| Subscriptions | `policy: free`, `enforcePayment: false`, `activation: none`, archived rules preserved, `recordsModified: 0`, `paymentGateAdded: false` |
| Tool usage | registry stats (91 tools), verified AURA tool execution count, top 20 action counts |
| System health | Node version, uptime, production flag, API versions, limits, rate-limiter stats |
| Errors | error/denied counts + last 20 redacted details |
| AI usage | numeric `usage` counters + Brain plan stats; prompts/responses/keys never exposed |
| Security logs | count + last 20 redacted entries |
| Audit history | last 50 bounded entries with anonymized actors |
| Legacy preservation | existing admin endpoint, `data/maya-store.json`, per-UID files, archived subscription data |

`redactSecrets()` is applied to every audit detail that reaches the overview.

## 3. HTTP surface

| Method | Path | Access |
|---|---|---|
| GET | `/api/aura/admin/policy` | authenticated |
| GET | `/api/aura/admin/overview` | **admin/owner only, server-side verified** |

## 4. Subscription decision

User instruction: **"Abhe free jab ziayda log ajai tab paid"**.
`aura-core/aura-config.json` keeps `policy: free`, `enforcePayment: false`,
`activation: none`, `preserveSafepay: true`, `archivedPlanRulesPreserved: true`.
The AURA admin overview *reports* this policy; it does not activate, block,
migrate, price, invoice or delete anything.

## 5. Database / data-loss statement

**No migration, no deletion, no replacement.** Zero subscription, user, UID,
memory, task, invoice or Safepay records were written. The new endpoint only
reads an in-memory store proxy and the bounded in-memory audit ring.

## 6. Verification

| Check | Result |
|---|---|
| `npm run lint` | ✅ |
| `npm test` | ✅ **69/69** (2 new admin tests) |
| `npm run build` | ✅ |
| Non-admin denial (403), owner via `resolveServerRole` (200) | ✅ |
| No raw UID / prompt / token in overview, redaction applied | ✅ |
| Free policy, no payment gate, zero record modifications | ✅ |
| Existing `/api/admin/overview` preserved | ✅ |
| Real Supabase `admin_roles` query with production credentials | ❌ not tested (no credentials supplied) |
| Admin UI page in the PWA | ❌ not added (read-only API only) |

## 7. Known limitations

- Admin/overview data is process-local; a multi-instance deployment needs a shared audit/usage store.
- The UI admin panel was not modified or rebuilt; this phase adds a verified API, not a new UI.
- Role lookup depends on the existing Supabase configuration; without it, only server environment allowlists apply.
