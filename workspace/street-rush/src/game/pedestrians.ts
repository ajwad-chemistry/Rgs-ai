/** Sidewalk pedestrians: hardware-instanced walkers (a handful of draw calls for the whole crowd). */
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import type { Scene } from "@babylonjs/core/scene";
import { Geo, hexRGB } from "./geo";
import type { World } from "./world";

const DRESSES: [string, string][] = [
  ["#e8e2d4", "#2b2e36"], // white shalwar kameez
  ["#8a5a33", "#20242c"], // brown kurta
  ["#3e4c63", "#1c2027"], // blue-grey
  ["#6b1f2a", "#262a33"], // maroon
];

interface Ped {
  node: TransformNode;
  legL: InstancedMesh;
  legR: InstancedMesh;
  s: number;
  d: number;
  dir: number;
  speed: number;
  phase: number;
  active: boolean;
}

export class Pedestrians {
  private peds: Ped[] = [];
  private legSource!: Mesh;
  private bodySources: Mesh[] = [];
  count = 0;

  constructor(private scene: Scene, private world: World) {}

  build(pool: number) {
    const mat = new PBRMaterial("ped", this.scene);
    mat.metallic = 0;
    mat.roughness = 0.9;
    mat.albedoColor = Color3.White();
    const legMat = new PBRMaterial("pedLeg", this.scene);
    legMat.metallic = 0;
    legMat.roughness = 0.95;
    legMat.albedoColor = Color3.White();

    // one shared leg geometry, origin at the hip
    const leg = new Geo();
    leg.box(0, -0.39, 0, 0.17, 0.78, 0.17, 0, hexRGB("#20242c"));
    leg.box(0, -0.8, 0.04, 0.18, 0.1, 0.3, 0, hexRGB("#111318"));
    this.legSource = leg.toMesh("pedLegSrc", this.scene, legMat, { colors: true });
    this.legSource.isVisible = false;

    for (const [dress, skin] of DRESSES) {
      const g = new Geo();
      const c = hexRGB(dress);
      const s = hexRGB(skin);
      g.box(0, 1.1, 0, 0.44, 0.64, 0.24, 0, c); // torso
      g.box(0, 1.47, 0.01, 0.21, 0.21, 0.2, 0, s); // head
      g.box(0, 1.36, 0.1, 0.14, 0.12, 0.06, 0, s); // face hint
      g.box(-0.29, 1.06, 0, 0.12, 0.56, 0.14, 0, c); // arms
      g.box(0.29, 1.06, 0, 0.12, 0.56, 0.14, 0, c);
      const m = g.toMesh(`pedSrc${dress}`, this.scene, mat, { colors: true });
      m.isVisible = false;
      this.bodySources.push(m);
    }

    for (let i = 0; i < pool; i++) {
      const node = new TransformNode("ped" + i, this.scene);
      const body = this.bodySources[i % this.bodySources.length].createInstance(`pedB${i}`);
      body.parent = node;
      body.isPickable = false;
      const legL = this.legSource.createInstance(`pedLL${i}`);
      legL.position.set(-0.11, 0.78, 0);
      legL.parent = node;
      legL.isPickable = false;
      const legR = this.legSource.createInstance(`pedLR${i}`);
      legR.position.set(0.11, 0.78, 0);
      legR.parent = node;
      legR.isPickable = false;
      node.setEnabled(false);
      this.peds.push({ node, legL, legR, s: 0, d: 12, dir: 1, speed: 1.2, phase: 0, active: false });
    }
  }

  setCount(count: number) {
    this.count = Math.min(count, this.peds.length);
  }

  private respawn(p: Ped, playerS: number) {
    const t = this.world.track;
    for (let attempt = 0; attempt < 8; attempt++) {
      const ahead = 30 + Math.random() * 190;
      const s = t.wrap(playerS + (Math.random() < 0.75 ? ahead : -ahead));
      if (this.world.inTunnel(s)) continue;
      const p0 = t.at(s);
      if (p0.y >= 0.4) continue; // no sidewalks on elevated decks
      p.s = s;
      p.d = (Math.random() < 0.5 ? -1 : 1) * (11.4 + Math.random() * 1.7);
      p.dir = Math.random() < 0.5 ? 1 : -1;
      p.speed = 0.9 + Math.random() * 0.8;
      p.phase = Math.random() * Math.PI * 2;
      p.active = true;
      p.node.setEnabled(true);
      return;
    }
    p.active = false;
    p.node.setEnabled(false);
  }

  populate(playerS: number) {
    for (const p of this.peds) {
      if (this.peds.indexOf(p) < this.count) this.respawn(p, playerS);
      else {
        p.active = false;
        p.node.setEnabled(false);
      }
    }
  }

  update(dt: number, playerS: number) {
    const t = this.world.track;
    for (let i = 0; i < this.peds.length; i++) {
      const p = this.peds[i];
      if (i >= this.count) {
        if (p.active) {
          p.active = false;
          p.node.setEnabled(false);
        }
        continue;
      }
      if (!p.active) {
        this.respawn(p, playerS);
        continue;
      }
      const rel = t.delta(playerS, p.s);
      if (rel < -150 || rel > 260) {
        this.respawn(p, playerS);
        continue;
      }
      p.s = t.wrap(p.s + p.dir * p.speed * dt);
      p.phase += dt * p.speed * 2.6;
      const swing = Math.sin(p.phase) * 0.5;
      p.legL.rotation.x = swing;
      p.legR.rotation.x = -swing;
      const p0 = t.at(p.s, p.d);
      p.node.position.set(p0.x, p0.y + 0.06, p0.z);
      p.node.rotation.set(0, p0.heading + (p.dir > 0 ? 0 : Math.PI), 0);
    }
  }

  dispose() {
    this.count = 0;
    for (const p of this.peds) p.node.setEnabled(false);
  }
}
