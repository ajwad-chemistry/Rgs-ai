export type Action = "gas" | "brake" | "left" | "right" | "drift" | "nitro";
export type Command = "camera" | "pause" | "reset";

const KEYS: Record<string, Action> = {
  KeyW: "gas", ArrowUp: "gas",
  KeyS: "brake", ArrowDown: "brake",
  KeyA: "left", ArrowLeft: "left",
  KeyD: "right", ArrowRight: "right",
  Space: "drift",
  ShiftLeft: "nitro", ShiftRight: "nitro",
};
const COMMANDS: Record<string, Command> = { KeyC: "camera", Escape: "pause", KeyP: "pause", KeyR: "reset" };

/** Merges keyboard and touch state. Each source is tracked separately so releases never stick. */
export class Input {
  private keys = new Set<string>();
  private touches = new Map<number, Action>();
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
  }
  release(pointer: number) {
    this.touches.delete(pointer);
  }
  clear = () => {
    this.keys.clear();
    this.touches.clear();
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
