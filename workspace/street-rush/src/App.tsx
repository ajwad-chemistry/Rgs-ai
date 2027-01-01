import { useEffect, useRef, useState } from "react";
import { Game, type Hud } from "./game/game";
import type { SaveData } from "./game/save";
import type { Banner, Result } from "./game/session";
import { MISSIONS, type ModeId } from "./game/config";
import { HudView } from "./ui/Hud";
import { TouchControls } from "./ui/Touch";
import { Credits, Garage, ModesPanel, SettingsPanel } from "./ui/Panels";
import { CosmosField } from "./ui/cosmos";

type View = "splash" | "loading" | "error" | "menu" | "modes" | "garage" | "settings" | "credits" | "playing" | "paused" | "result" | "replay";

const TIPS = [
  "Nitro recharges from near misses, overtakes and drifting.",
  "Wet roads cut grip — brake early through the mountain pass.",
  "Checkpoints add time on sprint missions.",
  "Upgrade Tires & Grip before power for faster lap times.",
  "The Grand Bridge and Mountain Pass sit on one 18 km loop.",
  "Drift with the handbrake to bank combo multipliers.",
  "Traffic lights stop AI traffic — you make the call.",
  "Rickshaws and bikes keep to the slow lanes; use them for overtakes.",
];

export default function App() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<Game | null>(null);
  const cosmosHost = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>("splash");
  const viewRef = useRef<View>("loading");
  const [load, setLoad] = useState({ p: 0, label: "Booting" });
  const [error, setError] = useState("");
  const [save, setSave] = useState<SaveData | null>(null);
  const [hud, setHud] = useState<Hud | null>(null);
  const [banner, setBanner] = useState<(Banner & { id: number }) | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [pauseSettings, setPauseSettings] = useState(false);
  const [touch, setTouch] = useState(() => window.matchMedia?.("(pointer: coarse)").matches ?? false);
  const [portrait, setPortrait] = useState(() => window.innerHeight > window.innerWidth);
  const [ignorePortrait, setIgnorePortrait] = useState(false);
  const [loadTip, setLoadTip] = useState(TIPS[0]);
  const [redeemOpen, setRedeemOpen] = useState(false);
  const [code, setCode] = useState("");
  const [redeemMsg, setRedeemMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [redeeming, setRedeeming] = useState(false);
  const redeem = async () => {
    if (!save || redeeming || !code.trim()) return;
    setRedeeming(true);
    setRedeemMsg(null);
    const out = await gameRef.current!.redeemCode(code);
    setRedeeming(false);
    setRedeemMsg(out);
    if (out.ok) {
      setCode("");
      window.setTimeout(() => setRedeemOpen(false), 1400);
    }
  };
  useEffect(() => {
    if (!gameRef.current) return;
    gameRef.current.setMusicScene(
      view === "playing" ? "race" : view === "menu" || view === "garage" || view === "modes" || view === "settings" || view === "credits" || view === "paused" || view === "result" ? "menu" : "off",
    );
  }, [view]);
  // COSMOS backdrop option: halo-star vortex starfield behind menu screens
  const cosmosOn = view === "menu" || view === "modes" || view === "settings" || view === "credits";
  useEffect(() => {
    const host = cosmosHost.current;
    if (!cosmosOn || !host) return;
    const field = new CosmosField(host, !!gameRef.current?.save.settings.reduceMotion);
    field.mount();
    return () => field.destroy();
  }, [cosmosOn, save?.settings.bg === "cosmos", save?.settings.reduceMotion]);
  useEffect(() => {
    if (view !== "splash") return;
    const advance = () => setView((v) => (v === "splash" ? "loading" : v));
    const t = window.setTimeout(advance, 1700);
    window.addEventListener("pointerdown", advance, { once: true });
    window.addEventListener("keydown", advance, { once: true });
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("pointerdown", advance);
      window.removeEventListener("keydown", advance);
    };
  }, [view]);
  useEffect(() => {
    document.documentElement.classList.toggle("reduce-motion", !!save?.settings.reduceMotion);
  }, [save?.settings.reduceMotion]);
  useEffect(() => {
    if (view !== "loading") return;
    let i = 0;
    const id = window.setInterval(() => setLoadTip(TIPS[++i % TIPS.length]), 2400);
    return () => window.clearInterval(id);
  }, [view]);
  viewRef.current = view;

  const pause = () => {
    const g = gameRef.current;
    if (!g) return;
    if (viewRef.current === "replay") {
      g.endReplay();
      setView("result");
    } else if (viewRef.current === "playing") {
      g.setPaused(true);
      setPauseSettings(false);
      setView("paused");
    } else if (viewRef.current === "paused") {
      g.setPaused(false);
      setView("playing");
    }
  };
  const pauseRef = useRef(pause);
  pauseRef.current = pause;

  useEffect(() => {
    let dead = false;
    let bannerId = 0;
    let game: Game;
    try {
      game = new Game(canvas.current!, {
        hud: setHud,
        banner: (b) => setBanner({ ...b, id: ++bannerId }),
        result: (r) => {
          setResult(r);
          setBanner(null);
          setView("result");
        },
        pause: () => pauseRef.current(),
        save: setSave,
      });
      gameRef.current = game;
      (window as unknown as { __sr: Game }).__sr = game;
      game
        .init((p, label) => !dead && setLoad({ p, label }))
        .then(() => {
          if (dead) return;
          setSave(structuredClone(game.save));
          setView("menu");
        })
        .catch((e: Error) => {
          if (dead) return;
          console.error(e);
          setError(e.message || String(e));
          setView("error");
        });
    } catch (e) {
      console.error(e);
      setError((e as Error).message);
      setView("error");
    }
    const onLost = () => {
      setError("The graphics context was lost (the device may be low on memory). Reload to continue; your progress is saved.");
      setView("error");
    };
    const el = canvas.current!;
    el.addEventListener("webglcontextlost", onLost);
    const unlock = () => gameRef.current?.audio.unlock();
    const onTouch = () => setTouch(true);
    const onResize = () => setPortrait(window.innerHeight > window.innerWidth);
    const noScroll = (e: TouchEvent) => {
      if (!(e.target as HTMLElement).closest?.(".scrollable, .sheet-body, .garage-info, .garage-list, input")) e.preventDefault();
    };
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    window.addEventListener("touchstart", onTouch, { passive: true });
    window.addEventListener("resize", onResize);
    document.addEventListener("touchmove", noScroll, { passive: false });
    return () => {
      dead = true;
      el.removeEventListener("webglcontextlost", onLost);
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
      window.removeEventListener("touchstart", onTouch);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("touchmove", noScroll);
      game?.dispose();
    };
  }, []);

  const game = gameRef.current!;
  const click = () => game.audio.ui();
  // podium headline for career races: "Position" row → 1ST/2ND/3RD medal
  const podium = (() => {
    if (!result?.success || result.mode !== "career") return "";
    const row = result.rows.find(([k]) => k === "Position");
    const n = row ? parseInt(row[1], 10) : 0;
    return ["1ST", "2ND", "3RD"][n - 1] ?? (n > 3 ? `${n}TH` : "");
  })();

  const goFullscreen = () => {
    if (!touch) return;
    const o = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
    document.documentElement
      .requestFullscreen?.()
      .then(() => o.lock?.("landscape"))
      .catch(() => {
        /* fullscreen / orientation lock are optional enhancements */
      });
  };

  const start = (mode: ModeId, mission = 0) => {
    click();
    goFullscreen();
    setBanner(null);
    setResult(null);
    setHud(null);
    game.start(mode, mission);
    (document.activeElement as HTMLElement | null)?.blur();
    setView("playing");
  };
  const toMenu = () => {
    click();
    game.toMenu();
    setView("menu");
  };
  const restart = () => {
    setBanner(null);
    setResult(null);
    setHud(null);
    game.restart();
    (document.activeElement as HTMLElement | null)?.blur();
    setView("playing");
  };
  const open = (v: View) => {
    click();
    if (v === "garage") game.toGarage();
    setView(v);
  };

  const inGame = view === "playing" || view === "paused" || view === "result" || view === "replay";
  const nextMission = save ? Math.min(save.career, MISSIONS.length - 1) : 0;
  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
        const so = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
        await so?.lock?.("landscape");
      } else {
        await document.exitFullscreen();
      }
    } catch {
      /* fullscreen or orientation lock unavailable — ignore */
    }
  };

  return (
    <div className="stage">
      <canvas ref={canvas} id="game-canvas" />

      {cosmosOn && save?.settings.bg === "cosmos" && (
        <div
          ref={cosmosHost}
          className="cosmos"
          aria-hidden="true"
          style={{ position: "absolute", inset: 0, zIndex: 1, pointerEvents: "none", overflow: "hidden" }}
        />
      )}

      {view === "splash" && (
        <div className="splash" data-testid="splash">
          <h1 className="logo">
            STREET<span>RUSH</span>
          </h1>
          <p className="tagline">OWN THE ROAD. RULE THE RACE.</p>
          <p className="tagline-ur">اپنی سڑک، اپنی ریس</p>
          <i className="sweep" />
          <b className="skip">TAP TO CONTINUE</b>
        </div>
      )}
      {view === "loading" && (
        <div className="loading">
          <h1 className="logo">
            STREET<span>RUSH</span>
          </h1>
          <p className="tagline">OWN THE ROAD. RULE THE RACE.</p>
          <div className="loadbar">
            <i style={{ width: `${load.p * 100}%` }} />
          </div>
          <div className="loadtext">
            <span>{load.label}</span>
            <b>{Math.round(load.p * 100)}%</b>
          </div>
          <p className="tip">{loadTip}</p>
        </div>
      )}

      {view === "error" && (
        <div className="loading">
          <h1 className="logo">
            STREET<span>RUSH</span>
          </h1>
          <p className="errtext">{error}</p>
          <button className="primary" onClick={() => location.reload()}>
            Reload
          </button>
        </div>
      )}

      {view === "menu" && save && (
        <div className="menu">
          <div className="menu-inner scrollable">
            <h1 className="logo">
              STREET<span>RUSH</span>
            </h1>
            <p className="tagline">OWN THE ROAD. RULE THE RACE.</p>
            <p className="tagline-ur">بارش والی رات · اپنی سڑک، اپنی ریس</p>
            <nav>
              <button className="primary" onClick={() => start("career", nextMission)}>
                Play
                <small>
                  Mission {nextMission + 1} · {MISSIONS[nextMission].name}
                </small>
              </button>
              <button onClick={() => open("garage")}>Garage</button>
              <button onClick={() => open("modes")}>Game Modes</button>
              <button onClick={() => open("settings")}>Settings</button>
              <button onClick={() => open("credits")}>Credits</button>
              <button onClick={() => (click(), void toggleFullscreen())} aria-label="Fullscreen">
                ⛶ Fullscreen
              </button>
            </nav>
            {redeemOpen ? (
              <div className="redeem">
                <input
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  onKeyDown={(e) => e.key === "Enter" && redeem()}
                  placeholder="ENTER CODE"
                  maxLength={24}
                  aria-label="Redeem code"
                />
                <button className="primary" onClick={redeem} disabled={redeeming || !code.trim()}>
                  {redeeming ? "…" : "GO"}
                </button>
              </div>
            ) : (
              <button className="redeem-toggle" onClick={() => (click(), setRedeemOpen(true))}>
                ◈ REDEEM CODE
              </button>
            )}
            {redeemMsg && <div className={"redeem-msg " + (redeemMsg.ok ? "ok" : "bad")}>{redeemMsg.text}</div>}
          </div>
          <div className="wallet">◈ {save.credits.toLocaleString()}</div>
        </div>
      )}

      {view === "modes" && save && <ModesPanel save={save} onBack={() => (click(), setView("menu"))} onStart={start} />}
      {view === "settings" && save && <SettingsPanel game={game} save={save} onBack={() => (click(), setView("menu"))} />}
      {view === "credits" && <Credits onBack={() => (click(), setView("menu"))} />}
      {view === "garage" && save && <Garage game={game} save={save} onBack={toMenu} />}

      {inGame && hud && view !== "replay" && <HudView hud={hud} game={game} banner={banner} onPause={pause} touch={touch} />}
      {view === "playing" && touch && <TouchControls game={game} />}

      {view === "paused" && save && !pauseSettings && (
        <div className="overlay">
          <div className="dialog">
            <h2>Paused</h2>
            <button className="primary" onClick={pause}>
              Resume
            </button>
            <button onClick={restart}>Restart</button>
            <button onClick={() => setPauseSettings(true)}>Settings</button>
            <button onClick={toMenu}>Quit to menu</button>
          </div>
        </div>
      )}
      {view === "paused" && save && pauseSettings && <SettingsPanel game={game} save={save} onBack={() => setPauseSettings(false)} />}

      {view === "result" && result && (
        <div className="overlay">
          <div className={"dialog result " + (result.success ? "win" : "lose")}>
            {result.success && <div className="finishflash">FINISH!</div>}
            {result.success && (
              <div className="confetti" aria-hidden>
                {Array.from({ length: 14 }, (_, i) => (
                  <i key={i} style={{ left: `${5 + i * 6.7}%`, animationDelay: `${(i % 7) * 0.14}s` }} />
                ))}
              </div>
            )}
            <h2>{result.title}</h2>
            {podium && (
              <div className={"podium" + (podium === "1ST" ? " first" : "")} data-testid="podium">
                {podium}
              </div>
            )}
            {result.record && <div className="record">★ NEW RECORD</div>}
            <dl>
              {result.rows.map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
              <div>
                <dt>Credits earned</dt>
                <dd>◈ {result.credits.toLocaleString()}</dd>
              </div>
            </dl>
            {result.mode === "career" && result.success && result.mission < MISSIONS.length - 1 && (
              <button className="primary" onClick={() => start("career", result.mission + 1)}>
                Next mission
              </button>
            )}
            <button className={result.success && result.mode === "career" ? "" : "primary"} onClick={restart}>
              {result.success ? "Race again" : "Retry"}
            </button>
            <button
              onClick={() => {
                click();
                if (gameRef.current?.startReplay()) setView("replay");
              }}
            >
              ▶ Cinematic replay
            </button>
            <button onClick={toMenu}>Main menu</button>
          </div>
        </div>
      )}

      {view === "replay" && (
        <div className="replay-chip" data-testid="replay">
          <span>REPLAY — CINEMATIC</span>
          <button
            onClick={() => {
              click();
              gameRef.current?.endReplay();
              setView("result");
            }}
          >
            EXIT
          </button>
        </div>
      )}

      {touch && portrait && !ignorePortrait && view !== "loading" && (
        <div className="rotate">
          <div className="phone" />
          <p>Rotate your device for the full racing view</p>
          <button onClick={() => setIgnorePortrait(true)}>Play in portrait anyway</button>
        </div>
      )}
    </div>
  );
}
