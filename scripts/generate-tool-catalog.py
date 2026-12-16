#!/usr/bin/env python3
"""Phase 6: build the AURA AI 60+ tool catalog from the PRESERVED sources.

Reads tool ids from:
  - aura-engine/.../util/PromptGenerator.kt  (documented tool calls)
  - aura-engine/.../**/*.kt                 (tool-id string literals)
  - aura-engine/CHANGES.md                 (documented upgrade tool ids)
  - nayra-ai/server/lib/toolsAndWeb.ts     (active backend declarations)

It never invents a tool: every entry carries the source file where its id was
found. Output is deterministic and written to aura-core/tool-catalog.json.
"""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ENGINE = ROOT / 'aura-engine/app/src/main/java/com/jarvis/assistant'
BACKEND = ROOT / 'nayra-ai/server/lib/toolsAndWeb.ts'

# Strings that look like tool ids but are parameters / status keys / UI labels.
DENY = {
    'call_ended', 'call_type', 'query_or_text', 'query_type', 'scan_result',
    'search_depth', 'search_go_btn', 'search_box_text', 'send_btn', 'send_button',
    'set_button', 'set_url', 'set_pin', 'save_button', 'search_button',
    'weather_code', 'weather_aqi', 'scan_and_rank', 'save_profile', 'open_channel',
    'scan_receipt', 'scan_receipt_screen', 'get_logs', 'get_clipboard',
    'read_clipboard', 'set_clipboard', 'send_file_on_whatsapp', 'set_mission_alarm',
    'scan_payment_screen', 'search_clips', 'search_youtube', 'analyze_youtube_video',
    'execute_notification_action', 'execute_voice_coop_combo', 'query_type',
    'smart_call_commander', 'map_game_hud_controls', 'imitation_playstyle_cloner',
    'generate_post_match_analytics', 'offline_chess_grandmaster', 'save_report',
    'scan_qr_or_barcode', 'set_alarm_or_timer', 'get_prayer_times',
}

def discover():
    sources = {}
    prompt = (ENGINE / 'util/PromptGenerator.kt').read_text()
    for name in re.findall(r'`([a-z][a-z0-9_]{4,})\(', prompt):
        sources.setdefault(name, set()).add('aura-engine/app/src/main/java/com/jarvis/assistant/util/PromptGenerator.kt')
    for f in ENGINE.rglob('*.kt'):
        rel = str(f.relative_to(ROOT))
        for name in re.findall(
            r'"((?:control|run|manage|query|scan|execute|build|call|get|set|open|send|read|save|search|analyze|smart|currency|weather)_[a-z0-9_]+)"',
            f.read_text(errors='ignore'),
        ):
            sources.setdefault(name, set()).add(rel)
    changes = (ROOT / 'aura-engine/CHANGES.md').read_text()
    for name in re.findall(r'`([a-z][a-z0-9_]{6,})`', changes):
        sources.setdefault(name, set()).add('aura-engine/CHANGES.md')
    for name in re.findall(r"name: '([a-z_]+)'", BACKEND.read_text()):
        sources.setdefault(name, set()).add('nayra-ai/server/lib/toolsAndWeb.ts')
    return sources


def category_of(tool_id):
    rules = [
        (('camera', 'vision', 'screenshot', 'ocr', 'qr', 'receipt', 'document', 'youtube_video'), 'Vision & OCR'),
        (('gaming', 'esports', 'game', 'clutch', 'afk', 'pixel_reflex', 'chess', 'coop', 'hud', 'playstyle'), 'Gaming'),
        (('memory', 'knowledge_graph', 'vault', 'notetaker', 'learned_skills', 'visual_object'), 'Memory & Knowledge'),
        (('whatsapp', 'sms', 'call_contact', 'send_direct', 'incoming_call', 'message'), 'Communication'),
        (('weather', 'prayer', 'namaz', 'alarm', 'pomodoro', 'routine', 'scheduled', 'reminder'), 'Schedule & Reminders'),
        (('security', 'scam', 'phishing', 'antitheft', 'guard', 'api_key', 'rank_api', 'privacy'), 'Security'),
        (('expense', 'finance', 'currency', 'crypto', 'emi', 'math', 'payment', 'budget'), 'Finance & Math'),
        (('accessibility', 'click_ui', 'scroll_screen', 'inspect_screen', 'press_key', 'type_text', 'ui_element', 'screen_mode', 'live_screen'), 'Screen Intelligence'),
        (('voice', 'interpreter', 'speech', 'listen', 'speak', 'tts', 'wake'), 'Voice & Audio'),
        (('app', 'open_', 'website', 'url', 'webpage', 'chrome', 'search', 'deep_read', 'research', 'web_search'), 'Web & Apps'),
        (('apk', 'code_zip', 'github', 'pc_bridge', 'wifi_file', 'duplicate', 'storage', 'network_system', 'xray'), 'Developer & Device'),
        (('brightness', 'volume', 'flashlight', 'system_modes', 'bluetooth', 'media', 'battery', 'diagnostics', 'reels'), 'Device Control'),
    ]
    for keys, cat in rules:
        if any(k in tool_id for k in keys):
            return cat
    return 'General Automation'


def permissions_of(tool_id, cat):
    perms = ['INTERNET']
    if cat in ('Voice & Audio',): perms.append('RECORD_AUDIO')
    if cat == 'Vision & OCR': perms.append('CAMERA')
    if cat == 'Screen Intelligence': perms.append('BIND_ACCESSIBILITY_SERVICE')
    if cat == 'Communication': perms.extend(['READ_CONTACTS', 'SEND_SMS', 'CALL_PHONE'])
    if 'notification' in tool_id or 'reels' in tool_id: perms.append('BIND_NOTIFICATION_LISTENER_SERVICE')
    if 'wifi_file' in tool_id or 'storage' in tool_id or 'duplicate' in tool_id: perms.append('READ_MEDIA_IMAGES')
    if 'overlay' in tool_id or 'screen' in tool_id: perms.append('SYSTEM_ALERT_WINDOW')
    if 'apk' in tool_id or 'github' in tool_id: perms.append('QUERY_ALL_PACKAGES')
    return sorted(set(perms))


CONSEQUENTIAL = ('payment', 'expense', 'sms', 'whatsapp', 'call', 'delete', 'clean_confirmed', 'autofill', 'apk', 'github', 'pc_bridge', 'wifi_file', 'clone_app')


def build():
    sources = discover()
    ids = sorted(t for t in sources if re.fullmatch(r'[a-z][a-z0-9_]{4,60}', t) and t not in DENY)
    backend_ids = set(re.findall(r"name: '([a-z_]+)'", BACKEND.read_text()))
    disabled_ids = {
        'search_and_play_youtube', 'search_youtube', 'youtube_accessibility_action',
        'send_whatsapp_message', 'whatsapp_call', 'call_contact', 'call_number', 'whatsapp_message',
    }
    tools = []
    for tool_id in ids:
        src = sorted(sources[tool_id])
        cat = category_of(tool_id)
        if tool_id in backend_ids:
            status = 'active-backend'
            source = 'nayra-ai/server/lib/toolsAndWeb.ts'
            executor = 'Express unified tool dispatcher'
            verification = 'unit-tested via registry contract'
        elif tool_id in disabled_ids:
            status = 'disabled-by-policy'
            source = src[0]
            executor = 'none (social/call actions blocked)'
            verification = 'blocked by isRemovedSocialOrCallLink'
        else:
            status = 'native-archived'
            source = src[0]
            executor = 'JARVIS engine (preserved, not wired into active APK)'
            verification = 'static source audit only; NOT executed or device-tested'
        requires_confirmation = any(k in tool_id for k in CONSEQUENTIAL)
        tools.append({
            'id': tool_id,
            'function': tool_id.replace('_', ' ').capitalize(),
            'category': cat,
            'source': source,
            'sourceOccurrences': len(src),
            'status': status,
            'executor': executor,
            'dependencies': ['aura-engine (JARVIS v1.8.8)'] if status != 'active-backend' else ['nayra-ai Express backend'],
            'permissions': permissions_of(tool_id, cat),
            'inputSchema': {
                'type': 'object',
                'properties': {},
                'additionalProperties': True,
                'note': 'Exact arguments are defined in the source file listed above; validated at execution time.',
            },
            'outputSchema': {
                'type': 'object',
                'properties': {'ok': {'type': 'boolean'}, 'result': {}, 'error': {'type': 'string'}},
                'required': ['ok'],
            },
            'errorHandling': 'Structured error result; timeout, cancellation and bounded retry; never report success on failure.',
            'security': {
                'externalContent': 'untrusted',
                'requiresConfirmation': requires_confirmation,
                'risk': 'high' if requires_confirmation else ('medium' if 'BIND_ACCESSIBILITY_SERVICE' in permissions_of(tool_id, cat) else 'low'),
                'notes': 'Server-side authorization only; no admin privilege from prompt/memory/screen.',
            },
            'verification': verification,
        })
    return {
        'schemaVersion': 1,
        'generatedBy': 'scripts/generate-tool-catalog.py',
        'claim': 'JARVIS v1.8.8 CHANGES.md claims 100 autonomous tools; this catalog is a source-derived audit, not a proof of working executors.',
        'total': len(tools),
        'activeBackend': sum(1 for t in tools if t['status'] == 'active-backend'),
        'nativeArchived': sum(1 for t in tools if t['status'] == 'native-archived'),
        'disabledByPolicy': sum(1 for t in tools if t['status'] == 'disabled-by-policy'),
        'tools': tools,
    }


def main():
    catalog = build()
    if catalog['total'] < 60:
        raise SystemExit(f"Only {catalog['total']} tools found; expected >= 60")
    payload = json.dumps(catalog, indent=2, ensure_ascii=False) + '\n'
    for rel in (
        'aura-core/tool-catalog.json',
        'nayra-ai/server/lib/aura/tool-catalog.json',
        'aura-engine/app/src/main/assets/tool-catalog.json',
    ):
        (ROOT / rel).write_text(payload)
    print(f"catalog: {catalog['total']} tools "
          f"(active={catalog['activeBackend']}, native={catalog['nativeArchived']}, "
          f"disabled={catalog['disabledByPolicy']})")


if __name__ == '__main__':
    main()
