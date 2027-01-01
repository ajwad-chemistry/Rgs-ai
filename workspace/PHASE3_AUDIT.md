# Phase 3 — Street Rush Codebase Audit & Upgrade System Architecture

Source: `dropbox/street-rush-game-development.zip` (324,289 bytes, 33 files) fetched via the Dropbox connector, extracted to `workspace/street-rush/`.

## 1. Stack & entry points
- Babylon.js 9.40 + React 19.2.6 + TypeScript 5.9.3 + Vite 7.3.7 (`vite-plugin-singlefile`) + Tailwind 4 + Web Audio. Zero binary assets; all cars, city, textures, sounds are procedural.
- `index.html` → `src/main.tsx` → `src/App.tsx` (`View` state machine: loading/error/menu/modes/garage/settings/credits/playing/paused/result) → `src/game/game.ts` (`Game`).
- `Game.init()` builds Engine/Scene, World, Weather, Effects, Traffic, CameraRig, player car, showroom; `STEP = 1/120` fixed accumulator.

## 2. Core systems
- **Game loop / physics** (`game.ts`, `vehicle.ts`): `drive(dt)` substeps `Vehicle.step(STEP, controls, wet, sensitivity)` + `collide()`. `Vehicle` has velocity-based bicycle tyre model, drift, nitro (seconds), 6-speed gearbox, RPM, spring suspension (roll/pitch/heave), barrier `confine()`.
- **Controls** (`input.ts`, `ui/Touch.tsx`): keyboard WASD/arrows, Space drift, Shift nitro, C camera, Esc/P pause, R reset; touch SteerPad + GAS/BRAKE/DRIFT/NITRO/CAM/RESET/PAUSE. Keyboard and pointer state tracked separately, no stuck inputs. No gamepad.
- **Modes & scoring** (`session.ts`, `config.ts`): 5 modes (career 8 missions, endless, timetrial, traffic, drift), credits awarded only in `Session.end()` (mission reward or score/10–12), checkpoints grant time (not credits). `Session.crash(strength)` reduces `health` in Endless and resets combo; `nearMiss()`, `overtake()`, drift `bank()` hooks exist.
- **Collisions/damage**: yes — `Game.collide()` capsule impulses, `Vehicle.wallHit`, `Game.impact()` → `audio.crash`, `session.crash`, `rig.shake`, vibration. Armor is wireable.
- **HUD/menus** (`ui/Hud.tsx`, `ui/Panels.tsx`, `index.css`): SVG tach/speed, nitro bar, minimap canvas, banner; Garage has car selector, paint swatches, unlock button, 6 stat bars.
- **Persistence** (`save.ts`): `localStorage["street-rush-save-v1"]`, shallow default merge, in-memory fallback, `Game.persist()` calls `writeSave` + `events.save(structuredClone)`. No `version` field and no numeric clamping.
- **Audio/VFX hooks** (`audio.ts`, `effects.ts`): `audio.ui()/chime()/nitroStart()/shift()/crash()/whoosh()`; `effects.tyres()/nitro()/spark()/mark()/flush()`.

## 3. Hardcoded upgrade-relevant constants found
`vehicle.ts`: boost top-speed ×1.28, boost thrust +14, passive refill `0.06/s`, `topSpeed`, `accel`, `handling`, `braking`, `nitro`, `drift`, grip `wet*0.24`, drift pace `27 + drift*5`, suspension springs `90/160` and damping `11/9`.
`game.ts`: drift refill `0.35/s`, near-miss refill `0.8`/`0.45`, HUD `v.nitro / v.spec.nitro`, `impact(strength)` without mitigation.

## 4. Proposed modular architecture (no code modified yet)
1. **`src/game/upgrades.ts`** (new, pure TS): `UpgradeId = engine | tires | nitro | suspension | armor`, `MAX_LEVEL = 5`, cost table, `computeStats(base: CarSpec, levels): EffectiveStats`, `previewDelta(id, from, to)`, `resetRefund()`. Single source of truth for all modifiers.
2. **`src/game/economy.ts`** (new, pure TS): credit/XP award rules for race finish, drift bank, near miss, overtake, checkpoint; driver level curve.
3. **`src/game/save.ts`** (migrate): add `version: 2`, `upgrades: Record<carId, UpgradeLevels>`, `xp: number`; v1→v2 non-destructive migration + strict sanitizers (finite, clamped 0..5 levels, known car IDs).
4. **`src/game/vehicle.ts`**: constructor accepts `EffectiveStats`; all upgradeable physics reads from `stats`, dt-scaled; no magic numbers for upgradable params.
5. **`src/game/game.ts`**: `makeCar()` builds stats from `save.upgrades[car.id]`; refill calls use `stats`; `impact()` applies armor mitigation; add `upgradeCar()` / `resetUpgrades()` with validation and audio/banner feedback.
6. **`src/game/session.ts`**: route all rewards through `reward()`; armor scales crash damage / combo-break threshold.
7. **`src/ui/Panels.tsx` + `src/index.css`**: Garage Tuning section — 5 categories, Lv 0–5 pips, cost, next-level stat preview delta, affordable/NEED/MAXED state, two-tap Reset (+70% refund), purchase pulse/toast.
8. **Tests**: pure unit tests for `upgrades`, `economy`, `save` migration/clamping, and `Vehicle` stat response.

## 5. Items requiring confirmation before implementation
1. Baseline is the **original** Street Rush in the ZIP (not V12 from chat history). Confirm.
2. forge-mcp unreachable (ECONNRESET); Dropbox connector used instead. Confirm acceptable.
3. No test framework in `package.json`. Add `vitest` devDependency, or use Node's built-in `node --test` with TS stripping?
4. Reward rates and driver XP curve (proposal: near miss 15×combo credits, overtake 10, drift 1 pt = 0.05, checkpoint 25; XP = credits; level threshold `500 * level^1.35`). Confirm/adjust.
5. Per-car tuning (proposed) vs global tuning.
6. Armor semantics: reduce Endless `health` loss + raise combo-break impact threshold. Confirm.
7. Refund rate on Reset Tuning (proposal: 70%, two-tap confirm).
