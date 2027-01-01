import { useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from "react";
import type { Game } from "../game/game";
import type { Action } from "../game/input";

function Pedal({ game, action, className, children, label }: { game: Game; action: Action; className: string; children: ReactNode; label?: string }) {
  const [down, setDown] = useState(false);
  const press = (e: RPointerEvent) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    game.input.press(e.pointerId, action);
    setDown(true);
  };
  const release = (e: RPointerEvent) => {
    game.input.release(e.pointerId);
    setDown(false);
  };
  return (
    <button
      className={`pedal ${className}${down ? " down" : ""}`}
      onPointerDown={press}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
      onContextMenu={(e) => e.preventDefault()}
      aria-label={label ?? String(action)}
    >
      {children}
    </button>
  );
}

/** Real rotary steering wheel: drag rotates the rim, releasing lets it spring back. */
function SteeringWheel({ game }: { game: Game }) {
  const [angle, setAngle] = useState(0);
  const dragging = useRef(false);
  const last = useRef(0);
  const start = (e: RPointerEvent) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    dragging.current = true;
    last.current = e.clientX;
  };
  const move = (e: RPointerEvent) => {
    if (!dragging.current || !e.currentTarget.hasPointerCapture?.(e.pointerId)) return;
    const dx = e.clientX - last.current;
    last.current = e.clientX;
    setAngle((a) => {
      // calmer rotary travel: ~167 px of rim drag for full lock (was ~70 px —
      // a small thumb twitch used to slam the car into a full turn)
      const next = Math.max(-120, Math.min(120, a + dx * 0.72));
      game.input.setSteer(e.pointerId, next / 120);
      return next;
    });
  };
  const end = (e: RPointerEvent) => {
    if (!dragging.current) return;
    dragging.current = false;
    game.input.setSteer(e.pointerId, 0);
    setAngle(0);
  };
  return (
    <div
      className="wheelbox"
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="wheel" style={{ transform: `rotate(${angle}deg)` }}>
        <svg viewBox="0 0 100 100">
          <circle cx="50" cy="50" r="42" className="rim" />
          <rect x="46" y="12" width="8" height="26" rx="3" className="spoke" />
          <rect x="16" y="46" width="26" height="8" rx="3" className="spoke" />
          <rect x="58" y="46" width="26" height="8" rx="3" className="spoke" />
          <circle cx="50" cy="50" r="12" className="hub" />
        </svg>
        <i className="marker" />
      </div>
    </div>
  );
}

/** One pad for both directions, so a thumb can slide between left and right. */
function SteerPad({ game }: { game: Game }) {
  const [dir, setDir] = useState<"left" | "right" | null>(null);
  const update = (e: RPointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    const d = e.clientX < r.left + r.width / 2 ? "left" : "right";
    game.input.press(e.pointerId, d);
    setDir(d);
  };
  const release = (e: RPointerEvent) => {
    game.input.release(e.pointerId);
    setDir(null);
  };
  return (
    <div
      className="steerpad"
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture?.(e.pointerId);
        update(e);
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture?.(e.pointerId)) update(e);
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
      onContextMenu={(e) => e.preventDefault()}
    >
      <span className={dir === "left" ? "down" : ""}>◀</span>
      <span className={dir === "right" ? "down" : ""}>▶</span>
    </div>
  );
}

export function TouchControls({ game }: { game: Game }) {
  const [wheelMode, setWheelMode] = useState(() => localStorage.getItem("street-rush-wheel") !== "0");
  const toggle = () => {
    const next = !wheelMode;
    setWheelMode(next);
    localStorage.setItem("street-rush-wheel", next ? "1" : "0");
    game.audio.ui();
  };
  return (
    <div className="touch">
      {wheelMode ? <SteeringWheel game={game} /> : <SteerPad game={game} />}
      <button className="pedal swap" onClick={toggle} aria-label="Swap steering control">
        {wheelMode ? "PAD" : "WHEEL"}
      </button>
      <button className="pedal reset" onClick={() => game.resetCar()} aria-label="Reset car">
        ⟲
      </button>
      <button className="pedal cam" onClick={() => game.cycleCamera()} aria-label="Camera">
        CAM
      </button>
      <div className="pedals">
        <Pedal game={game} action="reverse" className="reverse">REV</Pedal>
        <Pedal game={game} action="drift" className="drift">H-BRAKE</Pedal>
        <Pedal game={game} action="nitro" className="nos">
          NITRO
        </Pedal>
        <Pedal game={game} action="brake" className="brake">BRAKE</Pedal>
        <Pedal game={game} action="gas" className="gas">GAS</Pedal>
      </div>
    </div>
  );
}
