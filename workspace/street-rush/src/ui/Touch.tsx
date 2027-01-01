import { useState, type PointerEvent as RPointerEvent, type ReactNode } from "react";
import type { Game } from "../game/game";
import type { Action } from "../game/input";

function Pedal({ game, action, className, children }: { game: Game; action: Action; className: string; children: ReactNode }) {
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
    >
      {children}
    </button>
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
  return (
    <div className="touch">
      <SteerPad game={game} />
      <button className="pedal reset" onClick={() => game.resetCar()} aria-label="Reset car">
        ⟲
      </button>
      <button className="pedal cam" onClick={() => game.cycleCamera()} aria-label="Camera">
        CAM
      </button>
      <div className="pedals">
        <Pedal game={game} action="drift" className="drift">DRIFT</Pedal>
        <Pedal game={game} action="nitro" className="nos">NITRO</Pedal>
        <Pedal game={game} action="brake" className="brake">BRAKE</Pedal>
        <Pedal game={game} action="gas" className="gas">GAS</Pedal>
      </div>
    </div>
  );
}
