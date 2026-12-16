#!/usr/bin/env python3
"""Generate AURA-AI-TOOL-INVENTORY.md from the source-derived tool catalog."""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
catalog = json.loads((ROOT / 'aura-core/tool-catalog.json').read_text())
tools = catalog['tools']

lines = [
    '# AURA AI — Phase 6: 60+ tool inventory & verification matrix',
    '',
    f"**Total audited tool IDs: {catalog['total']}** · "
    f"Active backend: **{catalog['activeBackend']}** · "
    f"Native archived (preserved): **{catalog['nativeArchived']}** · "
    f"Disabled by policy: **{catalog['disabledByPolicy']}**",
    '',
    '> Source-derived audit, not a claim of working executors. Every ID below was',
    '> found in a real source file. `native-archived` tools are preserved in',
    '> `aura-engine/` but are **not compiled into or verified in the active APK**;',
    '> the registry refuses to execute them. `disabled-by-policy` tools are',
    '> deliberately blocked by the existing social/call safety guard.',
    '',
    '| Status | Meaning | Can execute? |',
    '|---|---|---|',
    '| `active-backend` | Declared in `nayra-ai/server/lib/toolsAndWeb.ts`, routed through the existing `executeUnifiedTool()` dispatcher | Yes, via central registry with validation/timeout/retry/verification |',
    '| `native-archived` | Present in preserved JARVIS v1.8.8 Kotlin source | **No** — returns an explicit "not integrated or verified" error |',
    '| `disabled-by-policy` | Social / calling actions blocked by `isRemovedSocialOrCallLink()` / `REMOVED_SOCIAL_ACTIONS` | **No** — explicit denial, audit-logged |',
    '',
    '## Registry guarantees',
    '',
    '- Central `AuraToolRegistry` with `validate()` before any side effect.',
    '- Input validation (plain object, 64 KB cap), `AbortSignal` cancellation, per-call timeout (default 15 s).',
    '- Bounded retries only when the executor explicitly marks `retryable`.',
    '- Idempotency keys suppress duplicate side effects (bounded cache of 500).',
    '- **Never report success on failure**: only `{ok:true}` from a verified executor completes a tool.',
    '- Append-only audit log per call (anonymized actor, outcome, reason).',
    '- Consequential tools require `confirmed: true` (financial, deletion, comms, account/admin actions).',
    '- External content (screen text, OCR, notifications, web) is always untrusted.',
    '',
    '## Full inventory',
    '',
    '| # | Tool ID | Category | Source | Status | Permissions | Risk | Confirm | Verification |',
    '|---:|---|---|---|---|---|---|---|---|',
]
for i, t in enumerate(tools, 1):
    source = t['source'].replace('aura-engine/app/src/main/java/com/jarvis/assistant/', '…/')
    lines.append(
        f"| {i} | `{t['id']}` | {t['category']} | `{source}` | `{t['status']}` | "
        f"{', '.join(t['permissions']) or '—'} | {t['security']['risk']} | "
        f"{'yes' if t['security']['requiresConfirmation'] else 'no'} | {t['verification']} |"
    )

lines += [
    '',
    '## Individual verification status',
    '',
    f"- **{catalog['activeBackend']} active tools**: executor wired to the existing dispatcher; registry contract unit-tested (success, failure, timeout, cancellation, retry, idempotency, confirmation). Individual live provider/tool behaviour still depends on configuration and was not exercised end-to-end here.",
    f"- **{catalog['nativeArchived']} native tools**: static source audit only. No Gradle build, no device test, no claim of functionality.",
    f"- **{catalog['disabledByPolicy']} disabled tools**: verified blocked by the registry and by the existing link guard.",
    '',
    '## Tool count vs documentation claim',
    '',
    "JARVIS `CHANGES.md` claims **100 autonomous tools**. This audit found "
    f"**{catalog['total']} distinct source-derived tool IDs** (14 are individually "
    'documented in `CHANGES.md`). The remaining claimed tool names were not '
    'recoverable as distinct identifiers from the source, so they are not '
    'invented here. No tool was removed or renamed.',
    '',
    '## Regenerate',
    '',
    '```bash',
    'python3 scripts/generate-tool-catalog.py',
    'python3 scripts/generate-tool-inventory.py',
    'node scripts/verify-aura-config.mjs',
    '```',
    '',
]
(ROOT / 'AURA-AI-TOOL-INVENTORY.md').write_text('\n'.join(lines))
print(f"wrote AURA-AI-TOOL-INVENTORY.md with {len(tools)} rows")
