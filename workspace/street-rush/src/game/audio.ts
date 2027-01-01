/** All sound is synthesised at runtime with the Web Audio API — no external files. */
export class GameAudio {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private amb!: GainNode;
  private engineGain!: GainNode;
  private engineFilter!: BiquadFilterNode;
  private osc: OscillatorNode[] = [];
  private noise!: AudioBuffer;
  private screech!: GainNode;
  private screechFilter!: BiquadFilterNode;
  private nitroGain!: GainNode;
  private windGain!: GainNode;
  private cityGain!: GainNode;
  private rainGain!: GainNode;
  private musicGain!: GainNode;
  private musicTimer: ReturnType<typeof setInterval> | null = null;
  private musicScene: "off" | "menu" | "race" = "off";
  private musicVol = 0.45;
  private musicTrack = 0;
  private musicStep = 0;
  private musicNext = 0;
  private volume = 0.7;
  private ambience = 0.5;
  private muted = false;
  private hornTimer = 6;
  failed = false;

  /** Must be called from a user gesture. */
  unlock() {
    if (this.failed) return;
    try {
      if (!this.ctx) this.build();
      if (this.ctx!.state === "suspended") void this.ctx!.resume();
    } catch (e) {
      this.failed = true;
      console.warn("Audio is unavailable on this device.", e);
    }
  }

  private build() {
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctor();
    this.ctx = ctx;
    const comp = ctx.createDynamicsCompressor();
    comp.connect(ctx.destination);
    this.master = ctx.createGain();
    this.master.connect(comp);
    this.amb = ctx.createGain();
    this.amb.connect(this.master);

    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    // Engine: three detuned oscillators through a resonant low-pass.
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = "lowpass";
    this.engineFilter.Q.value = 3;
    this.engineFilter.connect(this.engineGain).connect(this.master);
    (["sawtooth", "square", "sawtooth"] as OscillatorType[]).forEach((type, i) => {
      const o = ctx.createOscillator();
      o.type = type;
      const g = ctx.createGain();
      g.gain.value = [0.5, 0.35, 0.18][i];
      o.connect(g).connect(this.engineFilter);
      o.start();
      this.osc.push(o);
    });

    const loop = (type: BiquadFilterType, freq: number, q: number, out: AudioNode) => {
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = 0;
      src.connect(f).connect(g).connect(out);
      src.start(0, Math.random());
      return { g, f };
    };
    const s = loop("bandpass", 1100, 7, this.master);
    this.screech = s.g;
    this.screechFilter = s.f;
    this.nitroGain = loop("highpass", 1800, 0.7, this.master).g;
    this.windGain = loop("lowpass", 700, 0.5, this.master).g;
    this.cityGain = loop("lowpass", 220, 0.4, this.amb).g;
    this.rainGain = loop("bandpass", 3200, 0.4, this.amb).g;
    // soundtrack bus — procedurally sequenced original tracks, phone-friendly levels
    this.musicGain = ctx.createGain();
    this.musicGain.gain.value = 0;
    this.musicGain.connect(this.master);
    this.applyVolume();
  }

  setVolume(volume: number, ambience: number, muted: boolean) {
    this.volume = volume;
    this.ambience = ambience;
    this.muted = muted;
    this.applyVolume();
  }
  private applyVolume() {
    if (!this.ctx) return;
    this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.05);
    this.amb.gain.setTargetAtTime(this.ambience, this.ctx.currentTime, 0.05);
  }

  update(dt: number, s: { active: boolean; rpm: number; throttle: number; slip: number; nitro: boolean; speed: number; rain: number; tone?: number }) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const set = (p: AudioParam, v: number, k = 0.06) => p.setTargetAtTime(v, t, k);
    // per-car engine character: 0 = big lazy thunder, 1 = high-revving screamer
    const tone = Math.min(1, Math.max(0, s.tone ?? 0.5));
    const idle = 36 + tone * 14;
    const boost = s.active && s.nitro ? 1 : 0;
    const f = (idle + s.rpm * (150 + tone * 60)) * (0.85 + tone * 0.35) * (1 + boost * 0.13);
    set(this.osc[0].frequency, f, 0.03);
    set(this.osc[1].frequency, f * (0.5 - tone * 0.04), 0.03);
    set(this.osc[2].frequency, f * (1.38 + tone * 0.28), 0.03);
    set(this.engineFilter.frequency, 240 + tone * 380 + s.rpm * (1400 + tone * 500) + s.throttle * 700 + boost * 900);
    this.engineFilter.Q.value = 2.4 + tone * 1.4;
    set(this.engineGain.gain, s.active ? 0.07 + s.throttle * 0.09 + s.rpm * 0.04 + boost * 0.02 : 0);
    set(this.screech.gain, s.active ? Math.min(0.22, s.slip * 0.3) : 0, 0.05);
    set(this.screechFilter.frequency, 850 + s.speed * 9);
    set(this.nitroGain.gain, s.active && s.nitro ? 0.16 : 0, 0.08);
    set(this.windGain.gain, s.active ? Math.min(0.2, s.speed * s.speed * 0.000035) : 0);
    set(this.cityGain.gain, 0.22, 0.5);
    set(this.rainGain.gain, s.rain * 0.16, 0.5);
    this.hornTimer -= dt;
    if (this.hornTimer <= 0 && s.active) {
      this.hornTimer = 7 + Math.random() * 12;
      this.tone(330 + Math.random() * 90, 0.35, 0.025, "square", 0, this.amb);
    }
  }

  private tone(freq: number, dur: number, gain: number, type: OscillatorType = "sine", delay = 0, out?: AudioNode, slide = 1) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide !== 1) o.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(out ?? this.master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private burst(freq: number, dur: number, gain: number, type: BiquadFilterType = "lowpass") {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(60, freq * 0.2), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random());
    src.stop(t + dur);
  }

  crash(strength: number) {
    this.burst(1600, 0.45, Math.min(0.8, 0.15 + strength * 0.04));
    this.tone(90, 0.3, Math.min(0.5, 0.1 + strength * 0.03), "triangle", 0, undefined, 0.4);
  }
  shift() {
    this.burst(2600, 0.09, 0.12, "bandpass");
    this.tone(120, 0.08, 0.1, "square", 0, undefined, 0.6);
  }
  nitroStart() {
    this.burst(5000, 0.7, 0.25, "bandpass");
    this.tone(180, 0.6, 0.12, "sawtooth", 0, undefined, 3);
  }
  ui() {
    this.tone(660, 0.07, 0.08, "triangle");
    this.tone(990, 0.09, 0.06, "triangle", 0.04);
  }
  chime() {
    [660, 880, 1320].forEach((f, i) => this.tone(f, 0.25, 0.12, "triangle", i * 0.08));
  }
  beep(go = false) {
    this.tone(go ? 1040 : 520, go ? 0.5 : 0.18, 0.2, "square");
  }
  whoosh() {
    this.burst(1400, 0.28, 0.18, "bandpass");
  }
  fail() {
    [330, 262, 196].forEach((f, i) => this.tone(f, 0.3, 0.14, "sawtooth", i * 0.14));
  }

  dispose() {
    this.stopMusic();
    void this.ctx?.close();
    this.ctx = null;
  }

  // ── soundtrack: three original procedurally-sequenced tracks ──
  static MUSIC_NAMES = ["BAZAAR NIGHTS", "NEON RING", "MONSOON DRIVE"];

  setMusicVolume(v: number) {
    this.musicVol = Math.min(1, Math.max(0, v));
    this.applyMusicGain();
  }

  /** off = silence, menu = full mix, race = auto-ducked under the engine. */
  setMusicScene(scene: "off" | "menu" | "race") {
    if (scene === this.musicScene) return;
    this.musicScene = scene;
    if (scene === "off") {
      this.stopMusic();
      return;
    }
    if (!this.ctx || this.failed) return;
    this.musicTrack = (this.musicTrack + 1) % 3;
    this.musicStep = 0;
    this.musicNext = this.ctx.currentTime + 0.08;
    this.applyMusicGain();
    if (!this.musicTimer) this.musicTimer = setInterval(() => this.musicSchedule(), 60);
  }

  private applyMusicGain() {
    if (!this.ctx) return;
    const scene = this.musicScene === "race" ? 0.42 : this.musicScene === "menu" ? 0.8 : 0;
    this.musicGain.gain.setTargetAtTime(this.musicVol * scene, this.ctx.currentTime, 0.4);
  }

  private stopMusic() {
    if (this.musicTimer) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    if (this.ctx) this.applyMusicGain();
  }

  private musicSchedule() {
    const ctx = this.ctx;
    if (!ctx || this.musicScene === "off") return;
    const bpm = this.musicTrack === 0 ? 96 : this.musicTrack === 1 ? 126 : 80;
    const stepDur = 60 / bpm / (this.musicTrack === 2 ? 2 : 4);
    while (this.musicNext < ctx.currentTime + 0.4) {
      this.musicPlay(this.musicTrack, this.musicStep % 32, Math.max(0.02, this.musicNext - ctx.currentTime));
      this.musicStep++;
      this.musicNext += stepDur;
    }
  }

  /** One sequenced step: kick / hat / bass / lead per track pattern. */
  private musicPlay(track: number, step: number, delay: number) {
    const d = 60 / (track === 0 ? 96 : track === 1 ? 126 : 80) / (track === 2 ? 2 : 4);
    if (track === 0) {
      // BAZAAR NIGHTS — D minor, warm kick, tabla-flavoured ghost beats, pentatonic pluck
      if (step % 16 === 0 || step % 16 === 8 || step === 6 || step === 22) this.mKick(delay, step % 16 === 8 ? 0.4 : 0.55);
      if (step % 2 === 1) this.mHat(delay, step % 4 === 3 ? 0.07 : 0.035);
      const bass: Record<number, number> = { 0: 73.42, 3: 73.42, 8: 87.31, 11: 87.31, 16: 65.41, 19: 65.41, 24: 58.27, 27: 58.27 };
      if (bass[step] !== undefined) this.mNote(bass[step], d * 1.7, 0.26, "square", delay, 520);
      const lead: Record<number, number> = { 4: 440, 12: 349.23, 20: 392, 26: 293.66, 28: 523.25 };
      if (lead[step] !== undefined) this.mNote(lead[step], d * 1.4, 0.15, "triangle", delay, 1800);
    } else if (track === 1) {
      // NEON RING — four-on-floor synthwave with 16th arp
      if (step % 4 === 0) this.mKick(delay, 0.5);
      if (step % 4 === 2) this.mHat(delay, 0.055);
      if (step % 2 === 0) this.mNote(55, d * 0.9, 0.2, "sawtooth", delay, 300);
      const arp = [220, 261.63, 329.63, 440];
      this.mNote(arp[step % 4], d * 0.8, 0.1, "square", delay, 2600);
      if (step === 0) for (const f of [110, 164.81, 220]) this.mNote(f, d * 20, 0.04, "sawtooth", delay, 900);
    } else {
      // MONSOON DRIVE — 80 bpm pads and sub for the wet ring
      if (step === 0 || step === 16) this.mKick(delay, 0.32);
      if (step % 8 === 4) this.mHat(delay, 0.03);
      if (step === 0) for (const f of [146.83, 174.61, 220]) this.mNote(f, d * 14, 0.05, "sawtooth", delay, 700);
      if (step === 16) for (const f of [116.54, 146.83, 174.61]) this.mNote(f, d * 14, 0.05, "sawtooth", delay, 700);
      if (step === 0 || step === 16) this.mNote(step === 0 ? 73.42 : 58.27, d * 6, 0.2, "sine", delay, 200);
      const keys: Record<number, number> = { 6: 349.23, 14: 440, 22: 293.66, 30: 523.25 };
      if (keys[step] !== undefined) this.mNote(keys[step], d * 2.4, 0.09, "sine", delay, 2000);
    }
  }

  private mKick(delay: number, gain: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = "sine";
    o.frequency.setValueAtTime(120, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.16);
    g.gain.setValueAtTime(gain * 0.6, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
    o.connect(g).connect(this.musicGain);
    o.start(t);
    o.stop(t + 0.24);
  }

  private mHat(delay: number, gain: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = "highpass";
    f.frequency.value = 6500;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    src.connect(f).connect(g).connect(this.musicGain);
    src.start(t, Math.random());
    src.stop(t + 0.06);
  }

  private mNote(freq: number, dur: number, gain: number, type: OscillatorType, delay: number, cutoff: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    const f = ctx.createBiquadFilter();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.value = freq;
    f.type = "lowpass";
    f.frequency.value = cutoff;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(f).connect(g).connect(this.musicGain);
    o.start(t);
    o.stop(t + dur + 0.05);
  }
}
