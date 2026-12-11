import type {
  ActiveObject,
  Appearance,
  AppearanceQuery,
  Backend,
  Detection,
  DetectionQuery,
  Hotzone,
  Health,
  RoomHotzone,
  RoomsResponse,
  Stats,
  SearchQuery,
  SearchResults,
  Sighting,
  SightingCorrection,
  Zone,
} from "./types";

/* ────────────────────────────────────────────────────────────────────────
   SimulatedBackend — a faithful stand-in for the FastAPI detector backend.
   Used automatically when 127.0.0.1:8000 is unreachable, so the UI can be
   explored (and verified) with live-feeling data. Clearly labelled in-app.
   ──────────────────────────────────────────────────────────────────────── */

const apiTime = (d: Date): string =>
  d.toISOString().slice(0, 19).replace("T", " ");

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
  private edits = new Map<string, SightingCorrection>();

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
        id: `visit-${this.seq++}`,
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
          id: `visit-${this.seq++}`,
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

  private effectiveDetections(): Detection[] {
    return this.records.flatMap((d) => {
      const edit = this.edits.get(`detection:${d.id}`);
      return edit?.dismissed ? [] : [{ ...d, label: edit?.label ?? d.label, zone: edit?.zone ?? d.zone }];
    });
  }

  private effectiveAppearances(): Appearance[] {
    return this.allAppearances().flatMap((a) => {
      const edit = this.edits.get(`appearance:${a.id}`);
      return edit?.dismissed ? [] : [{ ...a, label: edit?.label ?? a.label,
        zone_first: edit?.zone ?? a.zone_first, zone_last: edit?.zone ?? a.zone_last }];
    });
  }

  private sightingRows(): Sighting[] {
    const rows: Sighting[] = [
      ...this.records.map((d): Sighting => ({
        id: d.id, kind: "detection", label: d.label, original_label: d.label,
        zone: d.zone ?? "somewhere", original_zone: d.zone ?? "somewhere",
        timestamp: d.timestamp, confidence: d.confidence, active: false,
        corrected: false, dismissed: false, box: d.box,
      })),
      ...this.allAppearances().map((a): Sighting => ({
        id: a.id!, kind: "appearance", label: a.label, original_label: a.label,
        zone: a.zone_last, original_zone: a.zone_last, timestamp: a.last_seen,
        confidence: a.avg_conf, active: a.left_at == null && Date.now() - new Date(a.last_seen.replace(" ", "T") + "Z").getTime() < 300_000,
        corrected: false, dismissed: false,
      })),
    ];
    return rows.map((row) => {
      const edit = this.edits.get(`${row.kind}:${row.id}`);
      return edit ? { ...row, label: edit.label ?? row.label, zone: edit.zone ?? row.zone,
        corrected: true, dismissed: !!edit.dismissed, active: row.active && !edit.dismissed,
        box: edit.zone ? undefined : row.box } : row;
    }).sort((a, b) => b.timestamp.localeCompare(a.timestamp) || a.kind.localeCompare(b.kind) || b.id.localeCompare(a.id));
  }

  find(query: SearchQuery): SearchResults {
    this.emit();
    const rows = this.sightingRows().filter((r) => !r.dismissed &&
      (!query.label || (` ${r.label.toLowerCase()}`).includes(` ${query.label.toLowerCase()}`)) &&
      (!query.zone || r.zone.toLowerCase() === query.zone.toLowerCase()) &&
      (!query.since || r.timestamp >= query.since) && (!query.until || r.timestamp < query.until));
    const limit = query.limit ?? 100;
    return { sightings: rows.slice(0, limit), has_more: rows.length > limit };
  }

  correctSighting(kind: Sighting["kind"], id: string, correction: SightingCorrection): void {
    this.ensure();
    if (!this.sightingRows().some((r) => r.kind === kind && r.id === id)) throw new Error("Sighting no longer exists");
    this.edits.set(`${kind}:${id}`, { ...correction });
  }

  undoCorrection(kind: Sighting["kind"], id: string): void {
    this.edits.delete(`${kind}:${id}`);
  }

  corrections(): Sighting[] {
    this.ensure();
    return this.sightingRows().filter((r) => r.corrected).slice(0, 500);
  }

  stats(): Stats {
    this.emit();
    const dets = this.effectiveDetections();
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
    let rows = this.effectiveDetections();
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
    let rows = this.effectiveAppearances();
    if (query.label) {
      const needle = query.label.toLowerCase();
      rows = rows.filter((a) => a.label.toLowerCase() === needle);
    }
    if (query.active) rows = rows.filter((a) => a.left_at === null);
    return rows.slice(0, query.limit ?? 200);
  }

  search(label: string): Detection[] {
    this.emit();
    const needle = label.toLowerCase();
    return this.effectiveDetections().filter((d) => d.label.toLowerCase().includes(needle)).slice(0, 120);
  }

  zones(): Zone[] {
    return this.zoneList.map((z) => ({ ...z }));
  }

  createZone(zone: Zone): void {
    const name = zone.name.trim();
    if (!name || name.length > 120) throw new Error("Zone name must contain 1–120 characters");
    if (![zone.x, zone.y, zone.w, zone.h].every(Number.isFinite) || zone.x < 0 || zone.y < 0 || zone.w <= 0 || zone.h <= 0 || zone.x + zone.w > 640 || zone.y + zone.h > 480) {
      throw new Error("Draw a rectangle within the camera grid");
    }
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

  // ── Hotzone surface (simulated: derived from the in-memory history) ──

  hotzones(_label?: string, _useAppearances = true): Hotzone[] {
    this.emit();
    // Build a quick per-(label,zone) tally from the recorded detections.
    const tally = new Map<string, { sightings: number; weight: number; first_seen: string; last_seen: string; confSum: number; confCount: number }>();
    const observations = _useAppearances
      ? this.effectiveAppearances().map((a) => ({ label: a.label, zone: a.zone_last, timestamp: a.last_seen, confidence: a.avg_conf }))
      : this.effectiveDetections();
    for (const d of observations) {
      if (_label && d.label.toLowerCase() !== _label.toLowerCase()) continue;
      const key = `${d.label}\u0000${d.zone}`;
      const entry = tally.get(key) ?? { sightings: 0, weight: 0, first_seen: d.timestamp, last_seen: d.timestamp, confSum: 0, confCount: 0 };
      entry.sightings += 1;
      entry.weight += 0.5 ** (Math.max(0, Date.now() - Date.parse(d.timestamp.replace(" ", "T") + "Z")) / (30 * 86400000));
      if (d.timestamp > entry.last_seen) entry.last_seen = d.timestamp;
      if (d.timestamp < entry.first_seen) entry.first_seen = d.timestamp;
      entry.confSum += d.confidence ?? 0;
      entry.confCount += 1;
      tally.set(key, entry);
    }
    const out: Hotzone[] = [];
    for (const [key, entry] of tally) {
      const [label, zone] = key.split("\u0000");
      const rectangle = this.zoneList.find((z) => z.name === zone);
      const [row, col] = zone.split("-");
      const gridRow = ["top", "middle", "bottom"].indexOf(row);
      const gridCol = ["left", "center", "right"].indexOf(col);
      const isGrid = gridRow >= 0 && gridCol >= 0;
      out.push({
        label,
        zone,
        sightings: entry.sightings,
        weighted_sightings: entry.weight,
        last_seen: entry.last_seen,
        first_seen: entry.first_seen,
        avg_conf: entry.confCount > 0 ? entry.confSum / entry.confCount : null,
        typical_box: null,
        zone_x: rectangle ? rectangle.x / 640 : isGrid ? gridCol / 3 : 0,
        zone_y: rectangle ? rectangle.y / 480 : isGrid ? gridRow / 3 : 0,
        zone_w: rectangle ? rectangle.w / 640 : isGrid ? 1 / 3 : 0,
        zone_h: rectangle ? rectangle.h / 480 : isGrid ? 1 / 3 : 0,
      });
    }
    out.sort((a, b) => b.weighted_sightings - a.weighted_sightings);
    return out.slice(0, 60);
  }

  activeNow(): ActiveObject[] {
    this.emit();
    const out: ActiveObject[] = [];
    for (const row of this.effectiveAppearances().filter((a) => a.left_at == null)) {
      out.push({
        label: row.label,
        first_seen: row.first_seen,
        last_seen: row.last_seen,
        left_at: row.left_at,
        zone: row.zone_last ?? row.zone_first,
        times_seen: row.times_seen,
        avg_conf: row.avg_conf,
      });
    }
    return out;
  }

  roomHotzone(label: string, _currentRoom?: string | null, _useAppearances = true): RoomHotzone | null {
    this.emit();
    const top = this.hotzones(label, _useAppearances)[0];
    if (!top) return null;
    const active = this.activeNow();
    const visibleNow = active.some((a) => a.label.toLowerCase() === label.toLowerCase());
    const weight = top.weighted_sightings;
    const confidence_class =
      weight >= 50 || top.sightings >= 50
        ? ("high" as const)
        : weight >= 10 || top.sightings >= 10
        ? ("medium" as const)
        : ("low" as const);
    return {
      label: top.label,
      current_room: _currentRoom ?? null,
      likely_zone: top.zone,
      likely_room: _currentRoom ?? null,
      likely_location: _currentRoom
        ? `probably in ${_currentRoom} · ${top.zone}`
        : `probably ${top.zone} of the frame`,
      not_visible_now: !visibleNow,
      confidence_class,
      evidence: [
        `${top.sightings}× sightings here`,
        top.avg_conf != null ? `${Math.round(top.avg_conf * 100)}% avg confidence` : null,
        top.last_seen ? `last seen ${top.last_seen}` : null,
      ].filter(Boolean) as string[],
      top_hotzone: top,
    };
  }

  rooms(): RoomsResponse {
    return { rooms: ["kitchen", "living room", "bedroom", "office", "hallway", "bathroom", "dining room", "front door", "porch", "garage", "backyard", "other"] };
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
  find: async (query) => simulator.find(query),
  correctSighting: async (kind, id, correction) => simulator.correctSighting(kind, id, correction),
  undoCorrection: async (kind, id) => simulator.undoCorrection(kind, id),
  corrections: async () => simulator.corrections(),
  zones: async () => simulator.zones(),
  createZone: async (zone) => simulator.createZone(zone),
  deleteZone: async (name) => simulator.deleteZone(name),
  hotzones: async (label, useAppearances) => simulator.hotzones(label, useAppearances),
  latestImages: async () => ({}),
  activeNow: async () => simulator.activeNow(),
  roomHotzone: async (label, currentRoom, useAppearances) => simulator.roomHotzone(label, currentRoom, useAppearances),
  rooms: async () => simulator.rooms(),
};
