import "@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Scene } from "@babylonjs/core/scene";
import type { RawCubeTexture } from "@babylonjs/core/Materials/Textures/rawCubeTexture";
import { environmentTexture } from "./textures";
import type { WeatherId } from "./config";
import type { World } from "./world";

export type SkyId = WeatherId | "studio";

interface Preset {
  sunDir: number[];
  sun: number[];
  sunI: number;
  sky: number[];
  ground: number[];
  hemiI: number;
  top: number[];
  horizon: number[];
  fog: number;
  night: number;
  wet: number;
  envI: number;
  stars: number;
  exposure: number;
}

const PRESETS: Record<SkyId, Preset> = {
  day: { sunDir: [0.4, 0.75, -0.45], sun: [1, 0.95, 0.85], sunI: 3.1, sky: [0.75, 0.83, 1], ground: [0.36, 0.33, 0.3], hemiI: 0.85, top: [0.17, 0.43, 0.82], horizon: [0.68, 0.8, 0.92], fog: 0.0016, night: 0, wet: 0, envI: 0.95, stars: 0, exposure: 1.05 },
  sunset: { sunDir: [-0.75, 0.2, 0.55], sun: [1, 0.55, 0.25], sunI: 3.4, sky: [0.85, 0.62, 0.7], ground: [0.28, 0.2, 0.22], hemiI: 0.75, top: [0.16, 0.18, 0.42], horizon: [0.98, 0.52, 0.34], fog: 0.0021, night: 0.45, wet: 0, envI: 0.9, stars: 0, exposure: 1.1 },
  night: { sunDir: [0.3, 0.8, 0.5], sun: [0.5, 0.65, 1], sunI: 0.65, sky: [0.3, 0.4, 0.72], ground: [0.16, 0.12, 0.14], hemiI: 0.62, top: [0.008, 0.015, 0.05], horizon: [0.09, 0.09, 0.2], fog: 0.0024, night: 1, wet: 0.12, envI: 0.75, stars: 1, exposure: 1.2 },
  rain: { sunDir: [0.2, 0.8, -0.3], sun: [0.75, 0.8, 0.9], sunI: 1.1, sky: [0.66, 0.72, 0.82], ground: [0.24, 0.24, 0.26], hemiI: 0.9, top: [0.2, 0.24, 0.3], horizon: [0.43, 0.48, 0.55], fog: 0.0042, night: 0.55, wet: 1, envI: 1, stars: 0, exposure: 1.05 },
  // the signature Street Rush monsoon night: warm sodium lamps, deep wet reflections
  monsoon: { sunDir: [0.3, 0.75, 0.5], sun: [0.45, 0.55, 0.85], sunI: 0.55, sky: [0.32, 0.4, 0.68], ground: [0.14, 0.12, 0.13], hemiI: 0.6, top: [0.006, 0.012, 0.04], horizon: [0.075, 0.075, 0.16], fog: 0.0031, night: 1, wet: 1, envI: 0.8, stars: 0, exposure: 1.22 },
  studio: { sunDir: [0.5, 0.7, 0.4], sun: [1, 0.97, 0.94], sunI: 4, sky: [0.7, 0.75, 0.9], ground: [0.2, 0.18, 0.2], hemiI: 0.8, top: [0.015, 0.017, 0.03], horizon: [0.09, 0.08, 0.11], fog: 0, night: 0, wet: 0, envI: 1.7, stars: 0, exposure: 1.1 },
};

const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export class Weather {
  hemi: HemisphericLight;
  sun: DirectionalLight;
  shadows: ShadowGenerator | null = null;
  current: Preset = JSON.parse(JSON.stringify(PRESETS.day));
  target: SkyId = "day";
  wet = 0;
  night = 0;
  tunnelShade = 0;
  private dome: Mesh;
  private skyMat: ShaderMaterial;
  private envs = {} as Record<SkyId, RawCubeTexture>;
  private envShown: SkyId = "day";
  private dirty = true;

  constructor(private scene: Scene, private world: World) {
    this.hemi = new HemisphericLight("hemi", new Vector3(0, 1, 0), scene);
    this.sun = new DirectionalLight("sun", new Vector3(-0.4, -0.75, 0.45), scene);
    this.sun.shadowMinZ = 1;
    this.sun.shadowMaxZ = 260;
    this.hemi.specular = new Color3(0.2, 0.2, 0.2);

    for (const id of Object.keys(PRESETS) as SkyId[]) {
      const p = PRESETS[id];
      const studio = id === "studio";
      this.envs[id] = environmentTexture(
        scene,
        studio ? [0.75, 0.78, 0.85] : p.top.map((v, i) => Math.max(v, p.night * 0.06 * (i + 1))),
        studio ? [0.3, 0.3, 0.36] : p.horizon,
        p.ground,
        p.sunDir,
        p.sun.map((v) => v * (studio ? 0.9 : 1 - p.wet * 0.7 - (id === "night" ? 0.6 : 0))),
      );
    }

    this.skyMat = new ShaderMaterial(
      "sky",
      scene,
      {
        vertexSource: `precision highp float; attribute vec3 position; uniform mat4 worldViewProjection; varying vec3 vP;
          void main(){ vP=position; gl_Position=worldViewProjection*vec4(position,1.0); }`,
        fragmentSource: `precision highp float; varying vec3 vP; uniform vec3 top; uniform vec3 horizon; uniform vec3 sunDir; uniform vec3 sunColor; uniform float stars; uniform float cloud; uniform float time;
          float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
          float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
          void main(){
            vec3 d=normalize(vP);
            vec3 c=mix(horizon,top,pow(clamp(d.y,0.0,1.0),0.55));
            float s=max(dot(d,sunDir),0.0);
            c+=sunColor*(pow(s,900.0)*2.0+pow(s,14.0)*0.22)*(1.0-cloud*0.9);
            if(d.y>0.0){
              vec2 p=d.xz/(d.y+0.12)*1.6+vec2(time*0.004,0.0);
              float f=n(p)*0.55+n(p*2.3)*0.3+n(p*5.1)*0.15;
              float k=smoothstep(0.52-cloud*0.3,0.85,f)*smoothstep(0.0,0.18,d.y);
              c=mix(c,mix(horizon*1.15,sunColor*0.9,0.3*(1.0-stars))*(1.0-cloud*0.45),k*0.65*(1.0-stars*0.8));
              vec2 q=floor(d.xz/(d.y+0.4)*260.0);
              c+=vec3(step(0.9965,h(q)))*stars*d.y*(1.0-cloud);
            }
            gl_FragColor=vec4(c,1.0);
          }`,
      },
      { attributes: ["position"], uniforms: ["worldViewProjection", "top", "horizon", "sunDir", "sunColor", "stars", "cloud", "time"] },
    );
    this.skyMat.backFaceCulling = false;
    this.skyMat.disableDepthWrite = true;
    this.dome = MeshBuilder.CreateSphere("sky", { diameter: 2400, segments: 16 }, scene);
    this.dome.material = this.skyMat;
    this.dome.infiniteDistance = true;
    this.dome.isPickable = false;
    this.dome.applyFog = false;
    scene.fogMode = Scene.FOGMODE_EXP2;
    this.apply();
  }

  setShadowSize(size: number, casters: Mesh[]) {
    this.shadows?.dispose();
    this.shadows = null;
    if (!size) return;
    const sg = new ShadowGenerator(size, this.sun);
    sg.usePercentageCloserFiltering = true;
    sg.filteringQuality = size >= 2048 ? ShadowGenerator.QUALITY_MEDIUM : ShadowGenerator.QUALITY_LOW;
    sg.bias = 0.002;
    sg.normalBias = 0.03;
    sg.darkness = 0.25;
    this.sun.autoUpdateExtends = false;
    this.sun.autoCalcShadowZBounds = false;
    this.sun.orthoLeft = this.sun.orthoBottom = -55;
    this.sun.orthoRight = this.sun.orthoTop = 55;
    for (const m of casters) sg.addShadowCaster(m, false);
    this.shadows = sg;
  }

  set(id: SkyId, instant = false) {
    this.target = id;
    if (instant) {
      this.current = JSON.parse(JSON.stringify(PRESETS[id]));
      this.apply();
    } else this.dirty = true;
  }

  update(dt: number, time: number, focus: Vector3, inTunnel: boolean) {
    const t = PRESETS[this.target];
    const c = this.current;
    const k = Math.min(1, dt * 0.9);
    let moving = false;
    for (const key of Object.keys(t) as (keyof Preset)[]) {
      const a = c[key];
      const b = t[key];
      if (Array.isArray(a)) {
        const bb = b as number[];
        for (let i = 0; i < a.length; i++) {
          if (Math.abs(a[i] - bb[i]) > 0.0005) moving = true;
          a[i] = mix(a[i], bb[i], k);
        }
      } else {
        if (Math.abs(a - (b as number)) > 0.0002) moving = true;
        (c[key] as number) = mix(a, b as number, k);
      }
    }
    const shade = inTunnel ? 1 : 0;
    if (Math.abs(shade - this.tunnelShade) > 0.01) moving = true;
    this.tunnelShade = mix(this.tunnelShade, shade, Math.min(1, dt * 3));
    if (moving || this.dirty) this.apply();
    this.dirty = false;
    this.skyMat.setFloat("time", time);
    // keep the shadow frustum centred on the player
    this.sun.position.set(focus.x - this.sun.direction.x * 120, focus.y - this.sun.direction.y * 120, focus.z - this.sun.direction.z * 120);
  }

  private apply() {
    const c = this.current;
    const s = this.scene;
    this.wet = c.wet;
    this.night = c.night;
    const dir = new Vector3(c.sunDir[0], c.sunDir[1], c.sunDir[2]).normalize();
    this.sun.direction.copyFrom(dir).scaleInPlace(-1);
    this.sun.diffuse.set(c.sun[0], c.sun[1], c.sun[2]);
    const sh = this.tunnelShade;
    this.sun.intensity = c.sunI * (1 - sh * 0.92);
    this.hemi.diffuse.set(mix(c.sky[0], 1, sh), mix(c.sky[1], 0.88, sh), mix(c.sky[2], 0.68, sh));
    this.hemi.groundColor.set(c.ground[0], c.ground[1], c.ground[2]);
    this.hemi.intensity = mix(c.hemiI, 0.9, sh);
    s.fogColor = new Color3(c.horizon[0] * 0.92, c.horizon[1] * 0.92, c.horizon[2] * 0.95);
    s.fogDensity = c.fog;
    s.clearColor = new Color4(c.horizon[0], c.horizon[1], c.horizon[2], 1);
    s.imageProcessingConfiguration.exposure = c.exposure;
    s.imageProcessingConfiguration.contrast = 1.12;
    this.skyMat.setVector3("top", new Vector3(c.top[0], c.top[1], c.top[2]));
    this.skyMat.setVector3("horizon", new Vector3(c.horizon[0], c.horizon[1], c.horizon[2]));
    this.skyMat.setVector3("sunDir", dir);
    this.skyMat.setColor3("sunColor", new Color3(c.sun[0], c.sun[1], c.sun[2]));
    this.skyMat.setFloat("stars", c.stars);
    this.skyMat.setFloat("cloud", c.wet);
    this.dome.setEnabled(this.target !== "studio");
    if (this.envShown !== this.target && this.target) this.envShown = this.target;
    this.world.applyWeather(c.night, c.wet, this.envs[this.envShown], c.envI * (1 - sh * 0.5));
  }
}
