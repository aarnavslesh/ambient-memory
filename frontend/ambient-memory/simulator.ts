import type {
  Appearance,
  AppearanceQuery,
  Backend,
  Detection,
  DetectionQuery,
  Health,
  Stats,
  Zone,
} from "./types";

/* ────────────────────────────────────────────────────────────────────────
   SimulatedBackend — a faithful stand-in for the FastAPI detector backend.
   Used automatically when 127.0.0.1:8000 is unreachable, so the UI can be
   explored (and verified) with live-feeling data. Clearly labelled in-app.
   ──────────────────────────────────────────────────────────────────────── */

const pad = (n: number) => String(n).padStart(2, "0");
const apiTime = (d: Date): string =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(
    d.getMinutes(),
  )}:${pad(d.getSeconds())}`;

/** Small deterministic PRNG so the "room" is stable between reloads. */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a += 0x6d2b79f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface ObjectSpec {
  label: string;
  zones: string[];
  conf: [number, number];
}

const OBJECT_SPECS: ObjectSpec[] = [
  { label: "person", zones: ["door", "my desk", "couch", "window"], conf: [0.82, 0.97] },
  { label: "phone", zones: ["my desk", "couch"], conf: [0.78, 0.95] },
  { label: "keys", zones: ["door", "my desk"], conf: [0.7, 0.92] },
  { label: "charger", zones: ["my desk"], conf: [0.75, 0.94] },
  { label: "vape", zones: ["my desk", "couch"], conf: [0.72, 0.93] },
  { label: "bottle", zones: ["my desk", "shelf"], conf: [0.74, 0.95] },
  { label: "cup", zones: ["my desk"], conf: [0.8, 0.96] },
  { label: "laptop", zones: ["my desk"], conf: [0.85, 0.97] },
  { label: "headphones", zones: ["my desk", "couch"], conf: [0.76, 0.94] },
  { label: "book", zones: ["shelf", "couch"], conf: [0.7, 0.9] },
  { label: "glasses", zones: ["my desk"], conf: [0.68, 0.9] },
  { label: "snack", zones: ["my desk", "shelf"], conf: [0.7, 0.92] },
];

const DEFAULT_ZONES: Zone[] = [
  { name: "my desk", x: 170, y: 300, w: 210, h: 140 },
  { name: "window", x: 470, y: 40, w: 150, h: 210 },
  { name: "shelf", x: 20, y: 40, w: 180, h: 160 },
  { name: "door", x: 20, y: 260, w: 110, h: 190 },
  { name: "couch", x: 400, y: 300, w: 220, h: 140 },
];

const MAX_RECORDS = 4000;

export class Simulator {
  private rng: () => number;
  private zoneList: Zone[];
  private records: Detection[] = []; // newest first
  private history: Appearance[] = []; // closed appearances, newest first
  private active = new Map<string, { zone: string }>();
  private activeRows = new Map<string, Appearance>();
  private seq = 0;
  private lastEmit = 0;
  private started = false;

  constructor(seed = 20260810) {
    this.rng = mulberry32(seed);
    this.zoneList = DEFAULT_ZONES.map((z) => ({ ...z }));
  }

  /* ── internals ── */

  private pick<T>(arr: T[]): T {
    return arr[Math.floor(this.rng() * arr.length)];
  }

  private int(min: number, max: number): number {
    return min + Math.floor(this.rng() * (max - min + 1));
  }

  private chance(p: number): boolean {
    return this.rng() < p;
  }

  private confidence(spec: ObjectSpec): number {
    const [lo, hi] = spec.conf;
    return Math.round((lo + this.rng() * (hi - lo)) * 100) / 100;
  }

  private specOf(label: string): ObjectSpec {
    return OBJECT_SPECS.find((s) => s.label === label) ?? OBJECT_SPECS[0];
  }

  private ensure() {
    if (!this.started) {
      this.started = true;
      this.seedHistory();
    }
  }

  /** Build ~3.5 hours of believable history in one go. */
  private seedHistory() {
    const end = Date.now();
    const start = end - this.int(2.5, 4.5) * 3_600_000;
    const events: { spec: ObjectSpec; from: number; to: number; zones: string[] }[] = [];

    const pushEvent = (spec: ObjectSpec, from: number, to: number) => {
      const multi = spec.zones.length > 1 && this.chance(0.45) ? 2 : 1;
      const zones = multi === 2 ? [spec.zones[0], spec.zones[1]] : [spec.zones[0]];
      events.push({ spec, from, to, zones });
    };

    // The person wanders in and out all day.
    let t = start;
    while (t < end - 90_000) {
      const gap = this.int(8, 22) * 60_000;
      const dur = this.int(30, 240) * 1000;
      const from = t + gap;
      if (from + dur > end - 60_000) break;
      pushEvent(OBJECT_SPECS[0], from, from + dur);
      t = from + dur;
    }

    // Everything else shows up 1–3 times, for a few minutes at a time.
    for (const spec of OBJECT_SPECS.slice(1)) {
      const n = this.int(1, 3);
      for (let i = 0; i < n; i++) {
        const dur = this.int(90, 900) * 1000;
        const from = this.int(start, Math.max(start, end - dur));
        pushEvent(spec, from, from + dur);
      }
    }

    events.sort((a, b) => a.from - b.from);

    for (const ev of events) {
      const step = this.int(900, 1900);
      const zoneSwitch = Math.max(1, Math.floor((ev.to - ev.from) / 2));
      let ts = ev.from;
      let zoneIdx = 0;
      let seen = 0;
      let confSum = 0;
      while (ts <= ev.to) {
        if (seen > 0 && seen % zoneSwitch === 0 && ev.zones.length > 1) {
          zoneIdx = (zoneIdx + 1) % ev.zones.length;
        }
        const c = this.confidence(ev.spec);
        this.records.push({
          id: `sim-${this.seq++}`,
          label: ev.spec.label,
          confidence: c,
          timestamp: apiTime(new Date(ts)),
          zone: ev.zones[zoneIdx],
        });
        confSum += c;
        seen++;
        ts += step;
      }
      this.history.push({
        label: ev.spec.label,
        first_seen: apiTime(new Date(ev.from)),
        last_seen: apiTime(new Date(ev.to)),
        left_at: apiTime(new Date(ev.to + this.int(4, 30) * 1000)),
        zone_first: ev.zones[0],
        zone_last: ev.zones[ev.zones.length - 1],
        times_seen: seen,
        avg_conf: seen > 0 ? Math.round((confSum / seen) * 100) / 100 : null,
      });
    }

    this.records.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
    this.history.sort((a, b) => b.first_seen.localeCompare(a.first_seen));
    this.lastEmit = end;
  }

  /** Stream new detections, at most ~once per second. */
  private emit() {
    this.ensure();
    const now = Date.now();
    if (now - this.lastEmit < 1000) return;
    this.lastEmit = now;
    const ts = apiTime(new Date(now));

    const person = OBJECT_SPECS[0];
    if (!this.active.has("person") && this.chance(0.65)) {
      this.active.set("person", { zone: this.pick(person.zones) });
    } else if (this.active.has("person") && this.chance(0.1)) {
      this.close("person", now);
    }

    const idle = OBJECT_SPECS.filter((s) => s.label !== "person" && !this.active.has(s.label));
    if (idle.length > 0 && this.chance(0.28)) {
      const spec = this.pick(idle);
      this.active.set(spec.label, { zone: this.pick(spec.zones) });
    }
    for (const spec of OBJECT_SPECS) {
      if (spec.label === "person") continue;
      if (this.active.has(spec.label) && this.chance(0.07)) this.close(spec.label, now);
    }

    for (const [label, info] of this.active) {
      const c = this.confidence(this.specOf(label));
      this.records.unshift({
        id: `sim-${this.seq++}`,
        label,
        confidence: c,
        timestamp: ts,
        zone: info.zone,
      });
      let row = this.activeRows.get(label);
      if (!row) {
        row = {
          label,
          first_seen: ts,
          last_seen: ts,
          left_at: null,
          zone_first: info.zone,
          zone_last: info.zone,
          times_seen: 1,
          avg_conf: c,
        };
        this.activeRows.set(label, row);
      } else {
        row.last_seen = ts;
        row.zone_last = info.zone;
        row.times_seen += 1;
        row.avg_conf =
          row.avg_conf == null ? c : Math.round(((row.avg_conf + c) / 2) * 100) / 100;
      }
    }

    if (this.records.length > MAX_RECORDS) {
      this.records.length = MAX_RECORDS;
    }
  }

  private close(label: string, now: number) {
    const row = this.activeRows.get(label);
    if (row) {
      row.left_at = apiTime(new Date(now));
      this.history.unshift(row);
      this.activeRows.delete(label);
    }
    this.active.delete(label);
  }

  private allAppearances(): Appearance[] {
    const rows = [...this.history, ...this.activeRows.values()];
    rows.sort((a, b) => b.first_seen.localeCompare(a.first_seen));
    return rows;
  }

  /* ── Backend API ── */

  stats(): Stats {
    this.emit();
    const dets = this.records;
    if (dets.length === 0) {
      return {
        total_detections: 0,
        unique_objects: 0,
        most_frequent: "—",
        most_frequent_count: 0,
        first_detection: null,
        last_detection: null,
      };
    }
    const counts = new Map<string, number>();
    for (const d of dets) counts.set(d.label, (counts.get(d.label) ?? 0) + 1);
    let most = "";
    let mostCount = 0;
    for (const [label, count] of counts) {
      if (count > mostCount) {
        most = label;
        mostCount = count;
      }
    }
    return {
      total_detections: dets.length,
      unique_objects: counts.size,
      most_frequent: most,
      most_frequent_count: mostCount,
      first_detection: dets[dets.length - 1]?.timestamp ?? null,
      last_detection: dets[0]?.timestamp ?? null,
    };
  }

  detections(query: DetectionQuery = {}): Detection[] {
    this.emit();
    let rows = this.records;
    if (query.label) {
      const needle = query.label.toLowerCase();
      rows = rows.filter((d) => d.label.toLowerCase().includes(needle));
    }
    if (query.since) {
      rows = rows.filter((d) => d.timestamp.localeCompare(query.since!) >= 0);
    }
    return rows.slice(0, query.limit ?? 100);
  }

  appearances(query: AppearanceQuery = {}): Appearance[] {
    this.emit();
    let rows = this.allAppearances();
    if (query.label) {
      const needle = query.label.toLowerCase();
      rows = rows.filter((a) => a.label.toLowerCase().includes(needle));
    }
    if (query.active) rows = rows.filter((a) => a.left_at === null);
    return rows.slice(0, query.limit ?? 200);
  }

  search(label: string): Detection[] {
    this.emit();
    const needle = label.toLowerCase();
    return this.records.filter((d) => d.label.toLowerCase().includes(needle)).slice(0, 120);
  }

  zones(): Zone[] {
    return this.zoneList.map((z) => ({ ...z }));
  }

  createZone(zone: Zone): void {
    const name = zone.name.trim();
    if (!name) throw new Error("Zone name is required");
    if (this.zoneList.some((z) => z.name.toLowerCase() === name.toLowerCase())) {
      throw new Error(`A zone named "${name}" already exists`);
    }
    this.zoneList.push({ ...zone, name });
  }

  deleteZone(name: string): void {
    this.zoneList = this.zoneList.filter((z) => z.name !== name);
  }

  health(): Health {
    return { status: "ok", db: "memory.db (simulated)" };
  }
}

/** Module-level singleton so data persists across route changes. */
export const simulator = new Simulator();

export const simApi: Backend = {
  health: async () => simulator.health(),
  stats: async () => simulator.stats(),
  detections: async (query) => simulator.detections(query),
  appearances: async (query) => simulator.appearances(query),
  search: async (label) => simulator.search(label),
  zones: async () => simulator.zones(),
  createZone: async (zone) => simulator.createZone(zone),
  deleteZone: async (name) => simulator.deleteZone(name),
};
