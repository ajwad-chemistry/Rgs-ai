import { getOrbTheme } from './OrbPalettes';
import { OrbSpriteCache } from './OrbSpriteCache';

export interface ShockwaveRing {
  radiusMul: number;
  velocity: number;
  alpha: number;
  lineWidth: number;
  isWhite: boolean;
}

export interface MicroSpark {
  angle: number;
  distMul: number;
  radialVel: number;
  angVel: number;
  alpha: number;
  size: number;
  isWhite: boolean;
}

export interface OrbFxSnapshot {
  shockwaveCount: number;
  sparkCount: number;
  acousticEnergy: number;
}

const MAX_SHOCKWAVES = 8;
const MAX_SPARKS = 36;

export class OrbFxEngine {
  readonly spriteCache = new OrbSpriteCache();
  readonly shockwaves: ShockwaveRing[] = [];
  readonly sparks: MicroSpark[] = [];
  private acousticEnergy = 0;
  private acousticVel = 0;

  spawnTapShockwave(intensity = 1): void {
    const clamped = Math.min(1.8, Math.max(0.4, intensity));
    if (this.shockwaves.length >= MAX_SHOCKWAVES) {
      this.shockwaves.shift();
    }
    this.shockwaves.push({
      radiusMul: 0.94,
      velocity: 1.55 * clamped,
      alpha: 0.72,
      lineWidth: 2.4 * clamped,
      isWhite: false,
    });
    if (this.shockwaves.length < MAX_SHOCKWAVES) {
      this.shockwaves.push({
        radiusMul: 0.86,
        velocity: 1.15 * clamped,
        alpha: 0.56,
        lineWidth: 1.6,
        isWhite: true,
      });
    }

    const sparkBurst = Math.round(10 * clamped);
    for (let i = 0; i < sparkBurst; i++) {
      if (this.sparks.length >= MAX_SPARKS) this.sparks.shift();
      const angle = (Math.PI * 2 * i) / sparkBurst + (Math.random() - 0.5) * 0.35;
      this.sparks.push({
        angle,
        distMul: 0.82 + Math.random() * 0.16,
        radialVel: (0.75 + Math.random() * 0.85) * clamped,
        angVel: (Math.random() - 0.5) * 2.2,
        alpha: 0.9,
        size: 1.5 + Math.random() * 2.1,
        isWhite: i % 2 === 0,
      });
    }
  }

  step(dt: number, voiceLevel: number): void {
    const safeDt = Math.min(0.05, Math.max(0.001, dt));
    const targetEnergy = Math.min(1, Math.max(0, voiceLevel));

    // Damped spring smoothing for voice energy (prevents jittery flickers)
    const stiffness = 135;
    const damping = 16;
    const accel = (targetEnergy - this.acousticEnergy) * stiffness - this.acousticVel * damping;
    this.acousticVel += accel * safeDt;
    this.acousticEnergy = Math.min(1.2, Math.max(0, this.acousticEnergy + this.acousticVel * safeDt));

    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const ring = this.shockwaves[i];
      ring.radiusMul += ring.velocity * safeDt;
      ring.velocity *= Math.pow(0.28, safeDt);
      ring.alpha -= safeDt * 1.15;
      if (ring.alpha <= 0.01) {
        this.shockwaves.splice(i, 1);
      }
    }

    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const sp = this.sparks[i];
      sp.distMul += sp.radialVel * safeDt;
      sp.radialVel *= Math.pow(0.32, safeDt);
      sp.angle += sp.angVel * safeDt;
      sp.alpha -= safeDt * 1.25;
      if (sp.alpha <= 0.01) {
        this.sparks.splice(i, 1);
      }
    }
  }

  drawBackdropSphere(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    radius: number,
    dpr: number,
    stateId: string
  ): boolean {
    const sprite = this.spriteCache.getSprite(radius, dpr, stateId);
    if (!sprite) return false;
    const half = sprite.logicalSize * 0.5;
    ctx.drawImage(sprite.canvas, cx - half, cy - half, sprite.logicalSize, sprite.logicalSize);
    return true;
  }

  renderOverlayEffects(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    radius: number,
    time: number,
    stateId: string,
    reducedMotion: boolean
  ): void {
    const theme = getOrbTheme(stateId);
    ctx.save();

    // 1. State-driven acoustic pulse rings & thinking comet arcs
    if (!reducedMotion) {
      if (stateId === 'speaking' || stateId === 'listening') {
        const ringTotal = theme.ringCount;
        for (let i = 0; i < ringTotal; i++) {
          const phase = ((time * (stateId === 'speaking' ? 0.9 : 0.6) + i / ringTotal) % 1);
          const dirRadius = stateId === 'listening'
            ? radius * (1.36 - phase * 0.42)
            : radius * (0.94 + phase * (0.42 + this.acousticEnergy * 0.25));
          const fade = Math.sin(phase * Math.PI) * (0.18 + this.acousticEnergy * 0.38);
          ctx.strokeStyle = i % 2 === 0
            ? `rgba(255, 59, 92, ${fade.toFixed(3)})`
            : `rgba(255, 255, 255, ${(fade * 0.9).toFixed(3)})`;
          ctx.lineWidth = 1.4 + this.acousticEnergy * 1.6;
          ctx.beginPath();
          ctx.arc(cx, cy, dirRadius, 0, Math.PI * 2);
          ctx.stroke();
        }
      } else if (stateId === 'thinking') {
        for (let i = 0; i < 2; i++) {
          const baseAng = time * (i === 0 ? 2.4 : -1.8) + i * Math.PI;
          const arcR = radius * (1.07 + i * 0.07);
          ctx.strokeStyle = i === 0 ? 'rgba(255, 59, 92, 0.62)' : 'rgba(255, 255, 255, 0.78)';
          ctx.lineWidth = 2.2;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.arc(cx, cy, arcR, baseAng, baseAng + Math.PI * 0.48);
          ctx.stroke();

          // Comet head glow
          const tipX = cx + Math.cos(baseAng + Math.PI * 0.48) * arcR;
          const tipY = cy + Math.sin(baseAng + Math.PI * 0.48) * arcR;
          ctx.fillStyle = i === 0 ? '#FF3B5C' : '#FFFFFF';
          ctx.beginPath();
          ctx.arc(tipX, tipY, 3.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // 2. Interactive spring shockwaves
    for (const ring of this.shockwaves) {
      ctx.strokeStyle = ring.isWhite
        ? `rgba(255, 255, 255, ${ring.alpha.toFixed(3)})`
        : `rgba(255, 59, 92, ${ring.alpha.toFixed(3)})`;
      ctx.lineWidth = ring.lineWidth;
      ctx.beginPath();
      ctx.arc(cx, cy, radius * ring.radiusMul, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 3. Micro-sparks
    for (const sp of this.sparks) {
      const px = cx + Math.cos(sp.angle) * radius * sp.distMul;
      const py = cy + Math.sin(sp.angle) * radius * sp.distMul;
      ctx.globalAlpha = Math.max(0, Math.min(1, sp.alpha));
      ctx.fillStyle = sp.isWhite ? theme.sparkPrimary : theme.sparkSecondary;
      ctx.beginPath();
      ctx.arc(px, py, sp.size, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  getSnapshot(): OrbFxSnapshot {
    return {
      shockwaveCount: this.shockwaves.length,
      sparkCount: this.sparks.length,
      acousticEnergy: this.acousticEnergy,
    };
  }
}
