#!/usr/bin/env bash
# Restore the single large Vosk model asset excluded from git.
# The tracked ZIP is the authoritative source; no download is needed.
set -euo pipefail
cd "$(dirname "$0")/.."
ZIP="JARVIS-v1.8.8-65Upgrades-JarvisOS-Ultimate-Edition (1).zip"
TARGET="aura-engine/app/src/main/assets/model-spk/final.ext.raw"
if [[ -f "$TARGET" ]]; then
  echo "Already present: $TARGET"
  exit 0
fi
if [[ ! -f "$ZIP" ]]; then
  echo "Missing archive: $ZIP" >&2
  exit 1
fi
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
unzip -q "$ZIP" 'JARVIS-v1.8.8/app/src/main/assets/model-spk/final.ext.raw' -d "$TMP"
mkdir -p "$(dirname "$TARGET")"
cp "$TMP/JARVIS-v1.8.8/app/src/main/assets/model-spk/final.ext.raw" "$TARGET"
echo "Restored $(wc -c < "$TARGET") bytes -> $TARGET"
sha256sum "$TARGET"
