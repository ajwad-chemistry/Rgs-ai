export type Action = "gas" | "brake" | "left" | "right" | "drift" | "nitro" | "reverse";
export type Command = "camera" | "pause" | "reset";

const KEYS: Record<string, Action> = {
  KeyW: "gas", ArrowUp: "gas",
  KeyS: "brake", ArrowDown: "brake",
  KeyA: "left", ArrowLeft: "left",
  KeyD: "right", ArrowRight: "right",
  Space: "drift",
  ShiftLeft: "nitro", ShiftRight: "nitro",
  KeyX: "reverse",
};
const COMMANDS: Record<string, Command> = { KeyC: "camera", Escape: "pause", KeyP: "pause", KeyR: "reset" };

/** Merges keyboard, analog wheel and touch button state. Each source is tracked separately so releases never stick. */
export class Input {
  private keys = new Set<string>();
  private touches = new Map<number, Action>();
  private wheels = new Map<number, number>(); // analog steering, -1..1 per pointer
  onCommand: (c: Command) => void = () => {};
  driving = false;
  /** Configurable deadzone 0..0.2 (settings), applied to analog steering. */
  deadzone = 0.02;
  /** Smoothed digital steering (keyboard / steer pad): ramps in, springs back. */
  private keySteer = 0;
  /** Smoothed analog steering: slews toward the pointer target so a flick can
   *  never snap the car to full lock; return-to-centre is firmer than turn-in. */
  private anaSteer = 0;

  constructor() {
    if (typeof window !== "undefined") {
      window.addEventListener("keydown", this.down);
      window.addEventListener("keyup", this.up);
      window.addEventListener("blur", this.clear);
    }
  }

  private down = (e: KeyboardEvent) => {
    const cmd = COMMANDS[e.code];
    if (cmd) {
      if (!e.repeat) this.onCommand(cmd);
      e.preventDefault();
      return;
    }
    if (KEYS[e.code]) {
      this.keys.add(e.code);
      if (this.driving) e.preventDefault();
    }
  };
  private up = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  press(pointer: number, action: Action) {
    this.touches.set(pointer, action);
    this.wheels.delete(pointer);
  }
  release(pointer: number) {
    this.touches.delete(pointer);
    this.wheels.delete(pointer);
  }
  /** Analog steering wheel input, -1 hard left .. 1 hard right. */
  setSteer(pointer: number, value: number) {
    const v = Math.min(1, Math.max(-1, value));
    if (v === 0) {
      // spring-back: drop both the analog value and the mapped touch action
      this.wheels.delete(pointer);
      this.touches.delete(pointer);
    } else {
      this.touches.set(pointer, v < 0 ? "left" : "right");
      this.wheels.set(pointer, v);
    }
  }
  /** Merged steering: analog wheel values, else discrete buttons/keys.
   *  Applies the configurable deadzone, then a progressive response curve
   *  (gentle around centre for precision, stronger toward the locks). */
  steerValue(dt = 1 / 60): number {
    let v: number;
    if (this.wheels.size || this.anaSteer !== 0) {
      let analog = 0;
      for (const w of this.wheels.values()) analog += w;
      const target = Math.min(1, Math.max(-1, analog));
      // slew limiter: pulling NEW lock from centre is heavy (3.4/s), easing
      // off, centring or reversing is firmer (5.5/s) — a jump in pointer
      // position is never applied instantly, killing the touch oversteer snap
      const same = Math.sign(target) === Math.sign(this.anaSteer);
      const inc = Math.abs(target) > Math.abs(this.anaSteer);
      const rate = inc && (this.anaSteer === 0 || same) ? 3.4 : 5.5;
      const d = rate * Math.min(1 / 30, Math.max(1 / 240, dt));
      this.anaSteer += Math.min(d, Math.max(-d, target - this.anaSteer));
      v = this.anaSteer;
    } else {
      // progressive digital response: ramped turn-in (no jumps), quicker spring-back to centre
      const target = this.is("right") ? 1 : this.is("left") ? -1 : 0;
      const rate = target === 0 || target !== Math.sign(this.keySteer) ? 5.6 : 2.8; // heavier: slower turn-in, firmer spring-back
      const d = rate * Math.min(1 / 30, Math.max(1 / 240, dt));
      this.keySteer += Math.min(d, Math.max(-d, target - this.keySteer));
      v = this.keySteer;
    }
    const dz = Math.min(0.2, Math.max(0, this.deadzone));
    const sign = Math.sign(v);
    const a = Math.abs(v);
    const scaled = a <= dz ? 0 : (a - dz) / (1 - dz);
    // progressive curve keeps small corrections smooth and full lock decisive
    return sign * Math.pow(scaled, 1.45);
  }
  clear = () => {
    this.keys.clear();
    this.touches.clear();
    this.wheels.clear();
    this.keySteer = 0;
    this.anaSteer = 0;
  };

  is(a: Action) {
    for (const k of this.keys) if (KEYS[k] === a) return true;
    for (const t of this.touches.values()) if (t === a) return true;
    return false;
  }

  dispose() {
    if (typeof window === "undefined") return;
    window.removeEventListener("keydown", this.down);
    window.removeEventListener("keyup", this.up);
    window.removeEventListener("blur", this.clear);
  }
}
