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
  Zone,
} from "./types";

/** Local detector API — FastAPI, CORS open, no auth (localhost only). */
export const API_BASE = import.meta.env.VITE_API_BASE || "http://127.0.0.1:8000";

/** Turn a stored image_path ("snapshots/x.jpg") into a URL the browser can load. */
export function imageUrl(path: string | null | undefined): string | undefined {
  if (!path) return undefined;
  if (/^https?:\/\//i.test(path)) return path;
  return `${API_BASE}/${path.replace(/^\/+/, "")}`;
}

/** Detector frame the backend stores zone coordinates against (pixels). */
const FRAME_W = 1280;
const FRAME_H = 720;
/** Camera-space canvas the UI draws zones in (see components/ambient/ZoneCanvas.tsx). */
const CAM_W = 640;
const CAM_H = 480;

/** Local-only current-room setting persisted in browser localStorage. */
export const CURRENT_ROOM_KEY = "ambient-current-room";

export function readCurrentRoom(): string | null {
  try {
    return localStorage.getItem(CURRENT_ROOM_KEY) || null;
  } catch {
    return null;
  }
}

export function writeCurrentRoom(room: string | null): void {
  try {
    if (room == null || room === "") {
      localStorage.removeItem(CURRENT_ROOM_KEY);
    } else {
      localStorage.setItem(CURRENT_ROOM_KEY, room);
    }
  } catch {
    /* localStorage may be unavailable; ignore silently */
  }
}

const asString = (v: unknown): string => (typeof v === "string" ? v : "");
const asStringOrNull = (v: unknown): string | null =>
  typeof v === "string" && v.length > 0 ? v : null;
const asNumber = (v: unknown): number | null => {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return null;
};
const asArray = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

async function fetchJson<T>(
  path: string,
  init?: RequestInit,
  timeoutMs = 8000,
): Promise<T> {
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(init?.headers ?? {}),
      },
      signal: ctrl.signal,
    });
    if (!res.ok) {
      throw new Error(`${res.status}${res.statusText ? ` ${res.statusText}` : ""} on ${path}`);
    }
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  } finally {
    window.clearTimeout(timer);
  }
}

function toQuery(params: object): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    search.set(key, String(value));
  }
  const s = search.toString();
  return s ? `?${s}` : "";
}

/* ── Normalizers — defensive: the UI should never crash on odd payloads. ── */

export function normalizeDetection(raw: unknown): Detection {
  const d = (raw ?? {}) as Record<string, unknown>;
  // Raw DB rows carry a pixel box + frame size; keep it when present so the
  // Find flow can draw the bounding box on the camera frame.
  const x1 = asNumber(d.x1);
  const y1 = asNumber(d.y1);
  const x2 = asNumber(d.x2);
  const y2 = asNumber(d.y2);
  const fw = asNumber(d.frame_width) ?? asNumber(d.frame_w) ?? 1280;
  const fh = asNumber(d.frame_height) ?? asNumber(d.frame_h) ?? 720;
  const box =
    x1 != null && y1 != null && x2 != null && y2 != null && fw > 0 && fh > 0
      ? { x1, y1, x2, y2, frame_w: fw, frame_h: fh }
      : undefined;
  return {
    id: (asNumber(d.id) != null ? String(d.id) : asString(d.id)) || asString(d.detection_id) || `${asString(d.label)}-${asString(d.timestamp)}`,
    label: asString(d.label) || asString(d.object) || asString(d.class) || "unknown",
    confidence: asNumber(d.confidence) ?? asNumber(d.score),
    timestamp: asString(d.timestamp) || asString(d.time) || asString(d.detected_at),
    zone: asStringOrNull(d.corrected_zone) ?? asStringOrNull(d.zone) ?? asStringOrNull(d.zone_name),
    image_path: asStringOrNull(d.image_path),
    box,
  };
}

export function normalizeStats(raw: unknown): Stats {
  const s = (raw ?? {}) as Record<string, unknown>;
  return {
    total_detections: asNumber(s.total_detections) ?? 0,
    unique_objects: asNumber(s.unique_objects) ?? 0,
    most_frequent: asString(s.most_frequent) || "—",
    most_frequent_count: asNumber(s.most_frequent_count) ?? 0,
    first_detection: asStringOrNull(s.first_detection),
    last_detection: asStringOrNull(s.last_detection),
  };
}

export function normalizeAppearance(raw: unknown): Appearance {
  const a = (raw ?? {}) as Record<string, unknown>;
  return {
    label: asString(a.label) || "unknown",
    first_seen: asString(a.first_seen),
    last_seen: asString(a.last_seen),
    left_at: asStringOrNull(a.left_at),
    zone_first: asString(a.zone_first) || "somewhere",
    zone_last: asString(a.zone_last) || asString(a.zone_first) || "somewhere",
    times_seen: asNumber(a.times_seen) ?? 1,
    avg_conf: asNumber(a.avg_conf),
  };
}

export function normalizeZone(raw: unknown): Zone {
  const z = (raw ?? {}) as Record<string, unknown>;
  const name = asString(z.name) || "zone";
  const photoPath = asStringOrNull(z.photo_path);
  // FastAPI /zones returns stored rows as normalized rectangles
  // {nx1, ny1, nx2, ny2} (0..1 fractions). Convert them into the UI's
  // 640×480 camera space so previews draw where the detector sees them.
  if (z.nx1 != null || z.ny1 != null || z.nx2 != null || z.ny2 != null) {
    const nx1 = asNumber(z.nx1) ?? 0;
    const ny1 = asNumber(z.ny1) ?? 0;
    const nx2 = asNumber(z.nx2) ?? nx1;
    const ny2 = asNumber(z.ny2) ?? ny1;
    return {
      name,
      x: Math.round(nx1 * CAM_W),
      y: Math.round(ny1 * CAM_H),
      w: Math.max(0, Math.round((nx2 - nx1) * CAM_W)),
      h: Math.max(0, Math.round((ny2 - ny1) * CAM_H)),
      photo_path: photoPath,
    };
  }
  // Already in camera space ({x, y, w, h}), photo-only zone (no coords), or both — pass through defensively.
  // Photo-only zones have null nx1/ny1/nx2/ny2; normalize to 0,0,0,0 so the UI renders them cleanly.
  return {
    name,
    x: asNumber(z.x) ?? 0,
    y: asNumber(z.y) ?? 0,
    w: asNumber(z.w) ?? 0,
    h: asNumber(z.h) ?? 0,
    photo_path: photoPath,
  };
}

/* ── Dev-only backend control ── */

interface StartResult {
  started: string[];
  already_running: string[];
  failed: string[];
  note?: string;
}

/**
 * Ask the local dev server (POST /api/start) to launch the detector stack.
 * The browser cannot spawn processes; this only exists while `npm run dev`
 * serves the app, and the endpoint is bound to the dev server's interface.
 */
export async function startBackendServices(): Promise<StartResult> {
  const res = await fetch("/api/start", { method: "POST" });
  if (!res.ok) {
    throw new Error(`${res.status} starting backend services`);
  }
  if (!res.headers.get("content-type")?.includes("application/json")) {
    throw new Error("Start services from the project terminal; this control requires the development server.");
  }
  return (await res.json()) as StartResult;
}

export async function fetchDetectorStatus(): Promise<{ is_active: boolean; fps: number; objects: number; labels: string[] }> {
  return fetchJson("/detector-status", undefined, 5000);
}

/* ── Live HTTP backend ── */

export const liveApi: Backend = {
  // Generous health timeout: under SQLite write pressure the API can stall a
  // moment; a too-tight timeout makes the UI flap between live and sim data.
  health: () => fetchJson<Health>("/health", undefined, 8000),

  stats: async () => normalizeStats(await fetchJson<unknown>("/stats")),

  detections: async (query: DetectionQuery = {}) =>
    fetchJson<unknown>(`/detections${toQuery(query)}`).then((rows) =>
      asArray(rows).map(normalizeDetection),
    ),

  appearances: async (query: AppearanceQuery = {}) =>
    fetchJson<unknown>(`/appearances${toQuery(query)}`).then((rows) =>
      asArray(rows).map(normalizeAppearance),
    ),

  search: async (label: string) =>
    fetchJson<unknown>(`/search${toQuery({ label })}`).then((rows) =>
      asArray(rows).map(normalizeDetection),
    ),

  find: async (query: SearchQuery) => {
    const result = await fetchJson<SearchResults>(`/find${toQuery(query)}`);
    return { ...result, sightings: result.sightings.map(normalizeSighting) };
  },

  correctSighting: (kind, id, correction) => fetchJson<void>(`/corrections/${kind}/${encodeURIComponent(id)}`, {
    method: "PUT", body: JSON.stringify(correction),
  }),

  undoCorrection: (kind, id) => fetchJson<void>(`/corrections/${kind}/${encodeURIComponent(id)}`, { method: "DELETE" }),

  corrections: async () => {
    const result = await fetchJson<SearchResults>("/corrections");
    return result.sightings.map(normalizeSighting);
  },

  zones: async () =>
    fetchJson<unknown>("/zones").then((rows) => asArray(rows).map(normalizeZone)),

  createZone: async (zone: Zone) => {
    // The UI draws in 640×480 camera space; the API takes pixels in the
    // detector's 1280×720 frame (the backend normalizes before storing).
    const payload = {
      name: zone.name,
      x1: Math.round((zone.x / CAM_W) * FRAME_W),
      y1: Math.round((zone.y / CAM_H) * FRAME_H),
      x2: Math.round(((zone.x + zone.w) / CAM_W) * FRAME_W),
      y2: Math.round(((zone.y + zone.h) / CAM_H) * FRAME_H),
    };
    await fetchJson<unknown>("/zones", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  deleteZone: async (name: string) => {
    await fetchJson<unknown>(`/zones/${encodeURIComponent(name)}`, {
      method: "DELETE",
    });
  },

  hotzones: async (label?: string, useAppearances = true) =>
    fetchJson<unknown>(`/hotzones${toQuery({ label, use_appearances: useAppearances })}`).then(
      (rows) => asArray(rows).map(normalizeHotzone),
    ),

  latestImages: async () =>
    fetchJson<unknown>("/latest-images").then((raw) => {
      const m = (raw ?? {}) as Record<string, unknown>;
      const out: Record<string, string> = {};
      for (const [label, path] of Object.entries(m)) {
        if (typeof path === "string" && path) out[label] = path;
      }
      return out;
    }),

  activeNow: async () =>
    fetchJson<unknown>("/active-now").then((rows) => asArray(rows).map(normalizeActiveObject)),

  roomHotzone: async (
    label: string,
    currentRoom?: string | null,
    useAppearances = true,
  ) =>
    fetchJson<unknown>(`/room-hotzone${toQuery({ label, current_room: currentRoom, use_appearances: useAppearances })}`).then(
      (row) => (row && typeof row === "object" ? normalizeRoomHotzone(row) : null),
    ),

  rooms: async () => fetchJson<RoomsResponse>("/rooms"),
};

/* ── Hotzone normalizers ── */

function normalizeSighting(row: Sighting): Sighting {
  return { ...row, id: String(row.id), box: row.box ?? undefined };
}

function normalizeHotzone(raw: unknown): Hotzone {
  const r = (raw ?? {}) as Record<string, unknown>;
  const box = r["typical_box"];
  let typical_box: [number, number, number, number] | null = null;
  if (Array.isArray(box) && box.length === 4) {
    typical_box = [
      asNumber(box[0]) ?? 0,
      asNumber(box[1]) ?? 0,
      asNumber(box[2]) ?? 0,
      asNumber(box[3]) ?? 0,
    ] as [number, number, number, number];
  }
  return {
    label: asString(r.label) || "unknown",
    zone: asString(r.zone) || "somewhere",
    sightings: asNumber(r.sightings) ?? 0,
    weighted_sightings: asNumber(r.weighted_sightings) ?? 0,
    last_seen: asStringOrNull(r.last_seen),
    first_seen: asStringOrNull(r.first_seen),
    avg_conf: asNumber(r.avg_conf),
    typical_box,
    zone_x: asNumber(r.zone_x) ?? 0,
    zone_y: asNumber(r.zone_y) ?? 0,
    zone_w: asNumber(r.zone_w) ?? 0,
    zone_h: asNumber(r.zone_h) ?? 0,
  };
}

function normalizeActiveObject(raw: unknown): ActiveObject {
  const r = (raw ?? {}) as Record<string, unknown>;
  return {
    label: asString(r.label) || "unknown",
    first_seen: asString(r.first_seen),
    last_seen: asString(r.last_seen),
    left_at: asStringOrNull(r.left_at),
    zone: asString(r.zone) || "somewhere",
    times_seen: asNumber(r.times_seen) ?? 0,
    avg_conf: asNumber(r.avg_conf),
  };
}

function normalizeRoomHotzone(raw: unknown): RoomHotzone | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  if (!r || !r.label) return null;
  const top = r.top_hotzone;
  return {
    label: asString(r.label) || "unknown",
    current_room: asStringOrNull(r.current_room),
    likely_zone: asString(r.likely_zone) || "somewhere",
    likely_room: asStringOrNull(r.likely_room),
    likely_location: asString(r.likely_location) || "unknown",
    not_visible_now: r.not_visible_now === true,
    confidence_class: (r.confidence_class === "high" || r.confidence_class === "medium" || r.confidence_class === "low"
      ? r.confidence_class
      : "low") as "high" | "medium" | "low",
    evidence: asArray(r.evidence).map(asString).filter(Boolean),
    top_hotzone: top
      ? normalizeHotzone(top)
      : normalizeHotzone({
          label: asString(r.label) || "unknown",
          zone: asString(r.likely_zone) || "somewhere",
          sightings: 0,
          weighted_sightings: 0,
          last_seen: null,
          first_seen: null,
          avg_conf: null,
          typical_box: null,
          zone_x: 0,
          zone_y: 0,
          zone_w: 0,
          zone_h: 0,
        }),
  };
}

