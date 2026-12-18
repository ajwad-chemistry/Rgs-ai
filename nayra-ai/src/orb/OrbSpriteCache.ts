import { getOrbTheme } from './OrbPalettes';

export interface CachedOrbSprite {
  canvas: HTMLCanvasElement;
  logicalSize: number;
  dpr: number;
  radius: number;
  stateId: string;
}

/**
 * Pre-renders the expensive multi-stop pearlescent sphere + outer rose halo
 * into an offscreen canvas sprite, invalidated only on radius/DPR/state changes.
 */
export class OrbSpriteCache {
  private cached: CachedOrbSprite | null = null;

  invalidate(): void {
    this.cached = null;
  }

  getSprite(radius: number, dpr: number, stateId: string): CachedOrbSprite | null {
    if (typeof document === 'undefined' || radius <= 4) return null;
    const clampedDpr = Math.min(3, Math.max(1, dpr || 1));
    const roundedR = Math.round(radius * 2) / 2;

    if (
      this.cached &&
      this.cached.radius === roundedR &&
      this.cached.dpr === clampedDpr &&
      this.cached.stateId === stateId
    ) {
      return this.cached;
    }

    const logicalSize = Math.ceil(roundedR * 3.0);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(logicalSize * clampedDpr));
    canvas.height = Math.max(1, Math.round(logicalSize * clampedDpr));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.setTransform(clampedDpr, 0, 0, clampedDpr, 0, 0);
    const c = logicalSize * 0.5;
    const theme = getOrbTheme(stateId);

    const outerAura = ctx.createRadialGradient(c, c, roundedR * 0.65, c, c, roundedR * 1.36);
    outerAura.addColorStop(0, theme.haloInner);
    outerAura.addColorStop(0.55, theme.haloMid);
    outerAura.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = outerAura;
    ctx.beginPath();
    ctx.arc(c, c, roundedR * 1.36, 0, Math.PI * 2);
    ctx.fill();

    const sphereGrad = ctx.createRadialGradient(
      c - roundedR * 0.26,
      c - roundedR * 0.28,
      roundedR * 0.06,
      c,
      c,
      roundedR * 1.01
    );
    sphereGrad.addColorStop(0, theme.coreHighlight);
    sphereGrad.addColorStop(0.32, theme.coreMid);
    sphereGrad.addColorStop(0.68, theme.coreCrimson);
    sphereGrad.addColorStop(0.92, theme.coreDeep);
    sphereGrad.addColorStop(1, '#881337');
    ctx.fillStyle = sphereGrad;
    ctx.beginPath();
    ctx.arc(c, c, roundedR * 1.01, 0, Math.PI * 2);
    ctx.fill();

    const sheen = ctx.createRadialGradient(
      c - roundedR * 0.34,
      c - roundedR * 0.36,
      0,
      c - roundedR * 0.28,
      c - roundedR * 0.28,
      roundedR * 0.52
    );
    sheen.addColorStop(0, 'rgba(255, 255, 255, 0.84)');
    sheen.addColorStop(0.5, 'rgba(255, 255, 255, 0.24)');
    sheen.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = sheen;
    ctx.beginPath();
    ctx.arc(c, c, roundedR * 0.96, 0, Math.PI * 2);
    ctx.fill();

    this.cached = {
      canvas,
      logicalSize,
      dpr: clampedDpr,
      radius: roundedR,
      stateId,
    };
    return this.cached;
  }
}
