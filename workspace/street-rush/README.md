# STREET RUSH 2.0

Own the road. Rule the race. An original arcade street racer for **desktop and Android browsers** — React + TypeScript + Babylon.js (WebGL2).

## Run it

```bash
npm install        # dependencies
npm run dev        # dev server (desktop + mobile preview)
npm run build      # production build → dist/ (code-split, page-speed optimised)
npm run build:single   # single-file offline build → ../street-rush-play.html
npm test           # typecheck + 88 Node tests (physics, economy, input, save, systems)
```

Deployed playable build: **https://street-rush-mu.vercel.app** (production target).

## Feature map (all real, none mocked)

**Modes & progression** — 12 career missions, endless, traffic rush, drift, time trial; credits economy (all earnable via gameplay); server-validated redeem codes (Supabase edge function, once-per-device, rate-limited). Code `112233` seeded for the owner.

**Cars & garage** — 25 selectable cars: 7 hand-built procedural bodies + 18 licensed GLB models (see `public/models/CREDITS.md` + `ASSET_LICENSES.md`). Paint customization, wheel spin/steer sync, premium cockpit steering wheel + RPM shift lights, HUD wheel widget. Engine / tires / nitro / suspension / armor upgrades through one central stats calculator, persisted in save v2.

**Graphics (5 presets: Low → Medium → High → Ultra → Extreme)** — ACES tone mapping, vignette, bloom, FXAA + hardware MSAA, speed-blur, chromatic aberration on boost, SSAO2 ambient occlusion (Ultra+), screen-space reflections (Extreme), 4-tier shadow maps, cinematic grade, dynamic weather (monsoon rain, fog, night lighting with headlights), day/night cycle. Quality auto-detects the device; every tier is GPU-scalable, and adaptive resolution drops render scale under load.

**Driving** — dt-independent arcade physics with drift chains, nitro economy (drift/near-miss/takedown/slipstream refills), crest airtime, brake-fade and downforce, traffic AI, rival racers, takedowns. **Cinematic replay** of the last race from the results screen. Heavy, controllable steering on keyboard, analog wheel and touch (rotary wheel or steer pad).

**Audio** — original procedural engine/siren/skid/rain synthesis plus a 23-track streaming soundtrack (the owner's own files served from their Dropbox share links) with race auto-ducking, and a procedural synth fallback. No copyrighted audio ships in the repo.

**Phone/PWA** — installable manifest + SR app icons (512/192/180), fullscreen button with landscape lock attempt, portrait-rotate guidance, safe-area aware HUD, touch-optimised traffic density and adaptive quality.

## City engine (EXTREME CITY UPGRADE)

`src/game/city/` — an original procedural architecture engine, 100% generated code/geometry (zero third-party city assets, zero ripped content):

- **200 unique building designs** (`library.ts`) across 10 categories (35 skyscrapers, 35 residential, 30 commercial, 20 industrial, 15 hotels, 15 shopping, 20 roadside, 15 landmarks, 10 parking, 5 service) — every design has its own silhouette (11 types: slab/tower/stepped/tapered/twisted/twin/L/U/cylindrical/wedge/angular), massing, facade, roof structure (10 types incl. helipads, spires, roof gardens, barrel arches), entrance treatment and LED accent. Test-enforced uniqueness of every massing tuple.
- **10 original districts** (`districts.ts`) tiling the 18.22 km ring — Metropolis Central, Entertainment, Financial, Commercial, Coastal, Luxury, High-Density Residential, Future City, Airport, Old City — while the existing industrial/bridge/mountain builders stay untouched.
- **Emit-side LOD** (`builder.ts`): LOD0 full detail (entrances, window bands, LED strips, roof structures) → LOD1 massing → LOD2 skyline silhouette; quality tiers gate detail.
- **PBR material reuse**: facades map onto the existing procedural facade-texture system (glassBlue/glassGold/office/brick/cream) — zero material duplication.
- **Collision & destruction** (`colliders.ts`, `props.ts`): spatial-hash static registry; deterministic breakable cones/barriers/signs on the drivable shoulder (thin-instanced, 1 draw call per kind) that smash with sparks, sound and screen shake when you run wide.
- Deterministic seeds: the same city regenerates identically every load.

## Architecture notes

- `src/game/` — engine (Babylon scene in `game.ts`, physics in `vehicle.ts`, track in `geo`/`track`), systems (`traffic`, `pedestrians`, `weather`, `effects`, `audio`, `music`, `replay`, `redeem`), data (`config`, `save`, `economy`, `upgrades`, `glbCatalog`).
- `src/ui/` — React surfaces (`App`, `Hud`, `Panels`, `Touch`, `cosmos` starfield backdrop).
- Heavy GLB loader is a lazy chunk; models load on demand only.
- Tests run headless with Node's built-in runner (`node --test`).

## Known limitations (honest)

1. Sketchfab/CGTrader/Fab/Poly Haven/Freesound/Pixabay are unreachable from the build sandbox — external assets were therefore sourced from licence-verified GitHub mirrors (CC0/MIT) only. HDRI environment maps are not integrated yet (needs `.env` cube pre-processing); reflections use SSAO+SSR and procedural env lighting instead.
2. Replay is kinematic (records the player vehicle; traffic/competitors stay frozen during playback).
3. No GPU in the build sandbox: visual output was verified by construction + 88 headless tests, not screenshots. Physics/economy/input behaviour is simulation-tested.
4. Ultra/Extreme tiers need WebGL2; older phones auto-fall to Low/Medium.
5. Asphalt rip assets are never used; all models/audio/UI are original or licence-cleared.
