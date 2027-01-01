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

  constructor() {
    window.addEventListener("keydown", this.down);
    window.addEventListener("keyup", this.up);
    window.addEventListener("blur", this.clear);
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
    if (v === 0) this.wheels.delete(pointer);
    else {
      this.touches.set(pointer, v < 0 ? "left" : "right");
      this.wheels.set(pointer, v);
    }
  }
  /** Merged steering: analog wheel values, else discrete buttons/keys. */
  steerValue(): number {
    let analog = 0;
    for (const v of this.wheels.values()) analog += v;
    if (this.wheels.size) return Math.min(1, Math.max(-1, analog));
    return this.is("right") ? 1 : this.is("left") ? -1 : 0;
  }
  clear = () => {
    this.keys.clear();
    this.touches.clear();
    this.wheels.clear();
  };

  is(a: Action) {
    for (const k of this.keys) if (KEYS[k] === a) return true;
    for (const t of this.touches.values()) if (t === a) return true;
    return false;
  }

  dispose() {
    window.removeEventListener("keydown", this.down);
    window.removeEventListener("keyup", this.up);
    window.removeEventListener("blur", this.clear);
  }
}
