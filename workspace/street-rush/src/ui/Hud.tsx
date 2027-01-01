import { useEffect, useRef } from "react";
import type { Game, Hud } from "../game/game";
import type { Banner } from "../game/session";
import { fmtTime } from "../game/session";

const ARC = 2 * Math.PI * 70 * 0.72;

export function HudView({ hud, game, banner, onPause, touch }: { hud: Hud; game: Game; banner: (Banner & { id: number }) | null; onPause: () => void; touch: boolean }) {
  const map = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    game.setMinimap(map.current);
    return () => game.setMinimap(null);
  }, [game]);
  const mode = game.session?.mode;
  const scored = mode !== "timetrial" && !(game.session?.mission && game.session.mission.type !== "drift");
  const low = hud.timeLeft !== null && hud.timeLeft < 10;
  // high-speed wind streaks: fade in past ~72% of the car's top speed
  const ratio = game.vehicle ? hud.speed / (game.vehicle.stats.topSpeed * 3.6) : 0;
  const wind = Math.max(0, Math.min(0.5, ((ratio - 0.72) / 0.28) * 0.5));
  const nitroState = hud.boosting ? " on" : hud.nitro >= 0.99 ? " full" : hud.nitro < 0.18 ? " low" : "";

  return (
    <div className="hud" data-testid="hud">
      {hud.boosting && <div className="speedlines" />}
      {wind > 0.02 && <div className="windlines" style={{ opacity: wind }} />}
      {hud.drafting && <div className="slipcue">SLIPSTREAM · NITRO +</div>}

      <div className="hud-tl">
        {hud.racers > 1 && (
          <div className="hud-position">
            <b>{hud.position}</b>
            <span>/{hud.racers}</span>
          </div>
        )}
        <div className="plate">
          <div className="label">{game.session?.mission?.name ?? mode?.replace("timetrial", "time trial")}</div>
          <div className="objective">{hud.objective}</div>
          <div className="bar">
            <i style={{ width: `${hud.progress * 100}%` }} />
          </div>
        </div>
        {scored && (
          <div className="plate score">
            <div className="label">Score</div>
            <div className="big">{hud.score.toLocaleString()}</div>
            {hud.combo > 1 && <div className="combo">COMBO ×{hud.combo}</div>}
          </div>
        )}
      </div>

      <div className="hud-tc">
        <div className={"timer" + (low ? " low" : "")}>{fmtTime(hud.timeLeft ?? hud.time)}</div>
        <div className="label">
          {hud.timeLeft !== null ? "Time left" : "Race time"} · {(hud.distance / 1000).toFixed(2)} km
        </div>
        {hud.drift > 0 && (
          <div className="driftscore">
            DRIFT {hud.drift.toLocaleString()} <em>×{hud.driftMult}</em>
          </div>
        )}
      </div>

      <div className="hud-tr">
        <div className="row" onMouseDown={(e) => e.preventDefault() /* keep Space for drifting, not button clicks */}>
          <button className="iconbtn" onClick={() => game.cycleCamera()} aria-label="Change camera">
            ◉ <small>{hud.camera}</small>
          </button>
          <button className="iconbtn" onClick={onPause} aria-label="Pause">
            ❚❚
          </button>
        </div>
        <canvas ref={map} width={300} height={300} className="minimap" />
      </div>

      <div className={"cluster" + (touch ? " touchy" : "")}>
        <svg viewBox="0 0 180 180">
          <circle cx="90" cy="90" r="70" className="dial" strokeDasharray={`${ARC} 999`} transform="rotate(140 90 90)" />
          <circle cx="90" cy="90" r="70" className={"rpm" + (hud.rpm > 0.9 ? " red" : "")} strokeDasharray={`${ARC * hud.rpm} 999`} transform="rotate(140 90 90)" />
        </svg>
        <div className="speed">
          <b>{hud.speed}</b>
          <span>KM/H</span>
        </div>
        <div className="gear">{hud.gear}</div>
        <div className={"nitro" + nitroState}>
          <span>NITRO</span>
          <div>
            <i style={{ width: `${hud.nitro * 100}%` }} />
          </div>
        </div>
      </div>

      <div className={"wheelwidget" + (game.reduceMotion ? " rm" : "")} aria-hidden>
        <svg viewBox="0 0 100 100" style={{ transform: `rotate(${hud.steer * 120}deg)` }}>
          <circle cx="50" cy="50" r="40" className="wrim" />
          <rect x="46" y="14" width="8" height="26" rx="3" className="wspoke" />
          <rect x="16" y="46" width="26" height="8" rx="3" className="wspoke" />
          <rect x="58" y="46" width="26" height="8" rx="3" className="wspoke" />
          <circle cx="50" cy="50" r="13" className="whub" />
          <path d="M50 50 L50 40 A10 10 0 0 1 59 45 Z" fill="#2f7fd1" />
          <path d="M50 50 L59 55 A10 10 0 0 1 50 60 Z" fill="#eef1f6" />
          <path d="M50 50 L41 55 A10 10 0 0 1 41 45 Z" fill="#2f7fd1" />
          <path d="M50 50 L50 40 A10 10 0 0 0 41 45 Z" fill="#eef1f6" />
        </svg>
        <div className="wleds">
          {Array.from({ length: 9 }, (_, i) => (
            <i key={i} className={hud.rpm * 9 > i + 0.4 ? (i < 5 ? "g" : i < 8 ? "a" : "r") : ""} />
          ))}
        </div>
      </div>
      {banner && (
        <div key={banner.id} className={"banner " + banner.tone}>
          {banner.text}
        </div>
      )}
      {hud.countdown && game.session?.mission && (
        <div className="staging" key={game.session.mission.name}>
          <b>{game.session.mission.name}</b>
          <span>{game.session.mission.brief}</span>
        </div>
      )}
      {hud.countdown && (
        <div key={hud.countdown} className="countdown">
          {hud.countdown}
        </div>
      )}
      {hud.wrongWay && <div className="wrongway">WRONG WAY — press {touch ? "⟲" : "R"} to reset</div>}
      {!touch && hud.time < 7 && <div className="hint">W/↑ accelerate · S/↓ brake · A D steer · SPACE drift · SHIFT nitro · C camera · R reset · ESC pause</div>}
    </div>
  );
}
