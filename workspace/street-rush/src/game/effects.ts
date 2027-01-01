import "@babylonjs/core/Particles/particleSystemComponent";
import { ParticleSystem } from "@babylonjs/core/Particles/particleSystem";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Constants } from "@babylonjs/core/Engines/constants";
import type { Scene } from "@babylonjs/core/scene";
import type { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { canvasTexture, radialTexture } from "./textures";

const SKIDS = 700;

export class Effects {
  private smoke: ParticleSystem[] = [];
  private flames: ParticleSystem[] = [];
  private dust: ParticleSystem;
  private sparks: ParticleSystem;
  private rain: ParticleSystem;
  private skid: Mesh;
  private skidPos = new Float32Array(SKIDS * 12);
  private skidHead = 0;
  private skidDirty = false;
  private last: (number[] | null)[] = [null, null];
  private dot: Texture;
  blobMat: StandardMaterial;
  beamMat: StandardMaterial;
  private scale = 1;

  constructor(private scene: Scene) {
    this.dot = radialTexture(scene);
    const make = (name: string, cap: number, tex: Texture = this.dot) => {
      const ps = new ParticleSystem(name, cap, scene);
      ps.particleTexture = tex;
      ps.emitter = new Vector3(0, -100, 0);
      ps.emitRate = 0;
      ps.updateSpeed = 1 / 60;
      ps.start();
      return ps;
    };
    for (let i = 0; i < 2; i++) {
      const s = make("smoke" + i, 300);
      s.color1 = new Color4(0.85, 0.85, 0.88, 0.32);
      s.color2 = new Color4(0.7, 0.7, 0.74, 0.22);
      s.colorDead = new Color4(0.6, 0.6, 0.65, 0);
      s.minSize = 0.5;
      s.maxSize = 1.1;
      s.addSizeGradient(0, 0.5);
      s.addSizeGradient(1, 2.6);
      s.minLifeTime = 0.5;
      s.maxLifeTime = 1.2;
      s.direction1 = new Vector3(-1, 0.6, -1);
      s.direction2 = new Vector3(1, 1.6, 1);
      s.minEmitPower = 0.4;
      s.maxEmitPower = 1.6;
      s.blendMode = ParticleSystem.BLENDMODE_STANDARD;
      this.smoke.push(s);
      const f = make("flame" + i, 200);
      f.color1 = new Color4(0.2, 0.55, 1, 1);
      f.color2 = new Color4(0.5, 0.3, 1, 1);
      f.colorDead = new Color4(1, 0.3, 0.05, 0);
      f.minSize = 0.18;
      f.maxSize = 0.45;
      f.minLifeTime = 0.04;
      f.maxLifeTime = 0.11;
      f.minEmitPower = 3;
      f.maxEmitPower = 7;
      f.blendMode = ParticleSystem.BLENDMODE_ADD;
      f.isLocal = false;
      this.flames.push(f);
    }
    this.dust = make("dust", 200);
    this.dust.color1 = new Color4(0.55, 0.5, 0.42, 0.25);
    this.dust.color2 = new Color4(0.45, 0.42, 0.38, 0.18);
    this.dust.colorDead = new Color4(0.4, 0.4, 0.4, 0);
    this.dust.minSize = 0.4;
    this.dust.maxSize = 1.4;
    this.dust.minLifeTime = 0.3;
    this.dust.maxLifeTime = 0.8;
    this.dust.direction1 = new Vector3(-1.5, 0.3, -1.5);
    this.dust.direction2 = new Vector3(1.5, 1.5, 1.5);
    this.dust.blendMode = ParticleSystem.BLENDMODE_STANDARD;
    this.sparks = make("sparks", 250);
    this.sparks.color1 = new Color4(1, 0.8, 0.35, 1);
    this.sparks.color2 = new Color4(1, 0.5, 0.1, 1);
    this.sparks.colorDead = new Color4(1, 0.2, 0, 0);
    this.sparks.minSize = 0.05;
    this.sparks.maxSize = 0.16;
    this.sparks.minLifeTime = 0.15;
    this.sparks.maxLifeTime = 0.45;
    this.sparks.gravity = new Vector3(0, -14, 0);
    this.sparks.direction1 = new Vector3(-6, 1, -6);
    this.sparks.direction2 = new Vector3(6, 6, 6);
    this.sparks.blendMode = ParticleSystem.BLENDMODE_ADD;

    const streak = canvasTexture(
      scene,
      64,
      64,
      (g) => {
        const grd = g.createLinearGradient(0, 0, 0, 64);
        grd.addColorStop(0, "rgba(255,255,255,0)");
        grd.addColorStop(0.5, "rgba(255,255,255,1)");
        grd.addColorStop(1, "rgba(255,255,255,0)");
        g.clearRect(0, 0, 64, 64);
        g.fillStyle = grd;
        g.fillRect(29, 0, 5, 64);
      },
      true,
    );
    this.rain = make("rain", 3500, streak);
    this.rain.billboardMode = ParticleSystem.BILLBOARDMODE_STRETCHED;
    this.rain.minSize = 1;
    this.rain.maxSize = 1;
    this.rain.minScaleX = 0.35;
    this.rain.maxScaleX = 0.5;
    this.rain.minScaleY = 0.9;
    this.rain.maxScaleY = 1.6;
    this.rain.minLifeTime = 0.45;
    this.rain.maxLifeTime = 0.6;
    this.rain.color1 = this.rain.color2 = new Color4(0.75, 0.82, 0.95, 0.5);
    this.rain.colorDead = new Color4(0.75, 0.82, 0.95, 0.35);
    this.rain.direction1 = new Vector3(-0.08, -1, -0.02);
    this.rain.direction2 = new Vector3(0.08, -1, 0.02);
    this.rain.minEmitPower = this.rain.maxEmitPower = 34;
    this.rain.minEmitBox = new Vector3(-22, 0, -22);
    this.rain.maxEmitBox = new Vector3(22, 8, 22);
    this.rain.blendMode = ParticleSystem.BLENDMODE_STANDARD;

    // skid marks: a ring buffer of quads
    const skidMat = new StandardMaterial("skid", scene);
    skidMat.disableLighting = true;
    skidMat.emissiveColor = new Color3(0.015, 0.015, 0.018);
    skidMat.alpha = 0.55;
    skidMat.backFaceCulling = false;
    skidMat.zOffset = -8;
    this.skid = new Mesh("skid", scene);
    const vd = new VertexData();
    vd.positions = this.skidPos;
    const idx: number[] = [];
    for (let i = 0; i < SKIDS; i++) idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
    vd.indices = idx;
    vd.applyToMesh(this.skid, true);
    this.skid.material = skidMat;
    this.skid.alwaysSelectAsActiveMesh = true;
    this.skid.isPickable = false;

    const blob = new StandardMaterial("blob", scene);
    blob.disableLighting = true;
    blob.diffuseColor = blob.emissiveColor = Color3.Black();
    blob.opacityTexture = radialTexture(scene, "rgba(255,255,255,1)");
    blob.zOffset = -4;
    blob.disableDepthWrite = true;
    blob.alpha = 0.7;
    this.blobMat = blob;

    const beam = new StandardMaterial("beam", scene);
    beam.disableLighting = true;
    beam.emissiveColor = new Color3(0.8, 0.86, 1);
    beam.opacityTexture = canvasTexture(
      scene,
      128,
      256,
      (g) => {
        g.clearRect(0, 0, 128, 256);
        for (let y = 0; y < 256; y++) {
          const k = y / 255; // canvas bottom = close to the car
          const half = 14 + (1 - k) * 46;
          const a = Math.min(1, (1 - k) * 0 + k * 1.1) * Math.min(1, (1 - k) * 8 + 0.1);
          const grd = g.createLinearGradient(64 - half, 0, 64 + half, 0);
          grd.addColorStop(0, "rgba(255,255,255,0)");
          grd.addColorStop(0.5, `rgba(255,255,255,${a})`);
          grd.addColorStop(1, "rgba(255,255,255,0)");
          g.fillStyle = grd;
          g.fillRect(64 - half, y, half * 2, 1);
        }
      },
      true,
    );
    beam.alphaMode = Constants.ALPHA_ADD;
    beam.disableDepthWrite = true;
    beam.zOffset = -10;
    beam.backFaceCulling = false;
    this.beamMat = beam;
  }

  setScale(s: number) {
    this.scale = s;
  }

  tyres(points: Vector3[], amount: number, wet: number) {
    this.smoke.forEach((s, i) => {
      (s.emitter as Vector3).copyFrom(points[i]);
      s.emitRate = amount > 0 ? (40 + amount * 90) * this.scale * (wet > 0.5 ? 0.6 : 1) : 0;
    });
  }

  nitro(points: Vector3[], back: Vector3, on: boolean, speed: number) {
    this.flames.forEach((f, i) => {
      (f.emitter as Vector3).copyFrom(points[i]);
      // inherit car velocity so the flame stays attached
      f.direction1.set(back.x * (1 - speed / 6), 0.05, back.z * (1 - speed / 6));
      f.direction2.copyFrom(f.direction1);
      f.minEmitPower = 5;
      f.maxEmitPower = 6;
      f.emitRate = on ? 260 * Math.max(0.5, this.scale) : 0;
    });
  }

  roadDust(at: Vector3, speed: number, on: boolean) {
    (this.dust.emitter as Vector3).copyFrom(at);
    this.dust.emitRate = on ? speed * 1.4 * this.scale : 0;
  }

  spark(at: Vector3, strength: number) {
    (this.sparks.emitter as Vector3).copyFrom(at);
    this.sparks.manualEmitCount = Math.round(Math.min(70, 8 + strength * 4) * this.scale);
  }

  weather(focus: Vector3, vel: Vector3, wet: number, tunnel: boolean) {
    const on = wet > 0.4 && !tunnel;
    (this.rain.emitter as Vector3).set(focus.x + vel.x * 0.45, focus.y + 9, focus.z + vel.z * 0.45);
    this.rain.emitRate = on ? 4200 * this.scale * wet : 0;
  }

  /** Lay a segment of rubber for one rear wheel; pass null to break the line. */
  mark(wheel: 0 | 1, at: Vector3 | null, heading: number) {
    if (!at) {
      this.last[wheel] = null;
      return;
    }
    const rx = Math.cos(heading) * 0.14;
    const rz = -Math.sin(heading) * 0.14;
    const cur = [at.x - rx, at.y + 0.045, at.z - rz, at.x + rx, at.y + 0.045, at.z + rz];
    const prev = this.last[wheel];
    if (prev) {
      const dist = Math.hypot(cur[0] - prev[0], cur[2] - prev[2]);
      if (dist < 0.35) return;
      if (dist < 6) {
        const o = this.skidHead * 12;
        this.skidPos.set([prev[0], prev[1], prev[2], prev[3], prev[4], prev[5], cur[3], cur[4], cur[5], cur[0], cur[1], cur[2]], o);
        this.skidHead = (this.skidHead + 1) % SKIDS;
        this.skidDirty = true;
      }
    }
    this.last[wheel] = cur;
  }

  flush() {
    if (this.skidDirty) this.skid.updateVerticesData(VertexBuffer.PositionKind, this.skidPos);
    this.skidDirty = false;
  }

  reset() {
    this.skidPos.fill(0);
    this.skidDirty = true;
    this.last = [null, null];
    for (const p of [...this.smoke, ...this.flames, this.dust, this.sparks, this.rain]) {
      p.reset();
      p.emitRate = 0;
    }
    this.flush();
  }

  makeBlob(name: string, w: number, l: number) {
    const m = new Mesh(name, this.scene);
    const vd = new VertexData();
    vd.positions = [-w / 2, 0, -l / 2, w / 2, 0, -l / 2, w / 2, 0, l / 2, -w / 2, 0, l / 2];
    vd.uvs = [0, 0, 1, 0, 1, 1, 0, 1];
    vd.indices = [0, 1, 2, 0, 2, 3];
    vd.normals = [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0];
    vd.applyToMesh(m);
    m.material = this.blobMat;
    this.blobMat.backFaceCulling = false;
    m.isPickable = false;
    return m;
  }
}
