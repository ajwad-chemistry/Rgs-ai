/**
 * COSMOS — menu backdrop option: halo stars swarming in slow organic vortex
 * currents, flocking star streams across a deep indigo cosmos, subtle
 * twinkling depth parallax, faint glowing dust filaments, rare crisp shooting
 * stars. Pure canvas 2D, no text, DPR-aware, capped at ~2x DPR, pauses when
 * the tab is hidden, and renders a single static frame under reduce-motion.
 */

interface Star {
  r: number; // normalized orbit radius 0.05..1.35
  th: number; // orbit angle
  w: number; // angular velocity (rad/s), faster near the vortex core
  stream: number; // flock id — members of a stream drift together
  size: number; // px at DPR 1
  depth: number; // 0 far .. 1 near (parallax + brightness)
  tw: number; // twinkle phase
  ts: number; // twinkle speed
  tint: string;
}

interface Meteor {
  x: number; y: number; vx: number; vy: number; life: number; max: number;
}

const TINTS = ["#ffffff", "#eef2ff", "#cfd8ff", "#dbe7ff", "#ffe9c9"];
const STREAMS = 7;

export class CosmosField {
  private cv: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private stars: Star[] = [];
  private meteors: Meteor[] = [];
  private streamPhase = new Array<number>(STREAMS).fill(0).map((_, i) => i * 0.7);
  private filaments: HTMLCanvasElement[] = [];
  private t = 0;
  private last = 0;
  private raf = 0;
  private nextMeteor = 5;
  private ro: ResizeObserver | null = null;
  private onVis = () => {
    if (document.hidden) this.pause();
    else this.resume();
  };
  private dpr = 1;
  private w = 0;
  private h = 0;
  private dead = false;

  constructor(private host: HTMLElement, private staticFrame = false) {
    this.cv = document.createElement("canvas");
    const ctx = this.cv.getContext("2d", { alpha: false });
    if (!ctx) throw new Error("cosmos: 2d canvas unavailable");
    this.ctx = ctx;
    this.seed();
  }

  mount() {
    if (this.dead) return;
    this.host.classList.add("cosmos");
    // inline sizing: the backdrop can never break layout even if stylesheets fail
    this.cv.style.width = "100%";
    this.cv.style.height = "100%";
    this.cv.style.display = "block";
    this.host.appendChild(this.cv);
    this.resize();
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(this.host);
    document.addEventListener("visibilitychange", this.onVis);
    if (this.staticFrame) {
      this.render(0.016);
    } else {
      this.last = performance.now();
      this.resume();
    }
  }

  destroy() {
    this.dead = true;
    this.pause();
    document.removeEventListener("visibilitychange", this.onVis);
    this.ro?.disconnect();
    this.cv.remove();
    this.host.classList.remove("cosmos");
  }

  private seed() {
    const rnd = (a: number, b: number) => a + Math.random() * (b - a);
    // three depth layers: far dust, mid field, near halo stars
    const layers: Array<[number, number, number, number]> = [
      [150, 0.05, 0.1, 0.35], // count, sizeMin, sizeMax, depth
      [120, 0.1, 0.22, 0.65],
      [55, 0.22, 0.6, 1],
    ];
    for (const [count, s0, s1, depth] of layers) {
      for (let i = 0; i < count; i++) {
        const r = rnd(0.06, 1.32);
        const near = depth >= 1;
        this.stars.push({
          r,
          th: rnd(0, Math.PI * 2),
          w: (0.028 / (r + 0.28)) * rnd(0.65, 1.35) * (near ? 1.25 : 1),
          stream: (Math.random() * STREAMS) | 0,
          size: rnd(s0, s1),
          depth,
          tw: rnd(0, Math.PI * 2),
          ts: rnd(0.6, 2.4),
          tint: near && Math.random() < 0.16 ? TINTS[4] : TINTS[(Math.random() * 4) | 0],
        });
      }
    }
    // faint glowing dust filaments — pre-baked soft strokes, composited additively
    for (let f = 0; f < 3; f++) {
      const c = document.createElement("canvas");
      c.width = 512;
      c.height = 512;
      const fc = c.getContext("2d")!;
      fc.strokeStyle = "rgba(122,140,255,0.10)";
      fc.lineWidth = 26;
      fc.filter = "blur(18px)";
      fc.beginPath();
      const a0 = rnd(0, Math.PI * 2);
      fc.ellipse(256, 256, 210, 78, a0, 0, Math.PI * 2);
      fc.stroke();
      fc.strokeStyle = "rgba(186,160,255,0.08)";
      fc.lineWidth = 14;
      fc.beginPath();
      fc.ellipse(256, 256, 150, 240, a0 + 1.2, 0, Math.PI * 2);
      fc.stroke();
      this.filaments.push(c);
    }
  }

  private resize() {
    const rect = this.host.getBoundingClientRect();
    // fall back to the window if the host has no layout yet
    this.w = Math.max(1, Math.round(rect.width || window.innerWidth || 1));
    this.h = Math.max(1, Math.round(rect.height || window.innerHeight || 1));
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.cv.width = Math.round(this.w * this.dpr);
    this.cv.height = Math.round(this.h * this.dpr);
    if (this.staticFrame) this.render(0.016);
  }

  private pause() {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  private resume() {
    if (this.raf || this.dead || this.staticFrame) return;
    const tick = (now: number) => {
      if (this.dead) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - this.last) / 1000));
      this.last = now;
      this.render(dt);
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  private render(dt: number) {
    const { ctx, w, h, dpr } = this;
    this.t += dt;
    const t = this.t;

    // deep indigo cosmos
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, "#04040f");
    bg.addColorStop(0.55, "#0a0a24");
    bg.addColorStop(1, "#160f36");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // two soft nebula glows for depth
    const neb = (x: number, y: number, r: number, c: string) => {
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, c);
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    };
    neb(w * (0.3 + Math.sin(t * 0.03) * 0.04), h * 0.32, Math.max(w, h) * 0.5, "rgba(64,52,160,0.16)");
    neb(w * 0.74, h * (0.7 + Math.cos(t * 0.025) * 0.05), Math.max(w, h) * 0.42, "rgba(24,44,120,0.18)");

    // dust filaments — additive, slow vortex drift
    ctx.globalCompositeOperation = "lighter";
    this.filaments.forEach((f, i) => {
      const ph = t * (0.02 + i * 0.008) + i * 2.1;
      const x = w * (0.5 + Math.cos(ph) * 0.18);
      const y = h * (0.5 + Math.sin(ph * 0.8) * 0.16);
      const s = Math.max(w, h) * (0.55 + i * 0.18);
      ctx.globalAlpha = 0.5;
      ctx.drawImage(f, x - s / 2, y - s / 2, s, s);
    });

    // flock stream phases drift slowly — members share the group motion
    for (let s = 0; s < STREAMS; s++) this.streamPhase[s] += dt * (0.03 + s * 0.004);

    const R = Math.max(w, h) * 0.62;
    const cx = w * 0.5;
    const cy = h * 0.52;
    for (const st of this.stars) {
      st.th += st.w * dt;
      const wander = Math.sin(t * 0.4 + st.tw * 3.1) * 0.012;
      const th = st.th + this.streamPhase[st.stream] + wander;
      // depth parallax: nearer stars breathe more with the vortex
      const r = st.r * R * (1 + Math.sin(t * 0.07 + st.stream) * 0.012 * st.depth);
      const x = cx + Math.cos(th) * r;
      const y = cy + Math.sin(th) * r * 0.62; // elliptical — organic vortex, not a flat ring
      if (x < -40 || x > w + 40 || y < -40 || y > h + 40) continue;
      const twinkle = 0.42 + 0.58 * (0.5 + 0.5 * Math.sin(t * st.ts + st.tw));
      const alpha = Math.min(1, twinkle * (0.3 + 0.7 * st.depth));
      const size = st.size * dpr * (0.8 + 0.4 * st.depth);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = st.tint;
      if (size > 1.6 * dpr) {
        const g = ctx.createRadialGradient(x, y, 0, x, y, size * 3.2);
        g.addColorStop(0, "rgba(255,255,255,0.9)");
        g.addColorStop(0.35, st.tint);
        g.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, size * 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(x, y, size * 0.55, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(x, y, size, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // rare crisp shooting stars
    if (!this.staticFrame) {
      this.nextMeteor -= dt;
      if (this.nextMeteor <= 0) {
        this.nextMeteor = 6 + Math.random() * 9;
        const fromLeft = Math.random() < 0.5;
        const speed = Math.max(w, h) * (0.55 + Math.random() * 0.4);
        const ang = fromLeft ? 0.28 + Math.random() * 0.25 : Math.PI - 0.28 - Math.random() * 0.25;
        this.meteors.push({
          x: fromLeft ? -40 : w + 40,
          y: h * (0.08 + Math.random() * 0.4),
          vx: Math.cos(ang) * speed,
          vy: Math.abs(Math.sin(ang)) * speed * 0.55,
          life: 0,
          max: 0.9 + Math.random() * 0.5,
        });
      }
      for (let i = this.meteors.length - 1; i >= 0; i--) {
        const m = this.meteors[i];
        m.life += dt;
        m.x += m.vx * dt;
        m.y += m.vy * dt;
        const fade = Math.sin(Math.min(1, m.life / m.max) * Math.PI);
        const tail = 150 * dpr;
        const g = ctx.createLinearGradient(m.x, m.y, m.x - m.vx * 0.0016 * tail, m.y - m.vy * 0.0016 * tail);
        g.addColorStop(0, `rgba(255,255,255,${0.95 * fade})`);
        g.addColorStop(0.25, `rgba(207,216,255,${0.55 * fade})`);
        g.addColorStop(1, "rgba(0,0,0,0)");
        ctx.globalAlpha = 1;
        ctx.strokeStyle = g;
        ctx.lineWidth = 2.2 * dpr;
        ctx.beginPath();
        ctx.moveTo(m.x, m.y);
        ctx.lineTo(m.x - m.vx * 0.0016 * tail, m.y - m.vy * 0.0016 * tail);
        ctx.stroke();
        if (m.life > m.max || m.x < -tail || m.x > w + tail || m.y > h + tail) this.meteors.splice(i, 1);
      }
    }
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
  }
}
