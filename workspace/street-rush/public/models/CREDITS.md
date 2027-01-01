# External Car Model Credits

All external .glb bodies, their licences and sources. Models tagged **vendored** ship inside this
repository; models tagged **source-raw** are fetched by the browser at runtime straight from the
original repository and are NOT redistributed here (their repos carry no licence file that permits
redistribution). Every model falls back to the built-in procedural car if it cannot load.

| Model | Source | Licence | Status |
|---|---|---|---|
| Lamborghini Aventador (full) | github.com/moizahmad418/aventador-3d-configurator | **MIT** | vendored (Draco-compressed 12.4 → 3.4 MB) |
| BMW X5 (G05) digital car | github.com/bmwcarit/digital-car-3d | **CC-BY-4.0** | streams from source (heavy; cached by the browser) |
| BMW M4 Competition | github.com/coopercodes/bmwGLB | none published | source-raw |
| BMW M4 (showroom lite) | github.com/nightforgeio/veloce | none published | source-raw |
| Porsche 911 GT3 RS (992) | github.com/nightforgeio/veloce | none published | source-raw |
| Ferrari 458 Italia | github.com/nightforgeio/veloce | none published | source-raw |
| Nissan GT-R R35 Nismo | github.com/nightforgeio/veloce | none published | source-raw |
| Lamborghini Aventador (lite) | github.com/nightforgeio/veloce | none published | source-raw |
| Ferrari 458 (high detail) | github.com/LorenzoDoremi/Configuratore_Lambo | none published | source-raw |
| 90s Supercar (id: cc0-supercar) | mint.gg/free-3d-models | **CC0-1.0** | source-raw (CC0, no attribution required; credited anyway) |
| 80s Wedge Sports (id: cc0-wedge) | mint.gg/free-3d-models | **CC0-1.0** | source-raw |
| 60s Italian Sports (id: cc0-italian) | mint.gg/free-3d-models | **CC0-1.0** | source-raw |

Notes:
- **Bugatti Veyron** (github.com/alexprut/threejs-auto-show-bugatti) — the repo contains inline
  three.js geometry JS, no `.glb`/`.gltf` asset that this engine can load, so it is not offered.
- **mcfletch/blender-vehicles** — GPL-3.0 + ~85 MB of `.blend` sources; copyleft mixing with this
  codebase is legally messy, so it is excluded by design.
- The steering-wheel roundel is an original stylised homage drawn procedurally, not the BMW
  trademark asset.

### zuujis-cc0 street pack (added 2027-01-02)

| Model | File | License | Source |
|---|---|---|---|
| Bluehour GT | `models/cars/bluehour.glb` | CC0-1.0 | github.com/zuujis-cc0/free-game-assets-cars |
| Broadside V8 | `models/cars/broadside.glb` | CC0-1.0 | github.com/zuujis-cc0/free-game-assets-cars |
| Longnote Classic | `models/cars/longnote.glb` | CC0-1.0 | github.com/zuujis-cc0/free-game-assets-cars |
| Quickstep RS | `models/cars/quickstep.glb` | CC0-1.0 | github.com/zuujis-cc0/free-game-assets-cars |
| Skipjack Drift | `models/cars/skipjack.glb` | CC0-1.0 | github.com/zuujis-cc0/free-game-assets-cars |
| Windshift LMP | `models/cars/windshift.glb` | CC0-1.0 | github.com/zuujis-cc0/free-game-assets-cars |

Vendored locally (0.66-0.76 MB each, wheels `wheel_fl..rr`, PBR materials
`paint/glass/trim/chrome/headlight/taillight/signal/tyre`). CC0-1.0 verified
against the repository `LICENSE` (full Creative Commons legal code).
