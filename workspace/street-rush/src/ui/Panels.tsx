import { useState, type ReactNode } from "react";
import { CARS, MISSIONS, MODES, PAINTS, type ModeId } from "../game/config";
import { isPersistent, type SaveData, type Settings } from "../game/save";
import { fmtTime } from "../game/session";
import { UPGRADE_IDS, UPGRADE_META, MAX_LEVEL, computeStats, emptyLevels, resetRefund, sanitizeLevels, statBars, upgradeCost, upgradeDelta, type UpgradeId } from "../game/upgrades";
import { driverLevel } from "../game/economy";
import { GLB_CARS } from "../game/glbCatalog";
import type { Game } from "../game/game";

export function Sheet({ title, onBack, children }: { title: string; onBack: () => void; children: ReactNode }) {
  return (
    <div className="sheet">
      <div className="sheet-head">
        <button className="back" onClick={onBack}>
          ‹ Back
        </button>
        <h2>{title}</h2>
      </div>
      <div className="sheet-body">{children}</div>
    </div>
  );
}

export function ModesPanel({ save, onBack, onStart }: { save: SaveData; onBack: () => void; onStart: (m: ModeId, mission?: number) => void }) {
  const [career, setCareer] = useState(false);
  const record: Record<ModeId, string> = {
    career: `${save.career}/${MISSIONS.length} missions cleared`,
    endless: save.best.endless ? `Best ${save.best.endless.toLocaleString()} · ${(save.best.endlessDistance / 1000).toFixed(1)} km` : "No record yet",
    timetrial: save.best.timetrial ? `Best lap ${fmtTime(save.best.timetrial)}` : "No record yet",
    traffic: save.best.traffic ? `Best ${save.best.traffic.toLocaleString()}` : "No record yet",
    drift: save.best.drift ? `Best ${save.best.drift.toLocaleString()}` : "No record yet",
  };
  if (career)
    return (
      <Sheet title="Career" onBack={() => setCareer(false)}>
        <div className="missions">
          {MISSIONS.map((m, i) => {
            const locked = i > save.career;
            return (
              <button key={m.name} className={"mission" + (locked ? " locked" : "") + (i < save.career ? " done" : "")} disabled={locked} onClick={() => onStart("career", i)}>
                <span className="num">{String(i + 1).padStart(2, "0")}</span>
                <span className="body">
                  <b>{m.name}</b>
                  <small>{m.brief}</small>
                </span>
                <span className="meta">{locked ? "LOCKED" : i < save.career ? "✓ CLEARED" : `◈ ${m.reward.toLocaleString()}`}</span>
              </button>
            );
          })}
        </div>
      </Sheet>
    );
  return (
    <Sheet title="Game Modes" onBack={onBack}>
      <div className="modes">
        {MODES.map((m, i) => (
          <button key={m.id} className="mode" onClick={() => (m.id === "career" ? setCareer(true) : onStart(m.id))}>
            <span className="num">0{i + 1}</span>
            <b>{m.name}</b>
            <small>{m.blurb}</small>
            <em>{record[m.id]}</em>
          </button>
        ))}
      </div>
    </Sheet>
  );
}

export function Garage({ game, save, onBack }: { game: Game; save: SaveData; onBack: () => void }) {
  const [sel, setSel] = useState(save.car);
  const [tab, setTab] = useState<"showroom" | "tuning" | "models">("showroom");
  const [preview, setPreview] = useState<UpgradeId | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [pulse, setPulse] = useState<UpgradeId | null>(null);
  const [toast, setToast] = useState("");
  const car = CARS.find((c) => c.id === sel)!;
  const owned = save.unlocked.includes(sel);
  const levels = sanitizeLevels(save.upgrades[sel] ?? emptyLevels());
  const stats = computeStats(car, levels);
  const previewStats = preview ? computeStats(car, { ...levels, [preview]: Math.min(MAX_LEVEL, levels[preview] + 1) }) : null;
  const bars = statBars(stats);
  const previewBars = previewStats ? statBars(previewStats) : null;
  const driver = driverLevel(save.xp);
  const refund = resetRefund(levels);

  const flash = (text: string) => {
    setToast(text);
    window.setTimeout(() => setToast((t) => (t === text ? "" : t)), 2000);
  };
  const pick = (id: string) => {
    setSel(id);
    setPreview(null);
    setConfirmReset(false);
    game.audio.ui();
    if (save.unlocked.includes(id)) game.selectCar(id);
    else game.previewCar(id);
  };
  const install = (id: UpgradeId) => {
    if (!owned) return;
    const next = levels[id] + 1;
    if (game.upgradeCar(sel, id)) {
      setPulse(id);
      window.setTimeout(() => setPulse((p) => (p === id ? null : p)), 450);
      flash(`${UPGRADE_META[id].label.toUpperCase()} LV ${next} INSTALLED`);
    }
  };
  const reset = () => {
    if (!owned || refund <= 0) return;
    if (!confirmReset) return setConfirmReset(true);
    setConfirmReset(false);
    const gained = game.resetUpgrades(sel);
    if (gained > 0) flash(`TUNING RESET · +◈ ${gained.toLocaleString()}`);
  };

  return (
    <div className="garage">
      <div className="garage-head">
        <button className="back" onClick={onBack}>
          ‹ Back
        </button>
        <h2>Garage</h2>
        <div className="credits">◈ {save.credits.toLocaleString()}</div>
      </div>
      <div className="garage-tabs">
        <button className={tab === "showroom" ? "on" : ""} onClick={() => { setTab("showroom"); game.audio.ui(); }}>Showroom</button>
        <button className={tab === "tuning" ? "on" : ""} onClick={() => { setTab("tuning"); game.audio.ui(); }}>Tuning</button>
        <button className={tab === "models" ? "on" : ""} onClick={() => { setTab("models"); game.audio.ui(); }}>Models</button>
      </div>
      {toast && <div className="tuning-toast">{toast}</div>}
      {tab === "showroom" ? (
        <div className="garage-info">
          <h3>{car.name}</h3>
          <p>{car.tagline}</p>
          {bars.map((b, i) => (
            <div className="stat" key={b.key}>
              <span>{b.label}</span>
              <div>
                <i style={{ width: `${Math.min(1, b.value / b.max) * 100}%` }} />
              </div>
              <em>{previewBars && previewBars[i].value > b.value ? `+${Math.round(((previewBars[i].value - b.value) / b.max) * 100)}%` : ""}</em>
            </div>
          ))}
          <p className="spec">{Math.round(stats.topSpeed * 3.6)} km/h · {stats.nitro.toFixed(1)}s nitro</p>
          {owned ? (
            <div className="paints">
              {PAINTS.map((p) => (
                <button key={p} aria-label={"Paint " + p} style={{ background: p }} className={(save.paints[sel] || car.color) === p ? "on" : ""} onClick={() => game.setPaint(sel, p)} />
              ))}
            </div>
          ) : (
            <button className="buy" disabled={save.credits < car.price} onClick={() => game.buyCar(sel)}>
              {save.credits < car.price ? `Need ◈ ${car.price.toLocaleString()}` : `Unlock · ◈ ${car.price.toLocaleString()}`}
            </button>
          )}
        </div>
      ) : tab === "models" ? (
        <div className="models scrollable">
          <p className="models-note">
            External .glb bodies ride over the procedural car. Licensed models ship with the game; the rest stream
            straight from their source repos and fall back automatically if unreachable.
          </p>
          {GLB_CARS.map((m) => {
            const active = save.glb === m.id;
            const state = active ? game.glbStatus : game.glbStatuses[m.id] ?? "off";
            return (
              <div key={m.id} className={"model-row" + (active ? " active" : "")}>
                <div className="model-main">
                  <b>{m.name}</b>
                  <span className={"lic " + (/CC0|CC-BY|MIT/.test(m.license) ? "ok" : "raw")}>{m.license}</span>
                  {m.size && <span className="msize">{m.size}</span>}
                </div>
                {m.note && <p className="mnote">{m.note}</p>}
                <div className="model-actions">
                  <button
                    className={"primary small" + (active ? " on" : "")}
                    onClick={() => (active ? game.selectGlb(undefined) : game.selectGlb(m.id))}
                  >
                    {active ? (game.glbStatus === "loading" ? "Loading…" : game.glbStatus === "failed" ? "Failed — tap to retry" : "Active · tap to remove") : state === "failed" ? "Retry" : "Use this model"}
                  </button>
                  {active && game.glbStatus === "ready" && (
                    <div className="paints">
                      {PAINTS.map((px) => (
                        <button key={px} aria-label={"Paint " + px} style={{ background: px }} className={(save.glbPaints?.[m.id] || "#cfd4dd") === px ? "on" : ""} onClick={() => game.setGlbPaint(px)} />
                      ))}
                    </div>
                  )}
                </div>
                <p className="mcredit">{m.credit}</p>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="tuning scrollable">
          <div className="driver">
            <b>DRIVER LV {driver.level}</b>
            <span>{driver.into.toLocaleString()} / {driver.need.toLocaleString()} XP</span>
            <div className="bar"><i style={{ width: `${driver.progress * 100}%` }} /></div>
          </div>
          <div className="tuning-stats">
            {bars.map((b, i) => {
              const delta = previewBars ? Math.max(0, previewBars[i].value - b.value) : 0;
              return (
                <div className="stat" key={b.key}>
                  <span>{b.label}</span>
                  <div>
                    <i style={{ width: `${Math.min(1, b.value / b.max) * 100}%` }} />
                    {delta > 0 && <b className="preview" style={{ left: `${Math.min(100, (b.value / b.max) * 100)}%`, width: `${Math.min(100 - (b.value / b.max) * 100, (delta / b.max) * 100)}%` }} />}
                  </div>
                  <em>{b.text}</em>
                </div>
              );
            })}
          </div>
          <div className="upgrades">
            {UPGRADE_IDS.map((id) => {
              const lv = levels[id];
              const maxed = lv >= MAX_LEVEL;
              const cost = upgradeCost(id, lv + 1);
              const affordable = save.credits >= cost;
              return (
                <div
                  key={id}
                  className={"upg" + (pulse === id ? " pulse" : "")}
                  onMouseEnter={() => setPreview(id)}
                  onMouseLeave={() => setPreview((p) => (p === id ? null : p))}
                  onFocus={() => setPreview(id)}
                  onBlur={() => setPreview((p) => (p === id ? null : p))}
                >
                  <div className="upg-head"><b>{UPGRADE_META[id].label}</b><span>Lv {lv}/{MAX_LEVEL}</span></div>
                  <small>{UPGRADE_META[id].blurb}</small>
                  <div className="pips">{Array.from({ length: MAX_LEVEL }, (_, i) => <i key={i} className={i < lv ? "on" : ""} />)}</div>
                  {!maxed && <div className="upg-delta">{upgradeDelta(car, levels, id).slice(0, 3).map((d) => <span key={d.label}>{d.label} {d.amount}</span>)}</div>}
                  <button className="upg-buy" disabled={!owned || maxed || !affordable} onClick={() => install(id)}>
                    {maxed ? "MAXED" : !owned ? "LOCKED" : !affordable ? `NEED ◈ ${cost.toLocaleString()}` : `Install · ◈ ${cost.toLocaleString()}`}
                  </button>
                </div>
              );
            })}
          </div>
          <button className="upg-reset" disabled={!owned || refund <= 0} onClick={reset}>
            {confirmReset ? `Tap again to reset (+◈ ${refund.toLocaleString()})` : `Reset Tuning (+◈ ${refund.toLocaleString()})`}
          </button>
          {(save.tx ?? []).length > 0 && (
            <div className="txlist">
              <b>RECENT TRANSACTIONS</b>
              {(save.tx ?? []).slice(0, 6).map((t, i) => (
                <div key={i}>
                  <span>{t.label}</span>
                  <em className={t.amount >= 0 ? "plus" : ""}>{t.amount >= 0 ? "+" : "−"}{Math.abs(t.amount).toLocaleString()} ◈</em>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      <div className="garage-list">
        {CARS.map((c) => (
          <button key={c.id} className={c.id === sel ? "on" : ""} onClick={() => pick(c.id)}>
            <b>{c.name}</b>
            <small>{save.car === c.id ? "SELECTED" : save.unlocked.includes(c.id) ? "OWNED" : `◈ ${c.price.toLocaleString()}`}</small>
          </button>
        ))}
      </div>
    </div>
  );
}

export function SettingsPanel({ game, save, onBack }: { game: Game; save: SaveData; onBack: () => void }) {
  const s = save.settings;
  const set = (patch: Partial<Settings>) => game.applySettings({ ...s, ...patch });
  const [confirm, setConfirm] = useState(false);
  const [songs, setSongs] = useState(() => game.music.listTracks());
  const refreshSongs = () => setSongs(game.music.listTracks());
  const Seg = <T extends string | number>({ value, options, onPick }: { value: T; options: [T, string][]; onPick: (v: T) => void }) => (
    <div className="seg">
      {options.map(([v, l]) => (
        <button key={String(v)} className={v === value ? "on" : ""} onClick={() => { game.audio.ui(); onPick(v); }}>
          {l}
        </button>
      ))}
    </div>
  );
  return (
    <Sheet title="Settings" onBack={onBack}>
      <div className="settings">
        <label>Graphics <small>Ultra — maximum detail on every device</small></label>
        <div className="seg">
          <button className="on" disabled>
            ULTRA · MAX
          </button>
        </div>
        <label>Time &amp; weather <small>career missions use their own</small></label>
        {Seg({ value: s.weather, options: [["dynamic", "Dynamic"], ["monsoon", "Monsoon"], ["day", "Day"], ["sunset", "Sunset"], ["night", "Night"], ["rain", "Rain"]], onPick: (weather) => set({ weather }) })}
        <label>Camera</label>
        {Seg({ value: s.camera, options: [[0, "Chase"], [1, "Hood"], [2, "Cockpit"], [3, "Cinematic"]], onPick: (camera) => set({ camera }) })}
        <label>Steering response</label>
        {Seg({ value: s.sensitivity, options: [[0.7, "Relaxed"], [1, "Normal"], [1.45, "Sharp"]], onPick: (sensitivity) => set({ sensitivity }) })}
        <label>Steering deadzone <small>prevents accidental steering</small></label>
        {Seg({ value: s.deadzone, options: [[0, "None"], [0.02, "Low"], [0.05, "Medium"], [0.1, "High"]], onPick: (deadzone) => set({ deadzone }) })}
        <label>Reduce motion <small>calmer shake, streaks &amp; menu animation</small></label>
        {Seg({ value: s.reduceMotion ? 1 : 0, options: [[0, "Off"], [1, "On"]], onPick: (v) => set({ reduceMotion: v === 1 }) })}
        <label>Menu backdrop <small>cosmic starfield or neon city</small></label>
        {Seg({ value: s.bg, options: [["cosmos", "Cosmos"], ["city", "City"]], onPick: (bg) => set({ bg }) })}
        <label>Master volume</label>
        <input type="range" min={0} max={1} step={0.05} value={s.volume} onChange={(e) => set({ volume: +e.target.value })} />
        <label>Music <small>original in-game soundtrack</small></label>
        <input type="range" min={0} max={1} step={0.05} value={s.music ?? 0.45} onChange={(e) => set({ music: +e.target.value })} />
        <label>Music source <small>{s.musicSrc === "dropbox" ? "your streamed songs" : "procedural synth"}</small></label>
        {Seg({ value: s.musicSrc, options: [["dropbox", "My songs"], ["synth", "Synth"]], onPick: (musicSrc) => set({ musicSrc }) })}
        <small className="nowplaying">NOW PLAYING — {s.musicSrc === "dropbox" ? game.music.title : "SYNTH TRACKS"}</small>
        {s.musicSrc === "dropbox" && (
          <div className="songlist">
            {songs.map((t) =>
              t.excluded ? null : (
                <div key={t.id} className={"songrow" + (t.current ? " current" : "")}>
                  <button
                    className="songname"
                    onClick={() => {
                      game.audio.ui();
                      if (s.musicSrc !== "dropbox") set({ musicSrc: "dropbox" });
                      game.music.selectTrack(t.id);
                      refreshSongs();
                    }}
                  >
                    {t.current ? "▶ " : ""}
                    {t.title}
                  </button>
                  <button
                    className="songtrash"
                    aria-label={`Remove ${t.title}`}
                    onClick={() => {
                      game.music.excludeTrack(t.id);
                      refreshSongs();
                    }}
                  >
                    ✕
                  </button>
                </div>
              ),
            )}
          </div>
        )}
        <label>Ambience</label>
        <input type="range" min={0} max={1} step={0.05} value={s.ambience} onChange={(e) => set({ ambience: +e.target.value })} />
        <label>Sound</label>
        {Seg({ value: s.muted ? 1 : 0, options: [[0, "On"], [1, "Muted"]], onPick: (m) => set({ muted: m === 1 }) })}
        <label>Progress <small>{isPersistent() ? "saved on this device" : "storage blocked: session only"}</small></label>
        <div className="seg">
          <button
            onClick={() => {
              if (!confirm) return setConfirm(true);
              game.resetProgress();
              setConfirm(false);
            }}
          >
            {confirm ? "Tap again to erase everything" : "Reset progress"}
          </button>
        </div>
      </div>
    </Sheet>
  );
}

export function Credits({ onBack }: { onBack: () => void }) {
  return (
    <Sheet title="Credits" onBack={onBack}>
      <div className="prose-credits">
        <h3>STREET RUSH</h3>
        <p>Own the road. Rule the race.</p>
        <p>An independent arcade racer. All vehicles, city geometry, textures, brands and sounds are original and generated by code at runtime.</p>
        <p>
          Rendering: <b>Babylon.js</b> (Apache 2.0) · Interface: <b>React</b> (MIT) · Audio: <b>Web Audio API</b>
        </p>
        <p>Vehicle handling, traffic AI and world generation are custom-built for this game.</p>
      </div>
    </Sheet>
  );
}
