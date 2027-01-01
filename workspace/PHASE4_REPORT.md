# PHASE 4 REPORT — Modular Upgrade System Implementation

**Status:** COMPLETE — implementation, wiring, UI, tests, build and live preview all verified.
**Project:** `workspace/street-rush/` (Babylon.js 9.40 + React 19 + TypeScript + Vite, procedural assets only)
**Branch:** `arena/76a7a846-rgs-ai` · changes not yet committed (awaiting your go-ahead in Phase 5)

---

## 1. What was delivered (against the approved architecture)

| Requirement | Status | Where |
|---|---|---|
| 5 upgrade categories, Lv 0–5 (Engine, Tires/Grip, Nitro, Suspension, Armor) | ✅ | `src/game/upgrades.ts` |
| Credit/XP economy from races, drifts, near-misses, overtakes, checkpoints | ✅ | `src/game/economy.ts` + `session.ts` |
| Persistent save/load with schema versioning + safe defaults | ✅ | `src/game/save.ts` (SAVE_VERSION 2, v1→v2 migration) |
| Centralized Stats/Modifier calculator — **no upgrade magic numbers in vehicle physics** | ✅ | `upgrades.ts::computeStats` is the single source of truth; `vehicle.ts` reads only `EffectiveStats` |
| dt-independent physics / boost / recharge | ✅ | fixed-step accumulator in `game.ts` (STEP loop, dt clamped 0.1); all rates are per-second |
| Garage/Upgrade UI: level, next-level delta, affordability, purchase, reset, feedback | ✅ | `src/ui/Panels.tsx` (Garage → **Showroom / Tuning** tabs) + `src/index.css` |
| Audio/visual feedback | ✅ | `chime()` on purchase/reset, banner on install, toast + glow pulse + animated preview bar in UI |
| Existing controls untouched | ✅ | `input.ts`, `Touch.tsx`, key bindings — zero changes; `config.ts` untouched |

## 2. Accepted design defaults (as approved in Phase 3)

- **Costs** `round(baseCost × 1.75^(lv−1) ÷ 10) × 10` — bases: Engine 450, Tires 380, Nitro 420, Suspension 350, Armor 400 (Lv 1→5: e.g. Engine 450 → 790 → 1,380 → 2,410 → 4,220).
- **Refund** on full reset: **70%** of total invested.
- **Per-level effects** — Engine +4% top speed / +7% accel; Tires +6% grip / +6% drift control; Nitro +12% capacity, +8% thrust, +35% passive / +25% drift/near-miss/overtake recharge; Suspension +10% stability / +12% landing damping; Armor −8%/lv damage (cap −55%), crash forgiveness 1.5 m/s per level.
- **Economy** — credits = XP; near miss 15×combo, overtake 10, checkpoint 25, drift 5% of points, race result pays out through the same rule set. Driver Level 1–50, curve `500 × level^1.35` XP.
- **Armor semantics** — reduces effective impact strength (shake, sound, damage, combo break threshold) after a per-level forgiveness threshold; damage systems already existed (wall hits, traffic, Endless health).
- **Save** — same localStorage key `street-rush-save-v1`, upgraded in place to version 2; every field sanitized/clamped on load.

## 3. Files changed

**New (pure, engine-agnostic):**
- `src/game/upgrades.ts` — definitions, `computeStats()`, `upgradeCost`, `totalInvested`, `resetRefund`, `sanitizeLevels`, `statBars`, `upgradeDelta`
- `src/game/economy.ts` — `reward()`, `driverLevel()`, `xpForLevel()`
- `src/game/__tests__/` — 26 unit tests (see §5)
- `tsconfig.test.json`, `.gitignore`, `.testbuild/package.json`

**Rewired (existing files):**
- `src/game/save.ts` — version 2 schema (`xp`, `upgrades`), non-destructive v1→v2 migration, strict sanitizers for every persisted field
- `src/game/vehicle.ts` — constructor takes `EffectiveStats`; every upgradeable parameter (top speed, accel, grip, nitro rates, drift control, stability, damping) read from `stats`
- `src/game/game.ts` — `makeCar()` builds stats via `computeStats`; new `upgradeCar(carId, category)` and `resetUpgrades(carId)` with validation, chime, banner, persist; armor applied in `impact()`; nitro refills use per-source stats
- `src/game/session.ts` — credits/XP flow only through `award()` (clamped, never negative); banners show `◈` payouts; end-of-race payout routed through the economy rules
- `src/game/camera.ts` — speed reference now uses `v.stats.topSpeed`
- `src/ui/Panels.tsx` — Garage gains **Showroom / Tuning** tabs; Tuning shows driver level, live stat bars with green next-level preview, 5 upgrade cards (pips, cost, affordability, LOCKED/MAXED states), double-tap reset with refund, toast feedback
- `src/index.css` — tuning panel styles, mobile-friendly widths
- `package.json` — added `"test"` script; `vite.config.ts` — allow sandbox preview hosts

## 4. Live preview

The dev server is running — open the preview, go to **Garage → Tuning**:
- install upgrades with credits from a run (career/endless/traffic/drift/timetrial all pay out),
- hover/focus a card to see the green stat-delta preview before buying,
- buy a car to unlock its tuning; Reset Tuning refunds 70%,
- re-enter any race to feel the difference (top speed, grip, nitro uptime, wall-hit forgiveness).

## 5. Verification performed

- `npx tsc --noEmit` — **clean** (strict mode, noUnusedLocals)
- `npm run build` (vite production, single-file) — **✓ built**
- `npm test` — **26/26 pass** via Node built-in runner (`node --test`), **zero new dependencies installed**:
  - `upgrades.test.ts` — level clamping, cost curve exact values, 70% refund math, per-category stat multipliers, monotonicity across all levels, delta reporting
  - `economy.test.ts` — per-event rewards (incl. combo floor, negative/NaN guards), XP curve, level-50 cap
  - `save.test.ts` — v2 defaults, write/load round-trip, **v1→v2 migration**, **corrupted JSON → safe defaults**, **negative currency → 0**, upgrade bounds per category, unknown car IDs dropped, invalid paints/settings rejected, quota-exceeded write tolerance
- Controls/inputs: `input.ts` + `Touch.tsx` byte-identical to baseline.

## 6. Flagged (nothing invented, nothing blocking)

- Driver level is currently a progression/stat line in the Garage (no gameplay perks attached) — perks can be a later phase if you want them.
- The XP curve detail discovered by tests: requirement thresholds grow as `500 × level^1.35` (Lv 2 needs 1,275 XP total, Lv 3 needs 2,775) — accepted design, noted for tuning.

---

**Next: Phase 5 (verification/QA)** — save-corruption matrix, max-level bounds, negative-currency probes, delta-time spike simulation, unchanged-controls regression, plus a manual QA checklist for you. Shall I proceed?
