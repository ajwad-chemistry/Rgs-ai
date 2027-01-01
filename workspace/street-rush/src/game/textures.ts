import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { RawCubeTexture } from "@babylonjs/core/Materials/Textures/rawCubeTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Constants } from "@babylonjs/core/Engines/constants";
import type { Scene } from "@babylonjs/core/scene";

export function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function canvasTexture(scene: Scene, w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, alpha = false) {
  const t = new DynamicTexture("tex", { width: w, height: h }, scene, true, Texture.TRILINEAR_SAMPLINGMODE);
  const g = t.getContext() as CanvasRenderingContext2D;
  draw(g);
  t.update(true);
  t.hasAlpha = alpha;
  t.wrapU = t.wrapV = Texture.WRAP_ADDRESSMODE;
  return t;
}

function speckle(g: CanvasRenderingContext2D, w: number, h: number, n: number, r: () => number, light: number, dark: number) {
  for (let i = 0; i < n; i++) {
    const v = r();
    g.fillStyle = v > 0.5 ? `rgba(255,255,255,${r() * light})` : `rgba(0,0,0,${r() * dark})`;
    const s = 1 + r() * 2;
    g.fillRect(r() * w, r() * h, s, s);
  }
}

export const ROAD_HALF = 9.4;

/** Across = full road width, along = 16 m. Lane paint is baked in. */
export function roadTexture(scene: Scene) {
  return canvasTexture(scene, 1024, 1024, (g) => {
    const r = rng(7);
    g.fillStyle = "#36383d";
    g.fillRect(0, 0, 1024, 1024);
    speckle(g, 1024, 1024, 26000, r, 0.12, 0.3);
    const X = (m: number) => ((m + ROAD_HALF) / (ROAD_HALF * 2)) * 1024;
    // worn tyre tracks in each lane
    for (const lane of [-6, -2, 2, 6])
      for (const o of [-0.85, 0.85]) {
        g.fillStyle = "rgba(0,0,0,0.16)";
        g.fillRect(X(lane + o) - 18, 0, 36, 1024);
      }
    const line = (m: number, width: number, color: string, dashed: boolean) => {
      g.fillStyle = color;
      const px = X(m) - width / 2;
      if (dashed) {
        g.fillRect(px, 0, width, 300);
        g.fillRect(px, 512, width, 300);
      } else g.fillRect(px, 0, width, 1024);
    };
    line(-8.1, 9, "#d9dbd6", false);
    line(8.1, 9, "#d9dbd6", false);
    line(-4, 8, "#cfd1cc", true);
    line(4, 8, "#cfd1cc", true);
    line(-0.2, 7, "#e7ad1f", false);
    line(0.2, 7, "#e7ad1f", false);
    speckle(g, 1024, 1024, 9000, r, 0.05, 0.25);
  });
}

export function noiseTexture(scene: Scene, base: string, seed: number, grid = false) {
  return canvasTexture(scene, 256, 256, (g) => {
    const r = rng(seed);
    g.fillStyle = base;
    g.fillRect(0, 0, 256, 256);
    speckle(g, 256, 256, 2500, r, 0.08, 0.22);
    if (grid) {
      g.strokeStyle = "rgba(0,0,0,0.3)";
      g.lineWidth = 2;
      for (let i = 0; i <= 256; i += 64) {
        g.strokeRect(i, -2, 64, 260);
        g.strokeRect(-2, i, 260, 64);
      }
    }
  });
}

export type FacadeStyle = "glassBlue" | "glassGold" | "office" | "brick" | "cream" | "shop";

/** One tile spans 12 m x 24 m. Returns daytime colour plus the night-time light map. */
export function facadeTextures(scene: Scene, style: FacadeStyle) {
  const W = 256;
  const H = 512;
  const seed = style.length * 97 + style.charCodeAt(0);
  const lit: { x: number; y: number; w: number; h: number; c: string }[] = [];
  const albedo = canvasTexture(scene, W, H, (g) => {
    const r = rng(seed);
    const glass = style === "glassBlue" || style === "glassGold";
    const base = { glassBlue: "#2b4a66", glassGold: "#5c5340", office: "#9aa0a3", brick: "#8a4f3d", cream: "#c9bca1", shop: "#4a4d55" }[style];
    g.fillStyle = base;
    g.fillRect(0, 0, W, H);
    speckle(g, W, H, 1800, r, 0.06, 0.15);
    if (style === "shop") {
      const names = ["NOVA", "KOMA CAFE", "VOLT", "ARCADIA", "ZEPHYR", "LUMEN", "ORBIT", "PIXEL"];
      const cols = ["#ff3d6e", "#20e3ff", "#ffd23d", "#7dff6a"];
      for (let row = 0; row < 4; row++)
        for (let i = 0; i < 2; i++) {
          const x = i * 128 + 8;
          const y = row * 128 + 40;
          g.fillStyle = "#14232e";
          g.fillRect(x, y, 112, 80);
          g.fillStyle = "rgba(180,220,255,0.18)";
          g.fillRect(x + 6, y + 6, 46, 70);
          const c = cols[Math.floor(r() * 4)];
          g.fillStyle = "#101116";
          g.fillRect(x, y - 28, 112, 22);
          g.fillStyle = c;
          g.font = "bold 15px Arial";
          g.textAlign = "center";
          g.fillText(names[Math.floor(r() * names.length)], x + 56, y - 12);
          lit.push({ x, y, w: 112, h: 80, c: "#8c7650" }, { x: x + 8, y: y - 25, w: 96, h: 16, c });
        }
      return;
    }
    const cols = glass ? 6 : 4;
    const cw = W / cols;
    const fh = H / 8;
    for (let row = 0; row < 8; row++) {
      for (let c = 0; c < cols; c++) {
        const x = c * cw + (glass ? 2 : 12);
        const y = row * fh + (glass ? 3 : 14);
        const w = cw - (glass ? 4 : 24);
        const h = fh - (glass ? 8 : 26);
        if (glass) {
          const k = 0.75 + r() * 0.5;
          const rgb = style === "glassBlue" ? [70, 120, 165] : [160, 130, 85];
          g.fillStyle = `rgb(${rgb.map((v) => Math.round(v * k)).join(",")})`;
        } else g.fillStyle = r() > 0.25 ? "#25333f" : "#51636f";
        g.fillRect(x, y, w, h);
        g.fillStyle = "rgba(255,255,255,0.12)";
        g.fillRect(x, y, w * 0.4, h);
        if (style === "brick" || style === "cream") {
          g.fillStyle = "#e6e1d6";
          g.fillRect(x - 3, y + h, w + 6, 4);
        }
        if (r() < 0.38) lit.push({ x, y, w, h, c: r() < 0.7 ? "#ffcf80" : "#cfe6ff" });
      }
      if (!glass) {
        g.fillStyle = "rgba(0,0,0,0.22)";
        g.fillRect(0, (row + 1) * fh - 6, W, 6);
      }
    }
  });
  const emissive = canvasTexture(scene, W, H, (g) => {
    g.fillStyle = "#000";
    g.fillRect(0, 0, W, H);
    const r = rng(seed + 3);
    for (const l of lit) {
      g.globalAlpha = 0.55 + r() * 0.45;
      g.fillStyle = l.c;
      g.fillRect(l.x, l.y, l.w, l.h);
    }
  });
  return { albedo, emissive };
}

export function radialTexture(scene: Scene, inner = "rgba(255,255,255,1)", size = 128) {
  return canvasTexture(
    scene,
    size,
    size,
    (g) => {
      const grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
      grd.addColorStop(0, inner);
      grd.addColorStop(0.45, "rgba(255,255,255,0.45)");
      grd.addColorStop(1, "rgba(255,255,255,0)");
      g.clearRect(0, 0, size, size);
      g.fillStyle = grd;
      g.fillRect(0, 0, size, size);
    },
    true,
  );
}

export function signTexture(scene: Scene, lines: string[], bg: string, fg: string, w = 512, h = 192) {
  return canvasTexture(scene, w, h, (g) => {
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
    g.strokeStyle = fg;
    g.lineWidth = 8;
    g.strokeRect(10, 10, w - 20, h - 20);
    g.fillStyle = fg;
    g.textAlign = "center";
    g.textBaseline = "middle";
    lines.forEach((text, i) => {
      g.font = `italic 900 ${i === 0 ? h * 0.3 : h * 0.17}px Arial`;
      g.fillText(text, w / 2, (h * (i + 1)) / (lines.length + 1), w - 50);
    });
  });
}

/** Procedural sky cube used for reflections on paint, glass and wet asphalt. */
export function environmentTexture(scene: Scene, zenith: number[], horizon: number[], ground: number[], sunDir: number[], sun: number[]) {
  const S = 64;
  const faces: Uint8Array[] = [];
  // +x, -x, +y, -y, +z, -z
  const dirs = [
    (a: number, b: number) => [1, -b, -a],
    (a: number, b: number) => [-1, -b, a],
    (a: number, b: number) => [a, 1, b],
    (a: number, b: number) => [a, -1, -b],
    (a: number, b: number) => [a, -b, 1],
    (a: number, b: number) => [-a, -b, -1],
  ];
  const r = rng(11);
  const skyline = Array.from({ length: 48 }, () => 0.04 + r() * 0.22);
  const sl = Math.hypot(sunDir[0], sunDir[1], sunDir[2]);
  for (const dir of dirs) {
    const data = new Uint8Array(S * S * 4);
    for (let y = 0; y < S; y++)
      for (let x = 0; x < S; x++) {
        let [dx, dy, dz] = dir(((x + 0.5) / S) * 2 - 1, ((y + 0.5) / S) * 2 - 1);
        const l = Math.hypot(dx, dy, dz);
        dx /= l;
        dy /= l;
        dz /= l;
        let c: number[];
        if (dy >= 0) {
          const k = Math.pow(dy, 0.55);
          c = horizon.map((h, i) => h + (zenith[i] - h) * k);
          const az = Math.floor(((Math.atan2(dz, dx) + Math.PI) / (Math.PI * 2)) * 48) % 48;
          if (dy < skyline[az]) c = c.map((v) => v * 0.45);
          const s = Math.max(0, (dx * sunDir[0] + dy * sunDir[1] + dz * sunDir[2]) / sl);
          const glow = Math.pow(s, 180) * 1.5 + Math.pow(s, 12) * 0.25;
          c = c.map((v, i) => v + sun[i] * glow);
        } else c = ground.map((g, i) => g + (horizon[i] * 0.5 - g) * Math.max(0, 1 + dy * 6));
        const o = (y * S + x) * 4;
        data[o] = Math.min(255, c[0] * 255);
        data[o + 1] = Math.min(255, c[1] * 255);
        data[o + 2] = Math.min(255, c[2] * 255);
        data[o + 3] = 255;
      }
    faces.push(data);
  }
  const tex = new RawCubeTexture(scene, faces, S, Constants.TEXTUREFORMAT_RGBA, Constants.TEXTURETYPE_UNSIGNED_BYTE, true, false, Texture.TRILINEAR_SAMPLINGMODE);
  tex.gammaSpace = true;
  return tex;
}
