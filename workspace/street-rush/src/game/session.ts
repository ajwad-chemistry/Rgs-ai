/** Rules for each game mode: timers, checkpoints, scoring, win/lose and records. */
import { MISSIONS, type ModeId, type Mission } from "./config";
import type { SaveData } from "./save";
import { driverLevel, reward } from "./economy";
import { pushTx } from "./save";

export interface Result {
  title: string;
  success: boolean;
  rows: [string, string][];
  credits: number;
  record: boolean;
  mode: ModeId;
  mission: number;
}

export interface Banner {
  text: string;
  tone: "good" | "bad" | "info";
}

export const fmtTime = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, "0")}`;

export class Session {
  elapsed = 0;
  timeLeft = 0; // 0 when untimed
  timed = false;
  distance = 0;
  score = 0;
  overtakes = 0;
  nearMisses = 0;
  crashes = 0;
  health = 100;
  combo = 1;
  private comboTimer = 0;
  driftPending = 0;
  driftMult = 1;
  private driftTime = 0;
  private driftGrace = 0;
  checkpoint = 0;
  splits: number[] = [];
  checkpointEvery = 0;
  finishDistance = 0;
  done: Result | null = null;
  position = 1;
  banner: (b: Banner) => void = () => {};
  sound: (s: "chime" | "whoosh" | "fail") => void = () => {};
  mission: Mission | null = null;

  constructor(public mode: ModeId, public missionIndex: number, private lap: number, private save: SaveData) {
    if (mode === "career") {
      const m = (this.mission = MISSIONS[missionIndex]);
      if (m.type === "race") this.finishDistance = m.target;
      else {
        this.timed = true;
        this.timeLeft = m.time;
        if (m.type === "sprint") {
          this.finishDistance = m.target;
          this.checkpointEvery = m.target >= 3000 ? 500 : 400;
        }
      }
    } else if (mode === "timetrial") {
      this.timed = true;
      this.timeLeft = 24;
      this.finishDistance = lap;
      this.checkpointEvery = lap / 8;
    } else if (mode === "traffic" || mode === "drift") {
      this.timed = true;
      this.timeLeft = 90;
    }
  }

  get objective(): string {
    const m = this.mission;
    if (m) {
      if (m.type === "overtake") return `Overtakes ${this.overtakes}/${m.target}`;
      if (m.type === "drift") return `Drift ${Math.round(this.score).toLocaleString()} / ${m.target.toLocaleString()}`;
      return `${Math.max(0, m.target - this.distance).toFixed(0)} m to finish`;
    }
    if (this.mode === "timetrial") return `Checkpoint ${this.checkpoint}/8`;
    if (this.mode === "traffic") return `Crashes ${this.crashes}/3`;
    if (this.mode === "drift") return "Chain slides for multipliers";
    return `Integrity ${Math.max(0, Math.round(this.health))}%`;
  }

  get progress() {
    const m = this.mission;
    if (m?.type === "overtake") return this.overtakes / m.target;
    if (m?.type === "drift") return this.score / m.target;
    if (this.finishDistance) return this.distance / this.finishDistance;
    if (this.mode === "endless") return this.health / 100;
    return this.timed ? this.timeLeft / 90 : 0;
  }

  /** Traffic density 0..1 for the current moment. */
  get density() {
    if (this.mission) return this.mission.density;
    if (this.mode === "endless") return Math.min(1, 0.3 + this.distance / 7000);
    if (this.mode === "traffic") return Math.min(1, 0.7 + this.elapsed / 200);
    if (this.mode === "drift") return 0.07;
    return 0.35;
  }

  crash(strength: number) {
    // while sliding, a light brush doesn't wipe the chain
    if (this.done || strength < (this.driftPending > 0 ? 7 : 4)) return;
    this.crashes++;
    this.combo = 1;
    this.comboTimer = 0;
    if (this.driftPending > 0) {
      this.driftPending = 0;
      this.driftTime = 0;
      this.banner({ text: "DRIFT LOST", tone: "bad" });
    } else this.banner({ text: "IMPACT", tone: "bad" });
    if (this.mode === "endless") this.health -= Math.min(45, strength * 2.2);
  }

  /** Crest-launch airtime: rewarded only for genuinely airborne moments (>= 0.25 s estimated). */
  airtime(seconds: number) {
    if (seconds < 0.25) return;
    const r = this.award("airtime", seconds);
    this.score += Math.round(seconds * 120);
    this.banner({ text: `AIRTIME ${seconds.toFixed(1)}s  ◈${r.credits}`, tone: "good" });
    this.sound("whoosh");
  }

  /** Nitro shunt into the back of traffic: arcade takedown feedback. */
  takedown() {
    const r = this.award("shunt");
    this.score += 250;
    this.banner({ text: `TAKEDOWN!  ◈${r.credits}`, tone: "good" });
  }

  private credit(amount: number, label?: string) {
    const gain = Math.max(0, Math.round(amount));
    this.save.credits = Math.max(0, this.save.credits + gain);
    if (label && gain > 0) pushTx(this.save, label, gain);
  }

  private addXp(amount: number) {
    const before = driverLevel(this.save.xp).level;
    this.save.xp = Math.max(0, this.save.xp + Math.max(0, Math.round(amount)));
    const after = driverLevel(this.save.xp).level;
    if (after > before) {
      this.banner({ text: `DRIVER LV ${after}`, tone: "good" });
      this.sound("chime");
    }
  }

  private award(kind: "nearMiss" | "overtake" | "drift" | "checkpoint" | "race" | "airtime" | "shunt", value = 0) {
    const r = reward(kind, value);
    const labels = {
      nearMiss: value > 1 ? `Near miss ×${Math.round(value)}` : "Near miss",
      overtake: "Overtake",
      drift: "Drift banked",
      checkpoint: "Checkpoint",
      race: this.mission ? `Mission · ${this.mission.name}` : "Race payout",
      airtime: "Airtime",
      shunt: "Takedown",
    } as const;
    this.credit(r.credits, labels[kind]);
    this.addXp(r.xp);
    return r;
  }

  nearMiss(oncoming: boolean) {
    if (this.done) return;
    this.nearMisses++;
    this.combo = Math.min(8, this.combo + 1);
    this.comboTimer = 4;
    const pts = (oncoming ? 220 : 100) * this.combo;
    if (this.mode === "traffic" || this.mode === "endless") this.score += pts;
    const r = this.award("nearMiss", this.combo);
    this.banner({ text: `${oncoming ? "ONCOMING " : ""}NEAR MISS  +${this.mode === "traffic" || this.mode === "endless" ? pts : "NITRO"}  ◈${r.credits}`, tone: "good" });
    this.sound("whoosh");
  }

  overtake() {
    if (this.done) return;
    this.overtakes++;
    if (this.mode === "traffic") this.score += 50 * this.combo;
    const r = this.award("overtake");
    if (this.mission?.type === "overtake") this.banner({ text: `OVERTAKE ${this.overtakes}/${this.mission.target}  ◈${r.credits}`, tone: "info" });
  }

  update(dt: number, advance: number, speed: number, drifting: boolean, angle: number) {
    if (this.done) return;
    this.elapsed += dt;
    const before = this.distance;
    this.distance = Math.max(0, this.distance + advance);
    const gained = Math.max(0, this.distance - before);
    if (this.mode === "endless") this.score += gained * (1 + speed / 80);
    if (this.mode === "traffic") this.score += gained * 0.4 * (speed > 25 ? this.combo : 0.5);
    this.comboTimer -= dt;
    if (this.comboTimer <= 0) this.combo = 1;

    // drift chain
    if (drifting && angle > 0.12 && speed > 10) {
      this.driftTime += dt;
      this.driftGrace = 1.3;
      this.driftMult = Math.min(5, 1 + Math.floor(this.driftTime / 1.4));
      this.driftPending += speed * Math.min(angle, 0.8) * dt * 9 * this.driftMult;
      // long chains bank in instalments (keeping the multiplier) so one late mistake isn't ruinous
      if (this.driftPending >= 2500) {
        const keep = this.driftTime;
        const mult = this.driftMult;
        this.bank();
        this.driftTime = keep;
        this.driftMult = mult;
        this.driftGrace = 1.3;
      }
    } else if (this.driftPending > 0 || this.driftTime > 0) {
      this.driftGrace -= dt;
      if (this.driftGrace <= 0) this.bank();
    }

    if (this.timed) this.timeLeft -= dt;

    if (this.checkpointEvery) {
      const next = (this.checkpoint + 1) * this.checkpointEvery;
      if (this.distance >= next - 0.01) {
        this.checkpoint++;
        this.splits.push(this.elapsed);
        const bonus = this.mode === "timetrial" ? 15 : this.mission!.target >= 4000 ? 12 : 9;
        const final = this.distance >= this.finishDistance - 0.5;
        if (!final) {
          this.timeLeft += bonus;
          const r = this.award("checkpoint");
          let delta = "";
          const ref = this.mode === "timetrial" ? this.save.splits[this.checkpoint - 1] : undefined;
          if (ref) delta = `  ${this.elapsed - ref >= 0 ? "+" : "−"}${Math.abs(this.elapsed - ref).toFixed(2)}`;
          this.banner({ text: `CHECKPOINT +${bonus}s  ◈${r.credits}${delta}`, tone: "good" });
          this.sound("chime");
        }
      }
    }
    this.evaluate();
  }

  private bank() {
    if (this.driftPending >= 20) {
      const pts = Math.round(this.driftPending);
      if (this.mode === "drift" || this.mission?.type === "drift") this.score += pts;
      else if (this.mode === "endless") this.score += pts * 0.5;
      const r = this.award("drift", pts);
      this.banner({ text: `DRIFT BANKED +${pts}  ◈${r.credits}`, tone: "good" });
    }
    this.driftPending = 0;
    this.driftTime = 0;
    this.driftMult = 1;
  }

  private evaluate() {
    const m = this.mission;
    const finished = this.finishDistance > 0 && this.distance >= this.finishDistance;
    const timeout = this.timed && this.timeLeft <= 0;
    if (m) {
      if (m.type === "race" && finished) {
        const need = this.missionIndex === MISSIONS.length - 1 ? 1 : 2;
        this.end(this.position <= need, this.position <= need ? "MISSION COMPLETE" : "OUT OF THE MONEY", [["Position", `${this.position} / ${m.rivals + 1}`], ["Time", fmtTime(this.elapsed)]]);
      } else if (m.type === "sprint" && (finished || timeout)) {
        this.end(finished, finished ? "MISSION COMPLETE" : "OUT OF TIME", [["Distance", `${Math.min(this.distance, m.target).toFixed(0)} m`], ["Time", fmtTime(this.elapsed)]]);
      } else if (m.type === "overtake" && (this.overtakes >= m.target || timeout)) {
        const ok = this.overtakes >= m.target;
        this.end(ok, ok ? "MISSION COMPLETE" : "OUT OF TIME", [["Overtakes", `${this.overtakes} / ${m.target}`], ["Near misses", `${this.nearMisses}`]]);
      } else if (m.type === "drift") {
        if (timeout) this.bank();
        if (this.score >= m.target || timeout) {
          const ok = this.score >= m.target;
          this.end(ok, ok ? "MISSION COMPLETE" : "OUT OF TIME", [["Drift score", Math.round(this.score).toLocaleString()], ["Target", m.target.toLocaleString()]]);
        }
      }
      return;
    }
    if (this.mode === "endless" && this.health <= 0) {
      const best = this.save.best;
      const record = this.score > best.endless;
      best.endless = Math.max(best.endless, Math.round(this.score));
      best.endlessDistance = Math.max(best.endlessDistance, Math.round(this.distance));
      this.end(true, "WRECKED", [["Score", Math.round(this.score).toLocaleString()], ["Distance", `${(this.distance / 1000).toFixed(2)} km`], ["Near misses", `${this.nearMisses}`], ["Best score", best.endless.toLocaleString()]], Math.round(this.score / 12), record);
    } else if (this.mode === "timetrial" && (finished || timeout)) {
      if (finished) {
        const best = this.save.best.timetrial;
        const record = !best || this.elapsed < best;
        if (record) {
          this.save.best.timetrial = this.elapsed;
          this.save.splits = this.splits.slice();
        }
        this.end(true, "LAP COMPLETE", [["Lap time", fmtTime(this.elapsed)], ["Best lap", fmtTime(this.save.best.timetrial)], ["Lap length", `${(this.lap / 1000).toFixed(2)} km`]], record ? 1800 : 900, record);
      } else this.end(false, "OUT OF TIME", [["Checkpoints", `${this.checkpoint} / 8`], ["Distance", `${(this.distance / 1000).toFixed(2)} km`]], this.checkpoint * 80);
    } else if ((this.mode === "traffic" && (timeout || this.crashes >= 3)) || (this.mode === "drift" && timeout)) {
      if (this.mode === "drift") this.bank();
      const key = this.mode as "traffic" | "drift";
      const s = Math.round(this.score);
      const record = s > this.save.best[key];
      this.save.best[key] = Math.max(this.save.best[key], s);
      const rows: [string, string][] = [["Score", s.toLocaleString()], ["Best", this.save.best[key].toLocaleString()]];
      if (key === "traffic") rows.push(["Near misses", `${this.nearMisses}`], ["Overtakes", `${this.overtakes}`]);
      this.end(this.crashes < 3, this.crashes >= 3 && key === "traffic" ? "THREE STRIKES" : "TIME UP", rows, Math.round(s / 10), record);
    }
  }

  private end(success: boolean, title: string, rows: [string, string][], credits = 0, record = false) {
    if (this.done) return;
    const m = this.mission;
    if (m) {
      // full reward on the first clear, a fraction on replays
      const first = success && this.missionIndex >= this.save.career;
      credits = success ? (first ? m.reward : Math.round(m.reward * 0.25)) : 0;
      if (first) this.save.career = this.missionIndex + 1;
    }
    // payout routed through the economy rules so credits/xp stay clamped and consistent
    if (credits > 0) {
      const r = this.award("race", credits);
      credits = r.credits;
    }
    this.done = { title, success, rows, credits, record, mode: this.mode, mission: this.missionIndex };
    this.sound(success ? "chime" : "fail");
  }
}
