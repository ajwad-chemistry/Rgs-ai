/**
 * User soundtrack deck — streams the owner's own song files from their public
 * Dropbox share links (created via the Dropbox connector, 2027-01-01).
 *
 * Nothing is vendored into the bundle: a single <audio> element pulls the AAC
 * audio track out of each mp4 stream on demand, so the app payload stays
 * unchanged and the playlist works on phones. The procedural synth in
 * audio.ts remains available as a settings choice and as the automatic
 * fallback if every track fails to decode.
 */
export interface MusicTrack {
  id: string;
  title: string;
  url: string;
}

const U = (key: string, name: string, rlkey: string) =>
  `https://www.dropbox.com/scl/fi/${key}/${name}?rlkey=${rlkey}&dl=1`;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Turns the owner's recording filename into a human title: "VID_20261004_080524_146.mp4" → "4 Oct · 8:05 AM". */
export function trackTitle(file: string): string {
  const m = /^VID_(\d{4})(\d{2})(\d{2})_(\d{2})(\d{2})/.exec(file);
  if (!m) return file.replace(/\.mp4$/i, "").replace(/_/g, " ");
  const day = parseInt(m[3], 10);
  const mon = MONTHS[Math.min(11, Math.max(0, parseInt(m[2], 10) - 1))];
  let hh = parseInt(m[4], 10);
  const mm = m[5];
  const ampm = hh < 12 ? "AM" : "PM";
  hh = hh % 12 || 12;
  return `${day} ${mon} · ${hh}:${mm} ${ampm}`;
}

const T = (n: number, key: string, file: string, rlkey: string): MusicTrack => ({
  id: file.replace(/\.mp4$/i, "").toLowerCase(),
  title: `${String(n).padStart(2, "0")} — ${trackTitle(file)}`,
  url: U(key, file, rlkey),
});

/** The owner's 23 songs, oldest recording first. */
export const MUSIC_TRACKS: MusicTrack[] = [
  T(1, "ic6ll58pw8xu9vphok3so", "VID_20261004_080524_146.mp4", "9sedebqe0816cm9vvhtdmict4"),
  T(2, "qf9947i4qhoynfzy395ye", "VID_20261004_232526_834.mp4", "ktoz48cywlz0blezam3w7w05r"),
  T(3, "rsva5kc4exi8smhhk6omp", "VID_20261020_141047_062.mp4", "tu58784ewderxkxnz97xbsgfr"),
  T(4, "ilkgofvivc9l6uixkdyzo", "VID_20261020_141601_797.mp4", "ii1jkncj6l88m9atu2psijjnd"),
  T(5, "ncp640rb1pofikyac1p1d", "VID_20261020_143442_167.mp4", "n8q19vlr2j5mm6olycqcwmy9t"),
  T(6, "nvducaffyz9t3qe84j4z6", "VID_20261020_143655_951.mp4", "fssrjxwnvxywrsnriq1kncksn"),
  T(7, "cq92p1opsukw7see7cuu1", "VID_20261020_145105_822.mp4", "fhvyn5ddl66j6ar9nbg432iyb"),
  T(8, "hnvt5i66o71ss649m8qkl", "VID_20261117_221820_770.mp4", "yc4yemjam0pejhvo9d7ll4l7y"),
  T(9, "axbytcind0b1rra6onylx", "VID_20261124_221025_763.mp4", "nvtrqypri17886uzw2sgb5w1k"),
  T(10, "agpw0k665caqunmed7t2i", "VID_20270101_132050_460.mp4", "c74dji869r1iisi7bhm1kga5z"),
  T(11, "u9h3eqcctjsku7m2r1v6r", "VID_20270101_132101_340.mp4", "me9aaenrmyfkfdu6u6soa0ntk"),
  T(12, "tab8ic1te91sqon62sz5o", "VID_20270101_132301_179.mp4", "cypsr77y7f68u8qkf1vtdagte"),
  T(13, "rgvi9gysiq8k0v8ja8kt5", "VID_20270101_132357_786.mp4", "cn19xh0xyxdeyjbwn510ckepb"),
  T(14, "933p2o2mpvxn6v0nn4nru", "VID_20270101_132428_272.mp4", "z23m6913o6xb0uccv6riu7ha4"),
  T(15, "ebyv03ius2436rzxqfole", "VID_20270101_132447_880.mp4", "1ykorsg88tvyhgx0gjqrx031w"),
  T(16, "2a1yau6dqi14vsxlm6ris", "VID_20270101_132501_277.mp4", "40e1ejvaqzawt52luanjdtm9m"),
  T(17, "i649x2b91l75pbvwg8w9q", "VID_20270101_132513_348.mp4", "okle5r93c436slf5yud4541iv"),
  T(18, "lt1pz5277fqqwzyewbuzx", "VID_20270101_132530_422.mp4", "9kpts5obhi3lt7jb20dcnsjm8"),
  T(19, "vu4cd15ihuvxp7hxv9pn9", "VID_20270101_132712_234.mp4", "7s07715b7grdr927fy5ly2p18"),
  T(20, "bsqnt3kkfn5tw8mklb2o8", "VID_20270101_133026_745.mp4", "7czcd168ns5mcx7r87cptqomt"),
  T(21, "7it2r0rvmujjfsi6kzm2c", "VID_20270101_133041_510.mp4", "8ehujgrig3a5caewxyv60sjea"),
  T(22, "w0exvxodqxm9qmpqpycli", "VID_20270101_133100_206.mp4", "mgc5ao55p6ouazswqv5fa6dvn"),
  T(23, "bjhiki1pzpem44ijk7fqu", "VID_20270101_133111_702.mp4", "hecjf34rsk2vur81d6pl7t1gp"),
];

export type MusicScene = "off" | "menu" | "race";

/**
 * Streams the user's songs as one continuous playlist with volume ducking
 * (race scenes play quieter so engine SFX stay clear), auto-advance on track
 * end, skip-on-error, and a gesture unlock for phone autoplay policies.
 */
const HIDDEN_KEY = "street-rush-music-hidden";

export class MusicDeck {
  private el: HTMLAudioElement | null = null;
  private idx = 0;
  private wanted = false;
  private scene: MusicScene = "off";
  private volume = 0.45;
  private skips = 0;
  private failedAll = false;
  private gestureArmed = false;
  /** Track ids removed by the listener (persisted locally, restored never without clearing storage). */
  private hidden = new Set<string>();

  constructor() {
    try {
      if (typeof localStorage !== "undefined") {
        const raw = localStorage.getItem(HIDDEN_KEY);
        if (raw) for (const id of JSON.parse(raw) as unknown[]) if (typeof id === "string") this.hidden.add(id);
      }
    } catch {
      /* storage unavailable — full playlist */
    }
  }

  /** True once every track refused to load — caller should fall back to synth. */
  get exhausted() {
    return this.failedAll;
  }

  /** Number of tracks still in the user's playlist (not trashed). */
  get availableCount() {
    return MUSIC_TRACKS.length - this.hidden.size;
  }

  /** Id of the currently selected track. */
  get currentId() {
    return MUSIC_TRACKS[this.idx]?.id ?? "";
  }

  /** Full playlist for the settings screen, with trash state. */
  listTracks(): Array<MusicTrack & { excluded: boolean; current: boolean }> {
    return MUSIC_TRACKS.map((t, i) => ({ ...t, excluded: this.hidden.has(t.id), current: i === this.idx }));
  }

  /** User picked a song: jump straight to it. */
  selectTrack(id: string): boolean {
    const i = MUSIC_TRACKS.findIndex((t) => t.id === id);
    if (i < 0 || this.hidden.has(id)) return false;
    this.idx = i;
    if (this.wanted && this.el) {
      this.load(i);
      void this.tryPlay();
    }
    return true;
  }

  /** Trash a track: persisted locally, skipped forever. */
  excludeTrack(id: string) {
    this.hidden.add(id);
    try {
      localStorage.setItem(HIDDEN_KEY, JSON.stringify([...this.hidden]));
    } catch {
      /* storage unavailable — session-only */
    }
    if (this.currentId === id) this.skip(1);
  }

  /** Title of the current playlist entry (stable even while stopped). */
  get title() {
    return MUSIC_TRACKS[this.idx]?.title ?? "";
  }

  get trackCount() {
    return MUSIC_TRACKS.length;
  }

  get isEnabled() {
    return this.wanted && this.scene !== "off";
  }

  setVolume(v: number) {
    this.volume = Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0.45));
    if (this.el) this.el.volume = this.effectiveVolume();
  }

  setScene(scene: MusicScene) {
    this.scene = scene;
    if (this.el) {
      this.el.volume = this.effectiveVolume();
      if (scene === "off") this.el.pause();
    }
  }

  /** Begin streaming when the current scene wants music. */
  start() {
    this.wanted = this.scene !== "off" && this.availableCount > 0;
    if (!this.wanted || this.failedAll) return;
    this.ensureEl();
    if (!this.el) return; // headless / unsupported env — intent recorded, no crash
    if (!this.el.src) this.load(this.idx);
    this.el.volume = this.effectiveVolume();
    void this.tryPlay();
  }

  stop() {
    this.wanted = false;
    this.el?.pause();
  }

  /** Skip forward/backward, landing on the next non-trashed track. */
  skip(dir = 1) {
    this.idx = this.nextIndex(this.idx, dir);
    if (!this.wanted || !this.el) return;
    this.load(this.idx);
    void this.tryPlay();
  }

  /** Walks the ring from `from` in `dir` until a non-hidden track is found. */
  private nextIndex(from: number, dir: number): number {
    const n = MUSIC_TRACKS.length;
    let i = from;
    for (let k = 0; k < n; k++) {
      i = (i + dir + n) % n;
      if (!this.hidden.has(MUSIC_TRACKS[i].id)) return i;
    }
    return from; // every other track trashed — stay put
  }

  /** Must be called from a user gesture (phone autoplay policies). */
  unlock() {
    if (!this.wanted || !this.el) return;
    void this.tryPlay();
  }

  dispose() {
    this.wanted = false;
    if (this.el) {
      this.el.pause();
      this.el.removeAttribute("src");
      this.el = null;
    }
    if (this.gestureArmed && typeof document !== "undefined") {
      document.removeEventListener("pointerdown", this.onGesture);
      document.removeEventListener("keydown", this.onGesture);
      this.gestureArmed = false;
    }
  }

  private effectiveVolume() {
    // menu plays the full mix; race ducks so engine SFX stay readable
    const duck = this.scene === "race" ? 0.42 : 0.85;
    return Math.max(0, Math.min(1, this.volume * duck));
  }

  private ensureEl() {
    if (this.el || typeof document === "undefined") return;
    const el = new Audio();
    el.preload = "auto";
    el.addEventListener("ended", () => this.skip(1));
    el.addEventListener("error", () => this.onError());
    this.el = el;
    // Phones only allow playback inside a user gesture — arm a one-shot unlock.
    document.addEventListener("pointerdown", this.onGesture);
    document.addEventListener("keydown", this.onGesture);
    this.gestureArmed = true;
  }

  private onGesture = () => {
    if (this.wanted) void this.tryPlay();
  };

  private load(i: number) {
    if (!this.el) return;
    this.el.src = MUSIC_TRACKS[i].url;
    this.el.load();
  }

  private async tryPlay() {
    if (!this.el || !this.wanted || this.scene === "off") return;
    try {
      await this.el.play();
      this.skips = 0;
      if (this.gestureArmed) {
        document.removeEventListener("pointerdown", this.onGesture);
        document.removeEventListener("keydown", this.onGesture);
        this.gestureArmed = false;
      }
    } catch {
      // autoplay refused before a gesture, or network hiccup — gesture
      // handler / next scene change will retry; error handler skips dead URLs
    }
  }

  private onError() {
    if (!this.wanted) return;
    this.skips++;
    if (this.skips >= MUSIC_TRACKS.length) {
      // nothing playable — hand control back to the synth
      this.failedAll = true;
      this.wanted = false;
      this.el?.pause();
      return;
    }
    this.skip(1);
  }
}
