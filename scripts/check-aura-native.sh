#!/usr/bin/env bash
# Static checks for the preserved native engine. These do NOT compile Kotlin;
# they catch structural mistakes that would break a later Gradle build.
set -euo pipefail
cd "$(dirname "$0")/.."

python3 - <<'PY'
import glob, pathlib, re, sys, xml.etree.ElementTree as ET
errors = []

# 1. All Android XML must be well-formed.
for f in glob.glob('aura-engine/app/src/main/**/*.xml', recursive=True) + glob.glob('android/app/src/main/**/*.xml', recursive=True):
    try:
        ET.parse(f)
    except Exception as exc:
        errors.append(f'XML parse error in {f}: {exc}')

# 2. Kotlin files added by the AURA upgrade must have balanced delimiters and a package line.
for f in sorted(glob.glob('aura-engine/app/src/main/java/com/jarvis/assistant/aura/*.kt')):
    s = pathlib.Path(f).read_text()
    for open_ch, close_ch in [('(', ')'), ('{', '}'), ('[', ']')]:
        if s.count(open_ch) != s.count(close_ch):
            errors.append(f'{f}: unbalanced {open_ch}{close_ch}: {s.count(open_ch)} vs {s.count(close_ch)}')
    if not s.lstrip().startswith('package com.jarvis.assistant.aura'):
        errors.append(f'{f}: missing expected package declaration')
    if 'TODO' in s or 'NotImplementedError' in s:
        errors.append(f'{f}: contains placeholder implementation')

# 3. Native manifest must declare every new AURA class it references.
manifest = pathlib.Path('aura-engine/app/src/main/AndroidManifest.xml').read_text()
web_activity = pathlib.Path('aura-engine/app/src/main/java/com/jarvis/assistant/aura/AuraWebActivity.kt')
if web_activity.exists() and 'AuraWebActivity' not in manifest:
    errors.append('AuraWebActivity is not declared in the engine manifest')

# 4. The engine manifest must not change its preserved package identity.
ns = pathlib.Path('aura-engine/app/build.gradle.kts').read_text()
if 'namespace = "com.jarvis.assistant"' not in ns:
    errors.append('engine namespace was changed (must stay com.jarvis.assistant)')

if errors:
    print('Native static checks FAILED:')
    for e in errors:
        print(' - ' + e)
    sys.exit(1)
print('Native static checks OK: XML well-formed, AURA Kotlin balanced, namespace preserved')
PY

# 5. Shared config sync.
node scripts/verify-aura-config.mjs

# 6. Large model asset must be restorable, not committed.
if [[ -f aura-engine/app/src/main/assets/model-spk/final.ext.raw ]]; then
  echo 'NOTE: Vosk model present locally (gitignored / restore script output).'
fi
