import "@babylonjs/core/Meshes/instancedMesh";
import "@babylonjs/core/Engines/Extensions/engine.dynamicTexture";
import "@babylonjs/core/Engines/Extensions/engine.rawTexture";
import "@babylonjs/core/PostProcesses/RenderPipeline/postProcessRenderPipelineManagerSceneComponent";
import { Engine } from "@babylonjs/core/Engines/engine";
import { Scene } from "@babylonjs/core/scene";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { SpotLight } from "@babylonjs/core/Lights/spotLight";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { DefaultRenderingPipeline } from "@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/defaultRenderingPipeline";
import { PostProcess } from "@babylonjs/core/PostProcesses/postProcess";
import { Effect } from "@babylonjs/core/Materials/effect";
import { Constants } from "@babylonjs/core/Engines/constants";
import { CARS, QUALITY, detectQuality, type ModeId, type Quality, type QualityId, type WeatherId, MAX_TRAFFIC_POOL } from "./config";
import { pushTx, loadSave, writeSave, freshSave, type SaveData, type Settings } from "./save";
import { glbById, type LoadedGlb } from "./glbCatalog";
import { REDEEM_URL, CODE_RE, parseRedeem } from "./redeem";
import { Node } from "@babylonjs/core/node";
import { UPGRADE_META, MAX_LEVEL, clampLevel, computeStats, emptyLevels, resetRefund, sanitizeLevels, upgradeCost, type UpgradeId } from "./upgrades";
import { GameAudio } from "./audio";
import { MusicDeck, type MusicScene } from "./music";
import { RaceRecorder, type ReplayFrame } from "./replay";
import { SSAO2RenderingPipeline } from "@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/ssao2RenderingPipeline";
import { SSRRenderingPipeline } from "@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/ssrRenderingPipeline";
import { Input } from "./input";
import { World, pbr, unlit } from "./world";
import { Weather } from "./weather";
import { Effects } from "./effects";
import { Pedestrians } from "./pedestrians";
import { buildCar, NPC_SIZE, type CarModel } from "./carModel";
import { Traffic, updateRivals, type Npc, type Obstacle, type Rival } from "./traffic";
import { Vehicle, type Controls } from "./vehicle";
import { CameraRig, CAMERA_NAMES } from "./camera";
import { Session, type Banner, type Result } from "./session";

export interface Hud {
  speed: number;
  gear: string;
  rpm: number;
  nitro: number;
  boosting: boolean;
  position: number;
  racers: number;
  time: number;
  timeLeft: number | null;
  distance: number;
  score: number;
  combo: number;
  drift: number;
  driftMult: number;
  objective: string;
  progress: number;
  countdown: string;
  wrongWay: boolean;
  drafting: boolean;
  steer: number;
  camera: string;
  weather: WeatherId;
  fps: number;
}

export interface GameEvents {
  hud(h: Hud): void;
  banner(b: Banner): void;
  result(r: Result): void;
  pause(): void;
  save(s: SaveData): void;
}

export type Screen = "menu" | "garage" | "playing" | "paused" | "result" | "replay";

const RIVAL_NAMES = ["Rook", "Sable", "Juno", "Vex", "Orion"];
const WEATHER_CYCLE: WeatherId[] = ["monsoon", "day", "sunset", "night", "rain"];
const SHOWROOM_Y = 600;
const STEP = 1 / 120;
/** Rival pace is fixed per mission, so a faster car is a real advantage. */
const RIVAL_REFERENCE = 62;

export class Game {
  save: SaveData = loadSave();
  audio = new GameAudio();
  input = new Input();
  quality: Quality;
  screen: Screen = "menu";
  engine!: Engine;
  scene!: Scene;
  world!: World;
  weather!: Weather;
  effects!: Effects;
  traffic!: Traffic;
  rig!: CameraRig;
  vehicle!: Vehicle;
  car!: CarModel;
  session: Session | null = null;
  private rivals: Rival[] = [];
  private rivalPool: Rival[] = [];
  private carBlob!: Mesh;
  private beam!: Mesh;
  private headlight!: SpotLight;
  private gate!: TransformNode;
  private showroom!: TransformNode;
  private pipeline: DefaultRenderingPipeline | null = null;
  private blur: PostProcess | null = null;
  private blurAmount = 0;
  private accumulator = 0;
  private pedestrians!: Pedestrians;
  private engineTone = 0.5;
  private time = 0;
  private hudTimer = 0;
  private countdown = 0;
  private endTimer = 0;
  private lastS = 0;
  private weatherTimer = 0;
  private weatherIndex = 0;
  private fps = 60;
  private fpsTimer = 0;
  private renderScaleAdj = 1;
  private cap30 = false;
  private skipAccum = 0;
  private lastFrame = performance.now();
  private orbit = { angle: 2.5, drag: false, x: 0, idle: 0 };
  private hitCooldown = new Map<object, number>();
  private wallCooldown = 0;
  private minimap: HTMLCanvasElement | null = null;
  private disposed = false;
  /** User soundtrack deck (streamed songs) — routed by setMusicScene. */
  readonly music = new MusicDeck();
  private musicScene: MusicScene = "off";
  /** Cinematic replay recorder for the last race. */
  readonly recorder = new RaceRecorder();
  private replay: { t: number } | null = null;
  private ssao: SSAO2RenderingPipeline | null = null;
  private ssr: SSRRenderingPipeline | null = null;
  private boostWas = false;
  // asphalt-style flow hooks
  drafting = false;
  private draftT = 0;
  private draftCue = 0;
  private airArm = false;
  private airT = 0;
  // external glb car model state
  glb: LoadedGlb | null = null;
  glbStatus: "off" | "loading" | "ready" | "failed" = "off";
  glbStatuses: Record<string, "ready" | "failed"> = {};
  private carGen = 0;
  private prevSlope = 0;
  reduceMotion = false;

  constructor(private canvas: HTMLCanvasElement, private events: GameEvents) {
    const q = this.save.settings.quality;
    this.quality = QUALITY[q === "auto" ? detectQuality() : q];
    this.reduceMotion = !!this.save.settings.reduceMotion;
    this.audio.setMusicVolume(this.save.settings.music);
    this.music.setVolume(this.save.settings.music ?? 0.45);
  }

  async init(progress: (p: number, label: string) => void) {
    const tick = async (p: number, label: string) => {
      progress(p, label);
      await new Promise((r) => setTimeout(r, 0));
      if (this.disposed) throw new Error("disposed");
    };
    await tick(0.02, "Starting WebGL 2 renderer");
    if (!document.createElement("canvas").getContext("webgl2")) throw new Error("This browser does not support WebGL 2. Please update your browser or enable hardware acceleration.");
    this.engine = new Engine(this.canvas, true, { preserveDrawingBuffer: false, stencil: false, powerPreference: "high-performance", audioEngine: false }, false);
    this.scene = new Scene(this.engine);
    this.scene.skipPointerMovePicking = true;
    this.scene.constantlyUpdateMeshUnderPointer = false;
    this.rig = new CameraRig(this.scene);
    this.world = new World(this.scene);

    await tick(0.06, "Painting materials");
    this.world.createMaterials();
    await tick(0.14, "Laying asphalt");
    this.world.buildRoad();
    await tick(0.2, "Boring the tunnel");
    this.world.buildTunnel();
    this.world.buildIntersections();
    for (let i = 0; i < 12; i++) {
      await tick(0.22 + i * 0.025, "Raising the skyline");
      this.world.buildBuildings(i, 12);
      this.world.buildBreakables(i, 12);
    }
    await tick(0.52, "Raising the skyline");
    this.world.buildSkyline();
    await tick(0.57, "Planting street furniture");
    this.world.buildProps();
    await tick(0.59, "Building Pakistani landmarks");
    this.world.buildLandmarks();
    this.world.buildPuddles();
    await tick(0.605, "Raising the industrial district");
    this.world.buildIndustrial();
    await tick(0.615, "Carving the mountain pass");
    this.world.buildMountains();
    await tick(0.62, "Optimising geometry");
    for (const p of this.world.finalize()) await tick(0.62 + p * 0.1, "Optimising geometry");

    await tick(0.73, "Lighting the city");
    this.weather = new Weather(this.scene, this.world);
    this.effects = new Effects(this.scene);
    await tick(0.8, "Assembling cars");
    this.carBlob = this.effects.makeBlob("carBlob", 2.8, 5.4);
    this.traffic = new Traffic(this.scene, this.world, this.effects);
    this.buildExtras();
    this.makeCar();
    const names = ["#2a6df4", "#f4f5f7", "#7b2ff7", "#ff7a00", "#1a1c22"];
    const styles = ["wedge", "coupe", "muscle", "hatch", "wedge"] as const;
    for (let i = 0; i < 5; i++) {
      await tick(0.8 + i * 0.015, "Assembling rival cars");
      const model = buildCar(this.scene, styles[i], names[i], "rival" + i);
      model.root.setEnabled(false);
      const blob = this.effects.makeBlob("rblob" + i, 2.8, 5.4);
      blob.setEnabled(false);
      this.rivalPool.push({ model, blob, s: 0, d: 0, lane: 2, v: 0, dist: 0, pace: 1, name: RIVAL_NAMES[i], finished: 0, spin: 0, stun: 0 });
    }
    await tick(0.89, "Filling the streets with traffic");
    this.traffic.build(MAX_TRAFFIC_POOL);
    this.pedestrians = new Pedestrians(this.scene, this.world);
    this.pedestrians.build(20);
    this.pedestrians.setCount(this.quality.id === "low" ? 6 : this.quality.id === "medium" ? 10 : this.quality.id === "high" ? 16 : 20);

    await tick(0.93, "Compiling shaders");
    this.applyQuality(this.quality.id);
    this.applySettings(this.save.settings);
    this.toMenu(true);
    let ready = false;
    await Promise.race([this.scene.whenReadyAsync().then(() => (ready = true)), new Promise((r) => setTimeout(r, 12000))]);
    if (!ready) console.warn("Some shaders are still compiling; continuing.");
    await tick(1, "Ready");

    this.input.onCommand = (c) => {
      if (c === "camera") this.cycleCamera();
      else if (c === "pause") this.events.pause();
      else if (c === "reset") this.resetCar();
    };
    window.addEventListener("resize", this.resize);
    document.addEventListener("visibilitychange", this.visibility);
    this.canvas.addEventListener("pointerdown", this.dragStart);
    window.addEventListener("pointermove", this.dragMove);
    window.addEventListener("pointerup", this.dragEnd);
    window.addEventListener("pointercancel", this.dragEnd);
    this.lastFrame = performance.now();
    this.input.deadzone = this.save.settings.deadzone ?? 0.02;
    this.engine.runRenderLoop(this.frame);
  }

  private buildExtras() {
    const sc = this.scene;
    // headlight pool + real spotlight
    this.beam = this.effects.makeBlob("beam", 10, 22);
    this.beam.material = this.effects.beamMat;
    this.headlight = new SpotLight("head", Vector3.Zero(), new Vector3(0, -0.2, 1), 1.25, 8, sc);
    this.headlight.diffuse = new Color3(0.85, 0.9, 1);
    this.headlight.range = 70;
    this.headlight.intensity = 0;

    // checkpoint gate
    this.gate = new TransformNode("gate", sc);
    const gm = unlit(sc, "gateMat", "#1affd5");
    gm.alpha = 0.55;
    gm.alphaMode = Constants.ALPHA_ADD;
    for (const [x, y, w, h] of [[-9.2, 3, 0.35, 6], [9.2, 3, 0.35, 6], [0, 6, 18.7, 0.45]]) {
      const b = MeshBuilder.CreateBox("gatePart", { width: w, height: h, depth: 0.3 }, sc);
      b.position.set(x, y, 0);
      b.material = gm;
      b.parent = this.gate;
    }
    this.gate.setEnabled(false);

    // garage showroom, far above the city
    this.showroom = new TransformNode("showroom", sc);
    this.showroom.position.y = SHOWROOM_Y;
    const floor = MeshBuilder.CreateCylinder("floor", { diameter: 46, height: 0.2, tessellation: 64 }, sc);
    floor.position.y = -0.22;
    floor.material = pbr(sc, "floorMat", "#14151a", 0.7, 0.28);
    const plinth = MeshBuilder.CreateCylinder("plinth", { diameter: 7.4, height: 0.12, tessellation: 64 }, sc);
    plinth.position.y = -0.06;
    plinth.material = pbr(sc, "plinthMat", "#2a2c33", 0.8, 0.22);
    const ring = MeshBuilder.CreateTorus("ring", { diameter: 7.5, thickness: 0.06, tessellation: 96 }, sc);
    ring.material = unlit(sc, "ringMat", "#ff2e55");
    for (const m of [floor, plinth, ring]) m.parent = this.showroom;
    const strip = unlit(sc, "stripMat", "#9fb8ff");
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const p = MeshBuilder.CreateBox("strip", { width: 0.12, height: 5 + (i % 2) * 2, depth: 0.12 }, sc);
      p.position.set(Math.sin(a) * 17, 2.6, Math.cos(a) * 17);
      p.material = strip;
      p.parent = this.showroom;
    }
    this.showroom.setEnabled(false);
  }

  private makeCar() {
    const spec = CARS.find((c) => c.id === this.save.car)!;
    const color = this.save.paints[spec.id] || spec.color;
    if (this.car) {
      for (const m of this.car.meshes) {
        this.weather.shadows?.removeShadowCaster(m);
        m.material?.dispose();
        m.dispose();
      }
      this.car.root.dispose();
    }
    this.car = buildCar(this.scene, spec.style, color, "player");
    this.engineTone = spec.engine;
    const prev = this.vehicle;
    const stats = computeStats(spec, this.save.upgrades[spec.id]);
    this.vehicle = new Vehicle(stats, this.world.track);
    if (prev) this.vehicle.place(prev.s, prev.d);
    else this.vehicle.place(60, 2);
    for (const m of this.car.meshes) this.weather.shadows?.addShadowCaster(m, false);
    this.syncCar(0);
    void this.attachGlb();
  }

  /** Swaps in the selected .glb body over the procedural fallback. Any failure keeps the procedural car. */
  private async attachGlb() {
    const id = this.save.glb ?? "";
    const gen = ++this.carGen;
    if (this.glb) {
      this.glb.root.dispose(false, true);
      this.glb = null;
    }
    this.car.meshes.forEach((m) => m.setEnabled(true));
    if (!id) {
      this.glbStatus = "off";
      return;
    }
    const entry = glbById(id);
    if (!entry) {
      this.glbStatus = "failed";
      return;
    }
    this.glbStatus = "loading";
    try {
      // heavy loader is fetched on first model use, keeping the main bundle small
      const { loadGlbCar } = await import("./gltfCars");
      const loaded = await loadGlbCar(this.scene, entry);
      if (gen !== this.carGen || this.disposed) {
        loaded.dispose();
        return;
      }
      this.glb = loaded;
      this.glbStatus = "ready";
      this.glbStatuses[id] = "ready";
      // hide the procedural body but keep the cockpit interior (premium steering wheel)
      const underInterior = (m: Mesh) => {
        let p: Node | null = m.parent;
        while (p) {
          if (p === this.car.interior) return true;
          p = p.parent;
        }
        return false;
      };
      for (const m of this.car.meshes) if (!underInterior(m)) m.setEnabled(false);
      loaded.root.parent = this.car.chassis;
      const hex = this.save.glbPaints?.[id];
      if (hex && loaded.paints[0]) loaded.paints[0].albedoColor = Color3.FromHexString(hex);
      loaded.paints.slice(0, 3).forEach((p) => {
        p.metallic = Math.min(0.9, (p.metallic ?? 0) + 0.15);
        p.roughness = Math.min(1, (p.roughness ?? 1) * 0.85);
      });
    } catch (e) {
      if (gen === this.carGen) {
        this.glbStatus = "failed";
        this.glbStatuses[id] = "failed";
        this.events.banner({ text: `${entry.name}: model unavailable — procedural body in use`, tone: "info" });
      }
    }
  }

  /** Stable anonymous device identity for code redemptions (no login, one code per device). */
  private identity(): string {
    const k = "street-rush-identity";
    let v = "";
    try {
      v = localStorage.getItem(k) ?? "";
      if (!v) {
        v = "sr-" + (crypto.randomUUID?.().replace(/-/g, "") ?? Math.random().toString(36).slice(2)).slice(0, 24);
        localStorage.setItem(k, v);
      }
    } catch {
      v = "sr-fallback";
    }
    return v;
  }

  /** Redeems a creator code against the server-validated backend; amounts come only from the server. */
  async redeemCode(raw: string): Promise<{ ok: boolean; text: string }> {
    const code = raw.trim().slice(0, 24);
    if (!CODE_RE.test(code)) return { ok: false, text: "Code format is wrong (3–24 letters/numbers)." };
    try {
      const res = await fetch(REDEEM_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, identity: this.identity() }),
      });
      const body = await res.json().catch(() => null);
      const out = parseRedeem(res.status, body);
      if (out.ok) {
        this.save.credits += out.credits;
        pushTx(this.save, `Code ${code} redeemed`, out.credits);
        this.persist();
        this.events.banner({ text: `CODE REDEEMED  +◈ ${out.credits.toLocaleString()}`, tone: "good" });
        this.audio.chime();
      } else this.audio.fail();
      return out;
    } catch {
      this.audio.fail();
      return { ok: false, text: "Network error — check your connection and try again." };
    }
  }

  /** Chooses the external model for the player car (undefined = procedural body). */
  selectGlb(id?: string) {
    if (id) this.save.glb = id;
    else delete this.save.glb;
    this.makeCar();
    this.persist();
    this.audio.ui();
  }

  /** Paints the active glb body (per-model, persisted). */
  setGlbPaint(hex: string) {
    const id = this.save.glb;
    if (!id || !this.glb || !this.glb.paints[0]) return;
    this.glb.paints[0].albedoColor = Color3.FromHexString(hex);
    this.save.glbPaints = { ...(this.save.glbPaints ?? {}), [id]: hex };
    this.persist();
  }

  // ───────────────────────────── settings & screens ─────────────────────────────

  applyQuality(id: QualityId) {
    const q = (this.quality = QUALITY[id]);
    this.renderScaleAdj = 1;
    this.cap30 = false;
    this.resize();
    const casters = [...this.world.casters, ...this.car.meshes, ...this.rivalPool.flatMap((r) => r.model.meshes), ...this.traffic.npcs.flatMap((n) => n.node.getChildMeshes() as Mesh[])];
    this.weather.setShadowSize(q.shadows, casters);
    for (const m of this.world.receivers) m.receiveShadows = q.shadows > 0;
    this.effects.setScale(q.particles);
    this.pedestrians?.setCount(q.id === "low" ? 6 : q.id === "medium" ? 10 : q.id === "high" ? 16 : 20);
    this.world.setCityDetail(q.id !== "low" && q.id !== "medium");
    for (const p of [this.car, ...this.rivalPool.map((r) => r.model)]) p.paint.clearCoat.isEnabled = q.clearCoat;
    this.world.roadMat.albedoTexture!.anisotropicFilteringLevel = q.anisotropy;

    this.pipeline?.dispose();
    this.pipeline = null;
    this.blur?.dispose(this.rig.camera);
    this.blur = null;
    if (this.ssao) {
      this.ssao.dispose();
      this.ssao = null;
    }
    if (this.ssr) {
      this.ssr.dispose();
      this.ssr = null;
    }
    const img = this.scene.imageProcessingConfiguration;
    img.toneMappingEnabled = true;
    img.toneMappingType = 1; // ACES HDR-style filmic curve
    img.vignetteEnabled = true;
    img.vignetteWeight = 1.6;
    img.contrast = q.grade ? 1.18 : 1;
    if (q.bloom) {
      const p = new DefaultRenderingPipeline("fx", false, this.scene, [this.rig.camera]);
      p.fxaaEnabled = true;
      p.bloomEnabled = true;
      p.bloomThreshold = 0.82;
      p.bloomWeight = 0.28;
      p.bloomKernel = q.id === "high" ? 48 : 32;
      p.bloomScale = 0.4;
      p.chromaticAberrationEnabled = q.id === "high";
      p.chromaticAberration.aberrationAmount = 0;
      p.chromaticAberration.radialIntensity = 1;
      if (q.msaa > 0) p.samples = q.msaa; // hardware MSAA on top of FXAA
      this.pipeline = p;
    }
    // ambient occlusion grounds the cars and buildings (WebGL2 only)
    if (q.ssao && this.engine!.webGLVersion >= 2) {
      const p = new SSAO2RenderingPipeline("ssao", this.scene, 0.75, [this.rig.camera]);
      p.radius = 1.4;
      p.totalStrength = 0.85;
      p.samples = q.id === "extreme" ? 32 : 16;
      p.maxZ = q.viewDistance;
      this.ssao = p;
    }
    // screen-space reflections: wet asphalt & glossy paint mirror the world
    if (q.ssr && this.engine!.webGLVersion >= 2) {
      const p = new SSRRenderingPipeline("ssr", this.scene, [this.rig.camera]);
      p.thickness = 0.4;
      p.selfCollisionNumSkip = 2;
      p.enableSmoothReflections = true;
      p.strength = 0.55;
      p.reflectivityThreshold = 0.06;
      this.ssr = p;
    }
    if (q.blur) {
      Effect.ShadersStore.speedBlurFragmentShader = `precision highp float; varying vec2 vUV; uniform sampler2D textureSampler; uniform float amount;
        void main(){ vec2 d=vUV-vec2(0.5,0.52); float w=smoothstep(0.12,0.65,length(d))*amount; vec4 c=vec4(0.0);
        for(int i=0;i<7;i++){ c+=texture2D(textureSampler, vUV-d*w*float(i)/7.0); } gl_FragColor=c/7.0; }`;
      this.blur = new PostProcess("speedBlur", "speedBlur", ["amount"], null, 1, this.rig.camera);
      this.blur.onApply = (e) => e.setFloat("amount", this.blurAmount);
    }
  }

  /** Routes music: the user's streamed songs by default, procedural synth as
   *  a settings choice or automatic fallback. Race scenes duck the music. */
  setMusicScene(scene: MusicScene) {
    this.musicScene = scene;
    this.audio.setMusicScene(scene);
    const vol = this.save.settings.music ?? 0.45;
    const useDeck = this.save.settings.musicSrc === "dropbox" && !this.music.exhausted;
    this.audio.setMusicVolume(useDeck ? 0 : vol);
    if (scene === "off" || !useDeck) {
      this.music.stop();
      this.music.setScene(scene);
    } else {
      this.music.setScene(scene);
      this.music.setVolume(vol * (scene === "race" ? 0.42 : 0.85));
      this.music.start();
    }
  }

  applySettings(s: Settings) {
    const prevQ = this.save.settings.quality;
    this.input.deadzone = s.deadzone ?? 0.02;
    this.reduceMotion = !!s.reduceMotion;
    this.audio.setMusicVolume(s.music ?? 0.45);
    this.save.settings = { ...s };
    this.setMusicScene(this.musicScene);
    this.audio.setVolume(s.volume, s.ambience, s.muted);
    const want = s.quality === "auto" ? detectQuality() : s.quality;
    if (want !== this.quality.id || (prevQ !== s.quality && this.renderScaleAdj !== 1)) this.applyQuality(want);
    this.rig.mode = s.camera;
    this.applyCameraVisibility();
    if (this.weather && this.screen !== "garage" && !this.session?.mission) this.weather.set(s.weather === "dynamic" ? WEATHER_CYCLE[this.weatherIndex] : s.weather, this.screen === "menu" && !this.scene.isReady());
    this.persist();
  }

  private persist() {
    writeSave(this.save);
    this.events.save(structuredClone(this.save));
  }

  resetProgress() {
    const settings = this.save.settings;
    this.save = { ...freshSave(), settings };
    this.makeCar();
    this.persist();
  }

  selectCar(id: string) {
    const spec = CARS.find((c) => c.id === id);
    if (!spec) return;
    if (!this.save.unlocked.includes(id)) return;
    this.save.car = id;
    this.makeCar();
    this.persist();
  }

  /** Show a car in the garage without owning it yet. */
  previewCar(id: string) {
    const real = this.save.car;
    this.save.car = id;
    this.makeCar();
    this.save.car = real;
  }

  buyCar(id: string) {
    const spec = CARS.find((c) => c.id === id);
    if (!spec || this.save.unlocked.includes(id) || this.save.credits < spec.price) return false;
    this.save.credits -= spec.price;
    this.save.unlocked.push(id);
    pushTx(this.save, `Purchased ${spec.name}`, -spec.price);
    this.audio.chime();
    this.selectCar(id);
    return true;
  }

  setPaint(carId: string, color: string) {
    this.save.paints[carId] = color;
    this.car.paint.albedoColor = Color3.FromHexString(color).toLinearSpace();
    this.persist();
  }

  /** Purchase the next level of a tuning category for an owned car. */
  upgradeCar(carId: string, category: UpgradeId): boolean {
    const spec = CARS.find((c) => c.id === carId);
    if (!spec || !this.save.unlocked.includes(carId) || !(category in UPGRADE_META)) return false;
    const levels = sanitizeLevels(this.save.upgrades[carId] ?? emptyLevels());
    const current = clampLevel(levels[category]);
    if (current >= MAX_LEVEL) return false;
    const cost = upgradeCost(category, current + 1);
    if (!Number.isFinite(cost) || this.save.credits < cost) return false;
    this.save.credits -= cost;
    levels[category] = current + 1;
    this.save.upgrades[carId] = levels;
    pushTx(this.save, `${spec.name} · ${UPGRADE_META[category].label} Lv ${current + 1}`, -cost);
    this.audio.chime();
    this.events.banner({ text: `${UPGRADE_META[category].label.toUpperCase()} LV ${current + 1}`, tone: "good" });
    if (this.save.car === carId) this.makeCar();
    this.persist();
    return true;
  }

  /** Reset all tuning on an owned car, refunding 70% of credits invested. */
  resetUpgrades(carId: string): number {
    if (!this.save.unlocked.includes(carId)) return 0;
    const levels = sanitizeLevels(this.save.upgrades[carId] ?? emptyLevels());
    const refund = resetRefund(levels);
    if (refund <= 0) return 0;
    this.save.credits += refund;
    this.save.upgrades[carId] = emptyLevels();
    pushTx(this.save, `${CARS.find((c) => c.id === carId)?.name ?? carId} · tuning reset`, refund);
    this.audio.chime();
    this.events.banner({ text: `TUNING RESET  +◈ ${refund.toLocaleString()}`, tone: "good" });
    if (this.save.car === carId) this.makeCar();
    this.persist();
    return refund;
  }

  private clearSession() {
    this.session = null;
    for (const r of this.rivals) {
      r.model.root.setEnabled(false);
      r.blob.setEnabled(false);
    }
    this.rivals = [];
    this.gate.setEnabled(false);
    this.effects.reset();
    this.input.clear();
    this.input.driving = false;
    this.hitCooldown.clear();
  }

  private showWorld(on: boolean) {
    this.world.root.setEnabled(on);
    this.showroom.setEnabled(!on);
  }

  toMenu(instant = false) {
    const fromGarage = this.screen === "garage";
    this.screen = "menu";
    this.clearSession();
    if (this.save.car) this.makeCar();
    this.showWorld(true);
    this.vehicle.place(fromGarage ? this.vehicle.s : 60, 6);
    if (fromGarage || this.world.inTunnel(this.vehicle.s)) this.vehicle.place(60, 6);
    this.syncCar(0);
    this.traffic.clear();
    this.traffic.populate(Math.round(this.quality.traffic * 0.6), this.vehicle.s);
    this.pedestrians?.populate(this.vehicle.s);
    const w = this.save.settings.weather;
    this.weather.set(w === "dynamic" ? "monsoon" : w, instant || fromGarage);
    this.applyCameraVisibility();
  }

  toGarage() {
    this.screen = "garage";
    this.clearSession();
    this.traffic.clear();
    this.showWorld(false);
    this.weather.set("studio", true);
    this.vehicle.place(60, 0);
    this.orbit.angle = 2.5;
    this.applyCameraVisibility();
  }

  start(mode: ModeId, missionIndex = 0) {
    this.audio.unlock();
    this.music.unlock();
    this.recorder.reset();
    this.clearSession();
    this.showWorld(true);
    this.makeCar();
    const track = this.world.track;
    const s0 = mode === "drift" ? track.sAt(3.2) : 40;
    this.vehicle.place(s0, 2);
    this.lastS = this.vehicle.s;
    const session = (this.session = new Session(mode, missionIndex, mode === "timetrial" ? track.length / 4 : track.length, this.save));
    session.banner = (b) => this.events.banner(b);
    session.sound = (s) => this.audio[s]();
    this.screen = "playing";
    this.input.driving = true;

    const m = session.mission;
    const setting = this.save.settings.weather;
    this.weatherIndex = 0;
    this.weatherTimer = 0;
    this.weather.set(m ? m.weather : setting === "dynamic" ? "monsoon" : setting, true);

    this.traffic.clear();
    this.traffic.populate(Math.round(this.quality.traffic * session.density), s0);
    this.pedestrians.populate(s0);
    // keep the launch area clear
    for (const n of this.traffic.npcs) {
      const rel = track.delta(s0, n.s);
      if (n.active && rel > -25 && rel < 70) n.s = track.wrap(n.s + 110);
    }

    if (m && m.rivals) {
      this.rivals = this.rivalPool.slice(0, m.rivals);
      this.rivals.forEach((r, i) => {
        const ahead = 7 + Math.floor(i / 2) * 8;
        r.lane = r.d = i % 2 ? 2 : 6;
        r.s = track.wrap(s0 + ahead);
        r.dist = ahead;
        r.v = 0;
        r.finished = 0;
        r.stun = 0;
        r.pace = m.skill * (0.95 + i * 0.028) + 0.06;
        r.model.root.setEnabled(true);
        r.blob.setEnabled(true);
      });
      updateRivals(this.rivals, this.traffic, this.world, 0.016, s0, 2, 0, 0, 0, RIVAL_REFERENCE, false);
    }
    this.countdown = 3.2;
    this.endTimer = 0;
    this.boostWas = false;
    this.rig.snap(this.vehicle.heading);
    this.applyCameraVisibility();
    this.syncCar(0);
    this.rig.update(1, this.vehicle, this.car, track);
    this.audio.beep();
  }

  restart() {
    if (this.session) this.start(this.session.mode, this.session.missionIndex);
  }

  setPaused(p: boolean) {
    if (p && this.screen === "playing") {
      this.screen = "paused";
      this.input.clear();
      this.input.driving = false;
    } else if (!p && this.screen === "paused") {
      this.screen = "playing";
      this.input.driving = true;
      this.lastFrame = performance.now();
    }
  }

  cycleCamera() {
    if (this.screen !== "playing") return;
    const next = (this.rig.mode + 1) % CAMERA_NAMES.length;
    this.rig.setMode(next);
    this.save.settings.camera = next;
    this.applyCameraVisibility();
    this.audio.ui();
    this.persist();
  }

  private applyCameraVisibility() {
    if (!this.car) return;
    const inside = (this.screen === "playing" || this.screen === "paused" || this.screen === "result") && this.rig.mode === 2;
    this.car.interior.setEnabled(inside);
    for (const m of this.car.glassMeshes) m.setEnabled(!inside);
  }

  /** Enters the cinematic replay of the last race (result screen). */
  startReplay(): boolean {
    if (this.recorder.length < 45) return false;
    this.screen = "replay";
    this.replay = { t: 0 };
    this.input.clear();
    this.input.driving = false;
    this.gate.setEnabled(false);
    this.applyCameraVisibility();
    return true;
  }

  /** Leaves the replay and returns to the result screen. */
  endReplay() {
    this.replay = null;
    this.screen = "result";
    this.applyCameraVisibility();
  }

  /** Drives the car from recorded samples with a slow cinematic orbit camera. */
  private stepReplay(dt: number) {
    if (!this.replay) return;
    const f = this.recorder.sample(this.replay.t);
    if (!f) return this.endReplay();
    this.replay.t += dt * 0.9;
    if (this.replay.t > this.recorder.duration) this.replay.t = 0;
    const v = this.vehicle;
    v.s = f.s;
    v.d = f.d;
    v.heading = f.h;
    v.steer = f.st;
    v.vf = f.sp;
    v.roll = f.roll;
    v.pitch = f.pitch;
    v.heave = f.heave;
    v.boosting = f.bo > 0.5;
    this.syncCar(dt);
    const c = this.car.root.position;
    const a = this.time * 0.3;
    const r = 10.5;
    const cam = this.rig.camera;
    cam.position.set(c.x + Math.sin(a) * r, c.y + 2.7 + Math.sin(this.time * 0.25) * 0.7, c.z + Math.cos(a) * r);
    cam.setTarget(new Vector3(c.x, c.y + 0.55, c.z));
    cam.fov = 0.95;
  }

  resetCar() {
    if (this.screen !== "playing" || this.countdown > 0) return;
    const v = this.vehicle;
    const s = v.s;
    v.place(s, 2);
    this.lastS = v.s;
    this.rig.snap(v.heading);
    for (const n of this.traffic.npcs) {
      const r = this.world.track.delta(s, n.s);
      if (n.active && r > -30 && r < 30 && n.d > 0) n.s = this.world.track.wrap(s + 90 + Math.random() * 60);
    }
    this.events.banner({ text: "CAR RESET", tone: "info" });
  }

  setMinimap(c: HTMLCanvasElement | null) {
    this.minimap = c;
  }

  // ───────────────────────────── frame loop ─────────────────────────────

  private frame = () => {
    const now = performance.now();
    let dt = (now - this.lastFrame) / 1000;
    if (this.cap30) {
      this.skipAccum = dt;
      if (this.skipAccum < 1 / 31) return;
    }
    this.lastFrame = now;
    dt = Math.min(dt, 0.1);
    if (dt <= 0) return;
    this.monitor(dt);
    this.update(dt);
    this.scene.render();
  };

  private update(dt: number) {
    const paused = this.screen === "paused";
    if (!paused) this.time += dt;
    const v = this.vehicle;
    const playing = this.screen === "playing";

    if (playing || this.screen === "result") this.drive(dt);
    else if (this.screen === "replay") this.stepReplay(dt);
    else if (this.screen === "menu") {
      this.traffic.update(dt, v.s, [{ s: v.s, d: v.d, v: 0, len: 4.5 }], 1);
      this.pedestrians.update(dt, v.s);
      this.orbit.idle += dt;
      if (!this.orbit.drag) this.orbit.angle += dt * 0.12;
      const a = v.heading + this.orbit.angle;
      const cam = this.rig.camera;
      cam.position.set(v.x + Math.sin(a) * 7.6, v.y + 1.9 + Math.sin(this.time * 0.2) * 0.35, v.z + Math.cos(a) * 7.6);
      // frame the car to the right of the menu
      const side = window.innerWidth > window.innerHeight ? 2.1 : 0;
      cam.setTarget(new Vector3(v.x - Math.cos(a) * -side, v.y + 0.7, v.z + Math.sin(a) * -side));
      cam.fov = 0.82;
    } else if (this.screen === "garage") {
      if (!this.orbit.drag) this.orbit.angle += dt * 0.35;
      this.car.root.position.set(0, SHOWROOM_Y, 0);
      this.car.root.rotation.set(0, 0.6, 0);
      this.carBlob.position.set(0, SHOWROOM_Y + 0.015, 0);
      this.carBlob.rotation.set(0, 0.6, 0);
      const wide = window.innerWidth > window.innerHeight;
      const r = wide ? 8.2 : 11;
      const cam = this.rig.camera;
      cam.position.set(Math.sin(this.orbit.angle) * r, SHOWROOM_Y + 2.1, Math.cos(this.orbit.angle) * r);
      const shift = wide ? 1.7 : 0;
      cam.setTarget(new Vector3(Math.cos(this.orbit.angle) * shift, SHOWROOM_Y + (wide ? 0.45 : -0.9), -Math.sin(this.orbit.angle) * shift));
      cam.fov = 0.72;
    }

    // weather cycle in free modes
    if (!paused && this.save.settings.weather === "dynamic" && playing && !this.session?.mission) {
      this.weatherTimer += dt;
      if (this.weatherTimer > 45) {
        this.weatherTimer = 0;
        this.weatherIndex = (this.weatherIndex + 1) % WEATHER_CYCLE.length;
        this.weather.set(WEATHER_CYCLE[this.weatherIndex]);
      }
    }

    const garage = this.screen === "garage";
    const focus = this.car.root.position;
    const tunnel = !garage && this.world.inTunnel(v.s);
    this.weather.update(dt, this.time, focus, tunnel);
    this.world.updateSignals(this.time);
    if (!garage) this.world.cull(this.rig.camera.position.x, this.rig.camera.position.z, this.quality.viewDistance);

    const night = garage ? 0 : this.weather.night;
    const lights = night > 0.3 || tunnel;
    this.beam.setEnabled(lights);
    this.effects.beamMat.alpha = 0.34 * Math.max(night, tunnel ? 0.6 : 0);
    this.headlight.setEnabled(lights && this.quality.id !== "low");
    this.headlight.intensity = lights ? 900 * Math.max(night, 0.5) : 0;
    this.car.head.emissiveColor.set(lights ? 1 : 0.75, lights ? 1 : 0.8, lights ? 0.95 : 0.85);
    // rain beads on the bodywork: tighter highlights and stronger reflections
    const wetBody = garage ? 0 : this.weather.wet;
    this.car.paint.roughness = 0.26 - wetBody * 0.17;
    this.car.paint.environmentIntensity = 1.15 + wetBody * 0.55;
    const brake = v.braking && playing;
    this.car.tail.emissiveColor.set(brake ? 1 : lights ? 0.6 : 0.34, brake ? 0.08 : 0.02, brake ? 0.05 : 0.025);

    if (!paused) {
      this.effects.weather(this.rig.camera.position, new Vector3(v.vx, 0, v.vz), garage ? 0 : this.weather.wet, tunnel);
    }
    this.scene.particlesEnabled = !paused;
    this.effects.flush();

    const k = Math.min(1, v.speed / v.stats.topSpeed);
    const goal = playing ? Math.max(0, k - 0.55) * 0.07 + (v.boosting ? 0.04 : 0) : 0;
    this.blurAmount += (goal - this.blurAmount) * Math.min(1, dt * 6);
    if (this.pipeline?.chromaticAberrationEnabled) this.pipeline.chromaticAberration.aberrationAmount = playing && v.boosting ? 22 : 0;

    this.audio.update(dt, {
      active: playing,
      rpm: v.rpm,
      throttle: this.input.is("gas") ? 1 : 0,
      slip: v.slip,
      nitro: v.boosting,
      speed: v.speed,
      rain: !garage && (this.weather.target === "rain" || this.weather.target === "monsoon") ? 1 : 0,
      tone: this.engineTone,
    });

    this.hudTimer -= dt;
    if (this.hudTimer <= 0 && (playing || this.screen === "result")) {
      this.hudTimer = 0.05;
      this.emitHud();
      this.drawMinimap();
    }
  }

  private drive(dt: number) {
    const v = this.vehicle;
    const track = this.world.track;
    const session = this.session!;
    const counting = this.countdown > 0;
    if (counting) {
      const before = Math.ceil(this.countdown - 0.2);
      this.countdown -= dt;
      const after = Math.ceil(this.countdown - 0.2);
      if (after < before && after >= 0) this.audio.beep(after === 0);
    } else if (this.countdown > -1) this.countdown -= dt;
    const over = !!session.done;
    const inp = this.input;
    const controls: Controls = {
      throttle: !counting && !over && inp.is("gas") ? 1 : 0,
      brake: over ? 0.5 : inp.is("brake") ? 1 : 0,
      steer: over || counting ? 0 : inp.steerValue(dt),
      drift: !over && inp.is("drift"),
      nitro: !counting && !over && inp.is("nitro"),
      reverse: !over && inp.is("reverse") ? 1 : 0,
    };
    if (counting) controls.brake = 0;

    // brake / handbrake lamp glow — tail material brightens under braking
    const braking = controls.brake > 0 || controls.drift;
    const tail = this.car.tail;
    if (braking) tail.emissiveColor.set(0.95, 0.14, 0.18);
    else tail.emissiveColor.set(0.44, 0.02, 0.05);

    this.accumulator = Math.min(this.accumulator + dt, 0.1);
    let shifted = false;
    let wall = 0;
    while (this.accumulator >= STEP) {
      this.accumulator -= STEP;
      if (!counting) v.step(STEP, controls, this.weather.wet, this.save.settings.sensitivity);
      shifted ||= v.shifted && !counting;
      wall = Math.max(wall, v.wallHit);
      this.collide();
    }
    if (counting && inp.is("gas")) v.rpm += (0.85 - v.rpm) * Math.min(1, dt * 5);
    else if (counting) v.rpm += (0.2 - v.rpm) * Math.min(1, dt * 3);
    if (shifted && v.speed > 4) this.audio.shift();
    if (v.boosting && !this.boostWas) this.audio.nitroStart();
    this.boostWas = v.boosting;

    // city collision: breakable shoulder props + static footprint guard
    const city = this.world.cityHit(v.x, v.z);
    if (city === "break") {
      const p = new Vector3(v.x, v.y + 0.45, v.z);
      this.effects.spark(p, 0.7);
      this.audio.crash(0.45);
      if (!this.reduceMotion) this.rig.shake = Math.min(1.3, this.rig.shake + 0.18);
    } else if (city === "wall") {
      wall = Math.max(wall, 2.6);
    }

    this.wallCooldown -= dt;
    if (wall > 2.5) {
      const p = new Vector3(v.x + Math.cos(v.heading) * Math.sign(v.d), v.y + 0.5, v.z - Math.sin(v.heading) * Math.sign(v.d));
      this.effects.spark(p, wall);
      if (this.wallCooldown <= 0) {
        this.wallCooldown = 0.4;
        this.impact(wall);
      }
    }

    const advance = counting ? 0 : track.delta(this.lastS, v.s);
    this.lastS = v.s;

    // traffic, density ramps with the session
    const want = Math.round(this.quality.traffic * session.density);
    this.traffic.count = Math.min(want, this.traffic.npcs.length);
    const obstacles: Obstacle[] = [{ s: v.s, d: v.d, v: v.vf * Math.cos(v.heading - track.at(v.s).heading), len: 4.5 }];
    for (const r of this.rivals) obstacles.push({ s: r.s, d: r.d, v: r.v, len: 4.5 });
    this.traffic.update(dt, v.s, obstacles, 1);
    this.pedestrians.update(dt, v.s);

    if (this.rivals.length) {
      updateRivals(this.rivals, this.traffic, this.world, dt, v.s, v.d, session.distance, session.elapsed, session.finishDistance, RIVAL_REFERENCE, !counting);
      // the classification freezes the moment the player finishes
      if (!session.done) session.position = 1 + this.rivals.filter((r) => (r.finished ? true : r.dist > session.distance)).length;
      for (const r of this.rivals) r.model.tail.emissiveColor.set(0.4, 0.02, 0.02);
    }

    this.passes(dt);

    // crest-launch airtime: a sharp slope drop at speed leaves the car briefly weightless
    const ty = track.at(v.s).y;
    if (!counting && !over && v.y - ty > 0.14 && v.vf > 18) {
      if (!this.airArm) {
        this.airArm = true;
        // ballistic estimate from the launch slope (only genuinely sharp crests qualify)
        this.airT = Math.max(0, (2 * v.vf * Math.max(0, this.prevSlope)) / 9.81);
      }
    } else if (this.airArm) {
      this.airArm = false;
      if (this.airT >= 0.25) {
        this.session?.airtime(Math.min(1.2, this.airT));
        if (!this.reduceMotion) this.rig.shake = Math.min(1.2, this.rig.shake + Math.min(0.7, this.airT));
      }
      this.airT = 0;
    }
    this.prevSlope = track.at(v.s).slope;

    if (!counting && !over) {
      session.update(dt, advance, v.speed, v.drifting, v.driftAngle);
      if (v.drifting && v.speed > 10) v.refill(dt * v.stats.nitroDrift);
      if (v.stuckTime > 4) this.resetCar();
      if (session.done) this.persist();
      // capture the cinematic replay while the race is live
      const rec: ReplayFrame = { s: v.s, d: v.d, h: v.heading, st: v.steer, sp: v.vf, bo: v.boosting ? 1 : 0, roll: v.roll, pitch: v.pitch, heave: v.heave };
      this.recorder.record(dt, rec);
    }
    if (session.done && this.screen === "playing") {
      this.endTimer += dt;
      if (this.endTimer > 1.4) {
        this.screen = "result";
        this.input.clear();
        this.input.driving = false;
        this.events.result(session.done);
      }
    }

    this.syncCar(dt);
    this.rig.update(dt, v, this.car, track);
    this.updateEffects();
    this.updateGate();
    for (const [key, t] of this.hitCooldown) {
      if (t - dt <= 0) this.hitCooldown.delete(key);
      else this.hitCooldown.set(key, t - dt);
    }
  }

  private impact(strength: number) {
    const stats = this.vehicle.stats;
    const effective = Math.max(0, strength - stats.crashThreshold) * (1 - stats.armor);
    if (!this.reduceMotion) this.rig.shake = Math.min(1.6, this.rig.shake + effective * 0.09);
    this.audio.crash(effective);
    this.session?.crash(effective);
    navigator.vibrate?.(Math.min(120, effective * 8));
  }

  /** Capsule-vs-capsule contacts built from overlapping circles, resolved with impulses. */
  private collide() {
    const v = this.vehicle;
    const track = this.world.track;
    const contact = (ox: number, oz: number, heading: number, len: number, wid: number) => {
      const fx = Math.sin(v.heading);
      const fz = Math.cos(v.heading);
      const hx = Math.sin(heading);
      const hz = Math.cos(heading);
      const r2 = wid / 2;
      const n2 = Math.max(2, Math.ceil(len / wid) + 1);
      let depth = 0;
      let nx = 0;
      let nz = 0;
      for (const a of [-1.3, 0, 1.3])
        for (let j = 0; j < n2; j++) {
          const b = -len / 2 + r2 + ((len - wid) * j) / (n2 - 1);
          const dx = v.x + fx * a - (ox + hx * b);
          const dz = v.z + fz * a - (oz + hz * b);
          const dist = Math.hypot(dx, dz);
          const pen = 0.94 + r2 - dist;
          if (pen > depth && dist > 0.001) {
            depth = pen;
            nx = dx / dist;
            nz = dz / dist;
          }
        }
      return depth > 0 ? { depth, nx, nz } : null;
    };
    const resolve = (key: object, c: { depth: number; nx: number; nz: number }, ovx: number, ovz: number, mass: number) => {
      const mp = 1.4;
      const share = mass / (mass + mp);
      v.x += c.nx * c.depth * share;
      v.z += c.nz * c.depth * share;
      const vn = (v.vx - ovx) * c.nx + (v.vz - ovz) * c.nz;
      let dvx = 0;
      let dvz = 0;
      if (vn < 0) {
        const j = (-1.25 * vn) / (1 / mp + 1 / mass);
        v.vx += (j / mp) * c.nx;
        v.vz += (j / mp) * c.nz;
        dvx = -(j / mass) * c.nx;
        dvz = -(j / mass) * c.nz;
        v.yawRate += (Math.sin(v.heading) * c.nz - Math.cos(v.heading) * c.nx) * Math.min(1.2, -vn * 0.05);
        if (!this.hitCooldown.has(key) && -vn > 2) {
          this.hitCooldown.set(key, 0.8);
          this.impact(-vn);
          this.effects.spark(new Vector3(v.x - c.nx, v.y + 0.6, v.z - c.nz), -vn);
          // nitro shunt into the back of a vehicle: arcade takedown
          const fwdDot = c.nx * Math.sin(v.heading) + c.nz * Math.cos(v.heading);
          if (-vn > 13 && v.boosting && fwdDot < -0.45) {
            this.session?.takedown();
            v.refill(this.vehicle.stats.nitro * 0.3);
            if (!this.reduceMotion) this.rig.shake = Math.min(1.8, this.rig.shake + 0.5);
          }
        }
      }
      return { dvx, dvz, push: c.depth * (1 - share) };
    };

    for (const n of this.traffic.npcs) {
      if (!n.active || Math.abs(track.delta(v.s, n.s)) > 14) continue;
      const p = track.at(n.s, n.d);
      const c = contact(p.x, p.z, p.heading, n.len, n.wid);
      if (!c) continue;
      const tx = Math.sin(p.heading);
      const tz = Math.cos(p.heading);
      const r = resolve(n, c, tx * n.v * n.dir, tz * n.v * n.dir, n.mass);
      n.v = Math.max(0, n.v + (r.dvx * tx + r.dvz * tz) * n.dir);
      const lat = -(c.nx * tz - c.nz * tx);
      n.d = Math.max(-8, Math.min(8, n.d + lat * r.push + (r.dvx * tz - r.dvz * tx) * 0.04));
      n.s = track.wrap(n.s - (c.nx * tx + c.nz * tz) * r.push);
      if (Math.abs(r.dvx) + Math.abs(r.dvz) > 2) {
        n.stun = 1.2;
        n.yaw = Math.max(-0.5, Math.min(0.5, n.yaw + lat * 0.12 * n.dir));
      }
      n.near = -1;
    }
    for (const rv of this.rivals) {
      if (Math.abs(track.delta(v.s, rv.s)) > 9) continue;
      const p = track.at(rv.s, rv.d);
      const c = contact(p.x, p.z, p.heading, 4.5, 1.95);
      if (!c) continue;
      const tx = Math.sin(p.heading);
      const tz = Math.cos(p.heading);
      const r = resolve(rv, c, tx * rv.v, tz * rv.v, 1.4);
      rv.v = Math.max(0, rv.v + (r.dvx * tx + r.dvz * tz));
      rv.d = Math.max(-8, Math.min(8, rv.d - (c.nx * tz - c.nz * tx) * r.push));
      if (Math.abs(r.dvx) + Math.abs(r.dvz) > 4) rv.stun = 0.8;
    }
  }

  /** Detect overtakes, near misses and slipstream as vehicles slip past. */
  private passes(dt: number) {
    const v = this.vehicle;
    const track = this.world.track;
    const forward = v.vf > 8 && Math.cos(v.heading - track.at(v.s).heading) > 0.5;
    this.drafting = false;
    for (const n of this.traffic.npcs as Npc[]) {
      if (!n.active) continue;
      const rel = track.delta(v.s, n.s);
      if (!n.passed && rel < 0 && rel > -20) {
        n.passed = true;
        if (!forward || this.session!.done) continue;
        if (n.dir > 0) this.session!.overtake();
        const gap = Math.abs(n.d - v.d) - (NPC_SIZE[n.kind].wid + 1.96) / 2;
        if (n.near >= 0 && gap < 1.7 && v.speed + -n.v * n.dir > 9) {
          this.session!.nearMiss(n.dir < 0);
          v.refill(n.dir < 0 ? v.stats.nitroNearMiss : v.stats.nitroOvertake);
        }
      } else if (rel > 20) {
        n.passed = false;
        n.near = 99;
      }
      // slipstream: tuck in right behind a vehicle to siphon nitro charge
      if (!this.drafting && n.dir > 0 && rel > 3 && rel < 16 && Math.abs(n.d - v.d) < 2.9 && v.vf > 20 && v.vf - n.v > 4) {
        this.drafting = true;
      }
    }
    if (this.drafting) {
      v.refill(dt * 2.6);
      this.draftT += dt;
      if (this.draftT > 1.4 && this.draftCue <= 0) {
        this.draftCue = 5;
        this.session?.banner({ text: "SLIPSTREAM — NITRO CHARGING", tone: "info" });
      }
    } else this.draftT = Math.max(0, this.draftT - dt * 2);
    this.draftCue -= dt;
  }

  private syncCar(dt: number) {
    const v = this.vehicle;
    const car = this.car;
    const pitch = -Math.atan(v.slope);
    car.root.position.set(v.x, v.y, v.z);
    car.root.rotation.set(pitch, v.heading, 0);
    car.chassis.position.y = v.heave;
    car.chassis.rotation.set(v.pitch, 0, v.roll);
    car.wheels.forEach((w, i) => {
      w.spin.rotation.x = v.wheelSpin;
      if (i < 2) w.steer.rotation.y = (v.steer * 0.5) / (1 + Math.abs(v.vf) / 60);
      // each corner follows the body load
      const side = i % 2 ? 1 : -1;
      const end = i < 2 ? 1 : -1;
      w.steer.position.y = car.shape.wheelR - Math.max(-0.05, Math.min(0.05, (side * v.roll + end * -v.pitch) * 0.35 + v.heave * 0.4));
    });
    car.steeringWheel.rotation.z = -v.steer * 1.8;
    if (this.glb) {
      for (const w of this.glb.wheels) {
        w.node.rotation.x = v.wheelSpin;
        if (w.front) w.node.rotation.y = v.steer * 0.5;
      }
    }
    // shift lights: 1-5 green, 6-8 amber, 9 red at the limiter
    const lit = Math.round(Math.min(1.05, Math.max(0, v.rpm)) * 9);
    car.rpmLeds.forEach((m, i) => {
      if (i < lit) m.diffuseColor.set(i < 5 ? 0.2 : i < 8 ? 0.85 : 1, i < 5 ? 0.9 : 0.45, i < 5 ? 0.35 : 0.1);
      else m.diffuseColor.set(0.08, 0.09, 0.11);
    });
    this.carBlob.position.set(v.x, v.y + 0.07, v.z);
    this.carBlob.rotation.set(pitch, v.heading, 0);
    const fx = Math.sin(v.heading);
    const fz = Math.cos(v.heading);
    this.beam.position.set(v.x + fx * 13, v.y + 0.11 + v.slope * 13, v.z + fz * 13);
    this.beam.rotation.set(pitch, v.heading, 0);
    this.headlight.position.set(v.x + fx * 2.4, v.y + 1.1, v.z + fz * 2.4);
    this.headlight.direction.set(fx, -0.16 + v.slope, fz);
    if (dt === 0) car.root.computeWorldMatrix(true);
  }

  private updateEffects() {
    const v = this.vehicle;
    const car = this.car;
    const fx = Math.sin(v.heading);
    const fz = Math.cos(v.heading);
    const at = (side: number, z: number, y: number) => new Vector3(v.x + fz * side + fx * z, v.y + y + v.slope * z, v.z - fx * side + fz * z);
    const rear = car.shape.rear;
    const tyres = [at(-0.85, rear, 0.15), at(0.85, rear, 0.15)];
    const smoking = v.slip > 0.3 && v.speed > 4;
    this.effects.tyres(tyres, smoking ? v.slip : 0, this.weather.wet);
    ([0, 1] as const).forEach((i) => this.effects.mark(i, v.slip > 0.28 && v.speed > 4 ? at(i ? 0.85 : -0.85, rear, 0) : null, v.heading));
    const tail = -car.shape.length / 2 - 0.15;
    this.effects.nitro([at(-0.42, tail, 0.42), at(0.42, tail, 0.42)], new Vector3(-fx, 0, -fz), v.boosting, v.speed);
    this.effects.roadDust(at(0, rear - 0.6, 0.1), v.speed, Math.abs(v.d) > 7.8 && v.speed > 12);
  }

  private updateGate() {
    const s = this.session;
    if (!s || s.done) return this.gate.setEnabled(false);
    let target = 0;
    if (s.checkpointEvery) target = (s.checkpoint + 1) * s.checkpointEvery;
    else if (s.finishDistance) target = s.finishDistance;
    const ahead = target - s.distance;
    if (!target || ahead > 350 || ahead < -5) return this.gate.setEnabled(false);
    const p = this.world.track.at(this.vehicle.s + ahead);
    this.gate.position.set(p.x, p.y, p.z);
    this.gate.rotation.y = p.heading;
    this.gate.setEnabled(true);
  }

  private emitHud() {
    const v = this.vehicle;
    const s = this.session!;
    const track = this.world.track;
    this.events.hud({
      speed: Math.round(Math.abs(v.vf) * 3.6),
      gear: v.vf < -0.5 ? "R" : Math.abs(v.vf) < 0.5 ? "N" : String(v.gear),
      rpm: Math.min(1, v.rpm),
      nitro: v.nitro / v.stats.nitro,
      boosting: v.boosting,
      position: s.position,
      racers: this.rivals.length + 1,
      time: s.elapsed,
      timeLeft: s.timed ? Math.max(0, s.timeLeft) : null,
      distance: s.distance,
      score: Math.round(s.score),
      combo: s.combo,
      drift: Math.round(s.driftPending),
      driftMult: s.driftMult,
      objective: s.objective,
      progress: Math.max(0, Math.min(1, s.progress)),
      countdown: this.countdown > 0.2 ? String(Math.ceil(this.countdown - 0.2)) : this.countdown > -0.6 ? "GO" : "",
      wrongWay: v.speed > 5 && v.vf > 0 && Math.cos(v.heading - track.at(v.s).heading) < -0.3,
      drafting: this.drafting,
      steer: v.steer,
      camera: CAMERA_NAMES[this.rig.mode],
      weather: this.weather.target === "studio" ? "day" : this.weather.target,
      fps: Math.round(this.fps),
    });
  }

  private drawMinimap() {
    const c = this.minimap;
    const g = c?.getContext("2d");
    if (!c || !g) return;
    const W = c.width;
    const v = this.vehicle;
    const t = this.world.track;
    const scale = W / 420;
    g.clearRect(0, 0, W, W);
    g.save();
    g.beginPath();
    g.arc(W / 2, W / 2, W / 2 - 2, 0, Math.PI * 2);
    g.fillStyle = "rgba(8,10,18,0.72)";
    g.fill();
    g.clip();
    g.translate(W / 2, W * 0.62);
    g.rotate(-v.heading);
    g.scale(scale, -scale);
    // canvas is y-down: after the flip, (x, z) maps directly with north up before rotation
    g.restore();
    g.save();
    g.beginPath();
    g.arc(W / 2, W / 2, W / 2 - 2, 0, Math.PI * 2);
    g.clip();
    const sh = Math.sin(v.heading);
    const ch = Math.cos(v.heading);
    const map = (x: number, z: number): [number, number] => {
      const dx = x - v.x;
      const dz = z - v.z;
      return [W / 2 + (dx * ch - dz * sh) * scale, W * 0.62 - (dx * sh + dz * ch) * scale];
    };
    const path = (width: number, color: string) => {
      g.beginPath();
      for (let i = 0; i <= t.n; i += 6) {
        const k = i % t.n;
        const [x, y] = map(t.x[k], t.z[k]);
        if (i === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.closePath();
      g.lineWidth = width;
      g.strokeStyle = color;
      g.lineJoin = "round";
      g.stroke();
    };
    path(20 * scale, "rgba(255,255,255,0.2)");
    path(2, "rgba(255,255,255,0.55)");
    const dot = (s: number, d: number, color: string, r: number) => {
      const p = t.at(s, d);
      const [x, y] = map(p.x, p.z);
      g.fillStyle = color;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    };
    for (const n of this.traffic.npcs) if (n.active) dot(n.s, n.d, n.dir > 0 ? "#aab4c4" : "#ffb020", W * 0.017);
    for (const r of this.rivals) dot(r.s, r.d, "#ff3b6b", W * 0.03);
    if (this.gate.isEnabled()) {
      const [x, y] = map(this.gate.position.x, this.gate.position.z);
      g.fillStyle = "#1affd5";
      g.fillRect(x - 6, y - 6, 12, 12);
    }
    g.restore();
    g.fillStyle = "#1affd5";
    g.beginPath();
    g.moveTo(W / 2, W * 0.62 - 10);
    g.lineTo(W / 2 + 7, W * 0.62 + 8);
    g.lineTo(W / 2, W * 0.62 + 4);
    g.lineTo(W / 2 - 7, W * 0.62 + 8);
    g.fill();
  }

  // ───────────────────────────── performance & events ─────────────────────────────

  private monitor(dt: number) {
    this.fps += (1 / Math.max(dt, 0.001) - this.fps) * 0.05;
    if (this.screen !== "playing" || this.save.settings.quality !== "auto") {
      this.fpsTimer = 0;
      return;
    }
    this.fpsTimer += dt;
    if (this.fpsTimer < 4) return;
    this.fpsTimer = 0;
    const limit = this.cap30 ? 24 : 45;
    if (this.fps >= limit) return;
    if (this.renderScaleAdj > 0.65) {
      this.renderScaleAdj -= 0.15;
      this.resize();
    } else if (this.quality.id !== "low") this.applyQuality(this.quality.id === "high" ? "medium" : "low");
    else if (this.fps < 33 && !this.cap30) this.cap30 = true;
  }

  private resize = () => {
    if (!this.engine) return;
    const dpr = Math.min(window.devicePixelRatio || 1, this.quality.maxDpr);
    this.engine.setHardwareScalingLevel(1 / (dpr * this.quality.renderScale * this.renderScaleAdj));
    this.engine.resize();
  };

  private visibility = () => {
    if (document.hidden) {
      this.input.clear();
      if (this.screen === "playing") this.events.pause();
      this.audio.setVolume(this.save.settings.volume, this.save.settings.ambience, true);
    } else {
      this.lastFrame = performance.now();
      this.audio.setVolume(this.save.settings.volume, this.save.settings.ambience, this.save.settings.muted);
    }
  };

  private dragStart = (e: PointerEvent) => {
    if (this.screen === "garage" || this.screen === "menu") {
      this.orbit.drag = true;
      this.orbit.x = e.clientX;
    }
  };
  private dragMove = (e: PointerEvent) => {
    if (!this.orbit.drag) return;
    this.orbit.angle += (e.clientX - this.orbit.x) * 0.008;
    this.orbit.x = e.clientX;
  };
  private dragEnd = () => {
    this.orbit.drag = false;
  };

  dispose() {
    this.disposed = true;
    this.glb?.dispose();
    window.removeEventListener("resize", this.resize);
    document.removeEventListener("visibilitychange", this.visibility);
    window.removeEventListener("pointermove", this.dragMove);
    window.removeEventListener("pointerup", this.dragEnd);
    window.removeEventListener("pointercancel", this.dragEnd);
    this.canvas.removeEventListener("pointerdown", this.dragStart);
    this.input.dispose();
    this.audio.dispose();
    this.music.dispose();
    this.engine?.stopRenderLoop();
    this.scene?.dispose();
    this.engine?.dispose();
  }
}
