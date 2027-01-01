# Phase 2 — Setup & Blender Verification Report

## Installed / configured (minimal approved path)

| Component | Version | Source / location |
|---|---|---|
| Blender runtime (`bpy`) | 5.0.1 (Blender 5.0) | PyPI `bpy==5.0.1`; `blender` CLI shim at `~/.local/bin/blender` |
| FFmpeg | n9.0.2 | PyPI `imageio-ffmpeg`; symlink `~/.local/bin/ffmpeg` |
| Python libs | numpy 1.26.4, scipy 1.17.1, requests, Pillow, cython, zstandard | PyPI |
| Claude Code CLI | 2.1.358 | npm `@anthropic-ai/claude-code` (global) |
| `claude-blender-skills` | 3 skills (`blender-film`, `blender-forest`, `blender-car-film`) | `~/.claude/skills/` (cloned from GitHub) |
| `forge-mcp` config | `https://forgegui.com/mcp` (HTTP) | `~/.claude.json` — **registered but UNREACHABLE / unverified** |

### Sandbox-only compatibility note
This Linux sandbox has no GPU and lacked 7 X11/GL shared libraries needed by the `bpy` runtime (`libGL.so.1`, `libICE.so.6`, `libSM.so.6`, `libXfixes.so.3`, `libXi.so.6`, `libXrender.so.1`, `libxkbcommon.so.0`), and its package manager has no network access. Local headless compatibility stubs were generated in `~/.local/lib/blender-compat/` and are auto-loaded by the `blender` shim. **This workaround is sandbox-only and must NOT be used on your Windows PC** — there, install the official Blender 5.2 MSI/zip from blender.org instead.

### Skills live bridge
`claude-blender-skills` uses `tools/bridge.py` inside an open Blender GUI on `127.0.0.1:9876`. In this headless sandbox that GUI bridge is not used; the skills' headless `blender -b --python ...` scripts are supported by the shim. On Windows, follow the skill README to run the bridge from Blender's Scripting tab.

## Test scene & render
- Script: `blender-test/test_scene.py` — procedural car (body, cabin glass, wheels/rims, headlights, taillights, spoiler), wet asphalt road with lane markings and puddle, streetlamp + neon fill, 5 lights, 32 mm camera with subtle DoF.
- Output: `blender-test/street-rush-blender-test.png` (960×540 PNG, Cycles CPU, 24 samples + OpenImageDenoise, AgX).
- Result: rendered successfully in **20.2 s** on 2 vCPU with no GPU; zero errors (only Blender 6.0 deprecation warnings + CUEW GPU warning).

## forge-mcp status
`claude mcp list` confirms the entry exists, but connecting fails with `ECONNRESET` because `forgegui.com` is outside this sandbox's allowed outbound hosts. Cannot be verified or called here.

## Still needed from you
1. Windows GPU model / VRAM / driver output from Phase 1 (PowerShell commands in the Phase 1 report).
2. How to supply the Street Rush game package for Phase 3: `dropbox.com` is blocked in this sandbox, and `forge-mcp` is unreachable. Place the extracted project in the workspace or provide another accessible source.
