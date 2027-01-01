# ASSET LICENSES — STREET RUSH 2.0

Every third-party asset in this project, with licence, creator and source. No assets ripped from commercial games (Asphalt, Forza, etc.) are used anywhere.

## 3D car models

| Asset | File(s) | Licence | Creator | Source / verified |
|---|---|---|---|---|
| Lamborghini Aventador | `public/models/cars/aventador.glb` (Draco) | MIT | moizahmad418 | github.com/moizahmad418/aventador-3d-configurator (vendored; licence verified 2026-12-31) |
| Bluehour GT | `public/models/cars/bluehour.glb` | CC0-1.0 | zuujis-cc0 | github.com/zuujis-cc0/free-game-assets-cars (vendored; full CC0 legal code in repo `LICENSE`, verified 2027-01-02) |
| Broadside V8 | `public/models/cars/broadside.glb` | CC0-1.0 | zuujis-cc0 | same repo |
| Longnote Classic | `public/models/cars/longnote.glb` | CC0-1.0 | zuujis-cc0 | same repo |
| Quickstep RS | `public/models/cars/quickstep.glb` | CC0-1.0 | zuujis-cc0 | same repo |
| Skipjack Drift | `public/models/cars/skipjack.glb` | CC0-1.0 | zuujis-cc0 | same repo |
| Windshift LMP | `public/models/cars/windshift.glb` | CC0-1.0 | zuujis-cc0 | same repo |
| BMW X5 (12-part) | runtime stream | CC-BY-4.0 | bmwcarit | github.com/bmwcarit/digital-car-3d (runtime URL; attribution required — recorded here) |
| BMW M4 Competition / GT3 RS / 458 / R35 | runtime stream | CC0-1.0 | mintdotgg | mintdotgg free-3d-models catalogue (mint.gg download endpoints) |
| 90s Supercar / 80s Wedge / 60s Italian | runtime stream | CC0-1.0 | mintdotgg | same catalogue |

Excluded on licence grounds (recorded in `public/models/CREDITS.md`): mcfletch/blender-vehicles (GPL-3.0), nightforgeio/veloce + coopercodes/bmwGLB + alexprut/bugatti (no licence).

## Audio

- **All engine / siren / skid / rain / UI / countdown sounds and the three synth tracks (BAZAAR NIGHTS, NEON RING, MONSOON DRIVE): original, procedurally synthesized in `src/game/audio.ts` — no third-party audio ships in this repository.**
- The 23-song soundtrack streams at runtime from the game owner's own Dropbox share links (owner-provided files; not redistributed in this repo). Freesound/Pixabay were evaluated but unreachable from the build sandbox, and the original synth removed the need.

## City architecture engine

- All 200 buildings, 10 districts, districts' props and the breakable roadside set are **procedurally generated original geometry** in `src/game/city/` — no third-party city/building assets, no marketplace downloads, nothing ripped from any game. The requested marketplace sources (Sketchfab/CGTrader/Fab/Quaternius/Kenney/Poly Haven/ambientCG/CGBookcase) remain unreachable from the build sandbox; per the project rule "if an asset is unavailable, create an original alternative", the entire city is original.

## Textures / environment

- All road, building, sky and particle textures are **procedurally generated** in `src/game/world.ts` / `weather.ts` / `effects.ts` — no third-party textures or HDRI maps ship in the repo. ambientCG (CC0) mirrors were located but integration is pending `.env` cube preprocessing (see README limitations).

## Code / fonts / icons

- Code: this project, MIT-compatible; dependencies under their own npm licences (`package.json`).
- Fonts: system font stack only.
- SR favicon + PWA icons (512/192/180): original stylised "SR" roundel drawn for this project (not a BMW or other trademark asset).

## Attribution strings in-game

The garage Models tab shows each model's `credit` line from `src/game/glbCatalog.ts`, satisfying CC-BY attribution at the point of use.
