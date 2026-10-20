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

/** Local detector API — FastAPI, CORS open, no auth (localhost only). */
export const API_BASE = "http://127.0.0.1:8000";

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
  timeoutMs = 4000,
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
  return {
    id: asString(d.id) || asString(d.detection_id) || `${asString(d.label)}-${asString(d.timestamp)}`,
    label: asString(d.label) || asString(d.object) || asString(d.class) || "unknown",
    confidence: asNumber(d.confidence) ?? asNumber(d.score),
    timestamp: asString(d.timestamp) || asString(d.time) || asString(d.detected_at),
    zone: asStringOrNull(d.zone) ?? asStringOrNull(d.zone_name),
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
  return {
    name: asString(z.name) || "zone",
    x: asNumber(z.x) ?? 0,
    y: asNumber(z.y) ?? 0,
    w: asNumber(z.w) ?? 0,
    h: asNumber(z.h) ?? 0,
  };
}

/* ── Live HTTP backend ── */

export const liveApi: Backend = {
  health: () => fetchJson<Health>("/health"),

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

  zones: async () =>
    fetchJson<unknown>("/zones").then((rows) => asArray(rows).map(normalizeZone)),

  createZone: async (zone: Zone) => {
    await fetchJson<unknown>("/zones", {
      method: "POST",
      body: JSON.stringify(zone),
    });
  },

  deleteZone: async (name: string) => {
    await fetchJson<unknown>(`/zones/${encodeURIComponent(name)}`, {
      method: "DELETE",
    });
  },
};
