/** glTF/GLB loader for the car catalogue — imported on demand so the heavy
 *  @babylonjs/loaders module never lands in the main bundle. */
import "@babylonjs/loaders"; // registers the glTF/GLB file plugin
import { SceneLoader } from "@babylonjs/core/Loading/sceneLoader";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { Material } from "@babylonjs/core/Materials/material";
import type { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Scene } from "@babylonjs/core/scene";
import { glbById, matchWheels, pruneIndices, type GlbCar, type GlbWheel, type LoadedGlb } from "./glbCatalog";

export { glbById };
export type { GlbCar, GlbWheel, LoadedGlb };

const median = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)] ?? 0;
};

async function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const bail = new Promise<never>((_, rej) => {
    timer = setTimeout(() => rej(new Error("model load timed out")), ms);
  });
  try {
    return await Promise.race([p, bail]);
  } finally {
    clearTimeout(timer!);
  }
}

/** Loads one entry. Throws on network/CORS/timeout/decode failure — the caller falls back to the procedural car. */
export async function loadGlbCar(scene: Scene, entry: GlbCar, timeoutMs = 30000): Promise<LoadedGlb> {
  const root = new TransformNode("glb_" + entry.id, scene);
  const sources: string[] = [];
  if (entry.parts && entry.base) sources.push(...entry.parts.map((p) => entry.base! + p));
  else if (entry.url) sources.push(entry.url);
  if (!sources.length) throw new Error("no source");

  const owned: { dispose(): void }[] = [];
  const meshes: Mesh[] = [];
  try {
    for (const src of sources) {
      const dir = src.includes("/") ? src.slice(0, src.lastIndexOf("/") + 1) : "";
      const file = src.slice(dir.length) || src;
      const res: import("@babylonjs/core/Loading/sceneLoader").ISceneLoaderAsyncResult = await withTimeout(SceneLoader.ImportMeshAsync("", dir, file, scene), timeoutMs);
      res.meshes.forEach((m) => {
        m.parent = root;
        meshes.push(m as Mesh);
      });
      // scene roots the loader created are folded into our root
      res.transformNodes.forEach((t) => {
        if (t.name.startsWith("__root__") || t.name.startsWith("root") || t.name.startsWith("GLTF_SceneRootNode")) t.parent = root;
        else if (!t.parent) t.parent = root;
      });
      void owned;
    }

    // ── prune detached outliers, then normalise scale / ground / orientation ──
    const centers = meshes.map((m) => {
      const b = m.getBoundingInfo().boundingBox;
      const c = b.centerWorld;
      return [c.x, c.y, c.z];
    });
    const cx = median(centers.map((c) => c[0]));
    const cy = median(centers.map((c) => c[1]));
    const cz = median(centers.map((c) => c[2]));
    const spans = meshes.map((m) => m.getBoundingInfo().boundingBox.extendSizeWorld.length() * 2);
    const cut = Math.max(9, median(spans) * 2.2);
    const keep = new Set(pruneIndices(centers.map((c) => [c[0] - cx, c[1] - cy, c[2] - cz]), cut));
    const mn = new Vector3(Infinity, Infinity, Infinity);
    const mx = new Vector3(-Infinity, -Infinity, -Infinity);
    meshes.forEach((m, i) => {
      if (!keep.has(i)) {
        m.setEnabled(false);
        return;
      }
      m.computeWorldMatrix(true);
      const b = m.getBoundingInfo().boundingBox;
      mn.minimizeInPlace(b.minimumWorld);
      mx.maximizeInPlace(b.maximumWorld);
    });
    if (!Number.isFinite(mn.x)) throw new Error("empty model");
    const size = mx.subtract(mn);
    const longest = Math.max(size.x, size.z);
    const scale = 4.72 / Math.max(0.001, longest);
    root.scaling.setAll(scale);
    root.position.y = -mn.y * scale + 0.02; // tyres touch the ground plane
    if (size.x > size.z) root.rotation.y = Math.PI / 2; // length runs along X → square up to +Z
    if (entry.yaw) root.rotation.y += entry.yaw;

    // ── wheels: configured names first, geometric corner detection for "auto" ──
    const wheels: GlbWheel[] = [];
    const buildPivot = (members: Mesh[], front: boolean) => {
      members.forEach((m) => m.computeWorldMatrix(true));
      const node = new TransformNode((members[0].name || "wheel") + "_roll", scene);
      node.parent = root;
      node.setAbsolutePosition(members[0].getBoundingInfo().boundingBox.centerWorld);
      for (const m of members) {
        const center = m.getBoundingInfo().boundingBox.centerWorld.clone();
        m.parent = node;
        m.setAbsolutePosition(center); // re-parenting must not shift the mesh
      }
      wheels.push({ node, front });
    };
    if (entry.wheels && entry.wheels !== "auto") {
      const names = meshes.map((m) => m.name);
      const m = matchWheels(names, entry);
      const steerSet = new Set(m.steer);
      const matched = m.spin.map((i) => meshes[i]);
      const clustered: Mesh[][] = [];
      for (const mm of matched) {
        mm.computeWorldMatrix(true);
        const c = mm.getBoundingInfo().boundingBox.centerWorld;
        const home = clustered.find((g) => g[0].getBoundingInfo().boundingBox.centerWorld.subtract(c).length() < 1.2 / scale + 1);
        if (home) home.push(mm);
        else clustered.push([mm]);
      }
      for (const g of clustered) buildPivot(g, g.some((x) => steerSet.has(meshes.indexOf(x))));
    } else if (entry.wheels === "auto") {
      const half = new Vector3(size.x / 2, size.y / 2, size.z / 2).scale(scale);
      const cands = meshes
        .map((m) => {
          m.computeWorldMatrix(true);
          const b = m.getBoundingInfo().boundingBox;
          const c = b.centerWorld;
          const diag = b.extendSizeWorld.length() * 2 * scale;
          return { m, c, diag };
        })
        .filter((k) => k.diag > 0.3 && k.diag < 1.25 && k.c.y - mn.y * scale < 0.75 && Math.abs(k.c.x) < half.x * 1.05 && Math.abs(k.c.z) > half.z * 0.2);
      const want: [number, number][] = [[-1, 1], [1, 1], [-1, -1], [1, -1]];
      for (const [sx, sz] of want) {
        let best: (typeof cands)[number] | null = null;
        let bd = Infinity;
        for (const k of cands) {
          const d = Math.abs(k.c.x - sx * half.x * 0.82) + Math.abs(k.c.z - sz * half.z * 0.72);
          if (d < bd) {
            bd = d;
            best = k;
          }
        }
        if (best && bd < half.z * 0.7) buildPivot([best.m], sz > 0);
      }
    }

    // ── paintable materials, largest surface first ──
    const byArea = new Map<PBRMaterial, number>();
    for (const m of meshes) {
      if (!m.isEnabled(false)) continue;
      const mat = m.material as PBRMaterial | null;
      if (!mat || (mat as Material).alpha < 0.55) continue;
      const name = mat.name.toLowerCase();
      if (/glass|window|tyre|tire|rim|chrome|light|interior|trim|rubber|shadow|black/.test(name)) continue;
      const area = m.getTotalVertices();
      byArea.set(mat, (byArea.get(mat) ?? 0) + area);
    }
    let paints = [...byArea.entries()].sort((a, b) => b[1] - a[1]).map(([m]) => m);
    if (entry.paint) {
      const rx = new RegExp(entry.paint, "i");
      const named = paints.filter((p) => rx.test(p.name));
      if (named.length) paints = [...named, ...paints.filter((p) => !named.includes(p))];
    }
    return { root, wheels, paints, dispose: () => root.dispose(false, true) };
  } catch (e) {
    try {
      root.dispose(false, true);
    } catch {}
    throw e;
  }
}
