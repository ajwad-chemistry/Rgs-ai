# NAYRA AI — Hypnotic Living Micro-Animation System

Transforms NAYRA AI's idle and active screen into a deeply mesmerizing, never-repetitive visual sanctuary powered by smooth golden breathing cadences, sacred geometric motion, tactile tap combos, and subtle evolving moods. Users can watch the reactor breathe, trace glowing golden trails across the dark obsidian field, and trigger escalating micro-rewards without visual fatigue or UI clutter.

### User Review & Critical Decisions

> [!IMPORTANT]
> All four micro-animation pillars and the calm golden breathing cadence below were selected during alignment. Please review and confirm **Proceed** before any code changes are applied.

- **Visual Hypnosis Direction (Recommended Best Blend)**: Layered **Sacred Golden Geometry & Depth Rings** orbiting smoothly behind and around NAYRA's obsidian-crimson reactor core, paired with drifting golden fireflies and shimmering micro-twinkles.
- **Confirmed Micro-Animation Pillars (All 4 Enabled)**:
  1. **Magnetic Cursor & Touch Parallax + Glowing Finger Trails**: Smooth pointer/touch ripples, magnetic node attraction on both mobile touch and desktop cursor, and tapering golden-amber plasma wakes.
  2. **Breathing Concentric Rings & Golden Spark Whispers**: Gentle ~10–12s inhale-hold-exhale golden harmonic cadence that expands concentric mandala halos and releases soft floating golden spark whispers.
  3. **Tactile Tap Ripples & Rewarding Spark Combos**: Rapid repeated taps on the reactor build a rhythmic combo multiplier (2x, 3x, Supernova Bloom) with escalating golden shockwaves, harmonic chime steps, and burst arcs—without adding noisy HUD counters.
  4. **Subtle Evolving Idle Moods**: Every ~14–18 seconds of calm idle, the background atmosphere smoothly cross-fades across curated micro-moods (Obsidian Ember, Sacred Gold, Deep Aurora, Solar Eclipse) so the screen never feels frozen or repetitive.
- **Confirmed Motion Pacing**: Smooth golden breathing cadence with delicate micro-twinkles, keeping `prefers-reduced-motion` accessibility intact.

---

### 1. Overview & Core Concept

- **What It Does**: Replaces static idle standby with a layered, hypnotic visual ecosystem running silently across the full-viewport backdrop canvas and the central 12-petal iris reactor. Every subtle frame rewards sustained attention with tiny choreographed details—orbiting rune ticks, golden dust motes catching light streaks, gentle breathing rings, and reactive touch/tap feedback—while preserving crisp readability of the voice core and bottom-left Settings control.
- **Target Audience / Persona**: Mobile-first and desktop voice AI users who keep NAYRA open on their desk, bedside, or phone screen and want an engaging, futuristic companion that feels alive at all times.
- **Key Value**: Eliminates visual boredom during idle standby and between voice turns, turning waiting moments into an effortless, calming sensory loop that invites touch and voice interaction.

---

### 2. User Experience & Visual Design

- **Key User Flows**:
  1. **Passive Hypnosis (Zero-Touch Standby)**: Upon opening the app, the user sees the obsidian-dark canvas softly illuminated by slow counter-rotating sacred geometry arcs, drifting constellations, twinkling golden fireflies, and a rhythmic golden breathing wave passing from the pedestal cone through the 12 reactor petals. Every ~15 seconds, the ambient tint and vortex drift subtly morph into a fresh idle micro-mood.
  2. **Touch / Cursor Exploration**: Moving a finger or mouse across any part of the screen bends nearby constellation threads magnetically toward the pointer, leaves a luminous golden wake trail, and gently tilts the 3D reactor depth parallax.
  3. **Tactile Tap Combo Chain**: Tapping the reactor triggers a shockwave and golden spark release; tapping rhythmically within a ~1.4s combo window escalates the visual payoff—wider concentric golden rings, counter-spinning halo flashes, pitch-ascending harmonic chimes, and a warm golden-emerald bloom on higher combos—then settles gracefully back into breathing cadence.
  4. **Seamless Voice Handoff**: Pressing the bottom mic orb immediately elevates the hypnotic idle drift into focused voice-reactive mode (inward spiral sparks on listening, orbiting neural halo on thinking, radial golden bursts on speaking) with zero jarring visual cuts.

- **Visual Identity & Theme**:
  - *Aesthetic Direction*: Hypnotic Cyber-Horology & Obsidian Luxury—precision astronomical/reactor geometry floating in deep space darkness.
  - *Color Palette & Mood*: Deep obsidian-black background (`#000000` / `#070203`), structural crimson-obsidian petals (`#380a08`), and radiant 10% accent highlights in incandescent gold (`#ffd666`), warm amber (`#ffb238`), and hot ivory-gold (`#fff4c6`), smoothly accented by subtle evolving idle moods.
  - *Typography & Ergonomics*: Existing single-row `NAYRA AI` header, centered reactor focal anchor, uncluttered dark canvas, and bottom-left `44×44px` minimum touch-target Settings trigger plus bottom-center thumb-zone mic orb stay strictly untouched.

- **Interactive Feedback & Motion**:
  - *Compositor-Safe Performance*: All background hypnosis layers, micro-twinkles, trails, and sacred rings render on hardware-accelerated 2D canvas layers with capped particle budgets (never mutating DOM layout geometry per frame).
  - *Latency & Accessibility*: Tap and drag feedback responds within `< 16ms` (instant frame pickup). If `prefers-reduced-motion` is enabled, continuous hypnosis waves pause cleanly while preserving interactive tap responses.

---

### 3. Key Product Decisions & Trade-Offs

- **Decision 1: Canvas-Only Hypnotic Micro-Layers vs. Extra DOM Overlays**
  - *Chosen Approach*: Render sacred geometry arcs, idle mood cross-fades, golden firefly twinkles, magnetic trails, and tap-combo ripples inside the dual HTML5 canvas pipeline rather than adding floating CSS badges or DOM widgets.
  - *Why*: Keeps the screen ultra-clean, maintains smooth 60fps animation without layout thrashing, and ensures zero text clutter or overlap with mobile thumb zones.
  - *Alternatives Considered*: Adding visible combo counters or mood labels on screen—rejected to avoid cluttering the clean reactor aesthetic.

- **Decision 2: Golden Breathing Cadence with Smooth Color Interpolation**
  - *Chosen Approach*: Drive subtle breathing depth via an asymmetric inhale–hold–exhale wave (~11s cycle) blended with continuous exponential RGB interpolation across 4 curated idle micro-moods.
  - *Why*: Pure sine waves feel mechanical after 30 seconds; an asymmetric breath curve plus slow palette drift keeps the brain subtly intrigued without overstimulating.
  - *Alternatives Considered*: Fast neon strobe or aggressive rotation—rejected because high-frequency flashing causes eye fatigue.

- **Decision 3: Silent Tap Combo Escalation with Harmonic Audio**
  - *Chosen Approach*: Track consecutive taps within a 1.4-second decay window (`comboLevel` 1→5), scaling visual golden ring richness and subtle Web Audio harmonic pitch steps, automatically cooling down after pause.
  - *Why*: Creates tactile "micro-addiction" and toy-like satisfaction right on the core orb without turning the AI assistant into a noisy game UI.
  - *Alternatives Considered*: Fixed identical tap shockwave every tap—rejected as repetitive after 2–3 taps.

---

### 4. Technical Architecture & Data Strategy *(Technical Reference)*

```
┌───────────────────────────────────────────────────────────────────────────┐
│                         HYPNOSIS TIMING & INPUTS                          │
│                                                                           │
│  ┌──────────────────┐   ┌───────────────────────┐   ┌──────────────────┐  │
│  │ Breathing Cadence│   │ Idle Mood Cross-Fader │   │ Pointer & Tap    │  │
│  │ (~11s Golden Wave│   │ (~16s Smooth RGB Drift│   │ Combo Window     │  │
│  │  + Micro-Twinkle)│   │  across 4 Micro-Moods)│   │ (Magnetic Pull + │  │
│  └────────┬─────────┘   └──────────┬────────────┘   │  1.4s Streak)    │  │
│           │                        │                └────────┬─────────┘  │
└───────────┼────────────────────────┼─────────────────────────┼────────────┘
            │                        │                         │
            ▼                        ▼                         ▼
┌───────────────────────────────────────────────────────────────────────────┐
│                      PHYSICS & PARTICLE ORCHESTRATOR                      │
│                                                                           │
│   • Modulates ambient golden aura, sacred ring rotation, & petal drift    │
│   • Updates magnetic wake trails & capped golden firefly/spark emitters   │
│   • Scales tap shockwaves, orbital burst arcs, & combo chime pitch        │
│   • Immediately yields priority to Listening / Thinking / Speaking states │
└───────────────────────────┬──────────────────────────┬────────────────────┘
                            │                          │
                            ▼                          ▼
┌──────────────────────────────────┐    ┌───────────────────────────────────┐
│       BACKDROP CANVAS LAYER      │    │     REACTOR FOREGROUND CANVAS     │
│                                  │    │                                   │
│ • Sacred geometry counter-arcs   │    │ • Golden harmonic breathing rings │
│ • Evolving mood nebula clouds    │    │ • Micro-rune orbital ticks        │
│ • Magnetic constellation + glow  │    │ • Combo bloom shockwaves & wakes  │
│ • Twinkling golden stardust      │    │ • Voice-reactive golden sparks    │
└──────────────────────────────────┘    └───────────────────────────────────┘
```

- **State Stores**:
  - *Hypnotic Modulator State*: Tracks smooth breathing phase (`breathPhase`), micro-twinkle seeds per mote, and current/next idle mood weights (`idleMoodIndex`, `idleMoodMix`) active only when in standby so voice states always stay crisp and distinct.
  - *Interactive Combo & Pointer State*: Tracks unified touch/mouse coordinates (extending magnetic attraction and glowing trails to touch screens as well as desktop pointers), `tapComboCount`, `lastTapAt`, and capped golden particle arrays (`particles`, `pointerTrail`, `ripples`, `embers`).
- **Interactive Component & State Mapping**:
  - *Pointer Down / Move (Touch & Desktop)* → updates target parallax & `cursorActive`, spawns luminous golden wake segments, and gently bends nearby constellation lines toward the finger/cursor.
  - *Reactor Tap* → increments `tapComboCount` if tapped within 1.4s of previous tap, scales golden shockwave radius/arc count, triggers pitched Web Audio harmonic tap resonance (respecting Sound FX toggle), and triggers a brief golden bloom at combo tier 4–5.
  - *Idle Timer* → blends gently between 4 calm dark-gold/crimson atmospheric moods every ~16s while resetting seamlessly whenever user voice or UI state changes.
  - *Reduced Motion Toggle / OS Preference* → halts continuous decorative hypnosis drift, twinkles, and mood cycling cleanly without breaking core controls.
