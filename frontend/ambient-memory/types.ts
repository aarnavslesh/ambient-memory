/** Shared types for the Ambient Memory backend contract (FastAPI at 127.0.0.1:8000). */

export interface Health {
  status?: string;
  db?: string;
  [key: string]: unknown;
}

export interface Stats {
  total_detections: number;
  unique_objects: number;
  most_frequent: string;
  most_frequent_count: number;
  first_detection: string | null;
  last_detection: string | null;
}

export interface Detection {
  id: string;
  label: string;
  confidence: number | null;
  /** Local wall-clock string, "YYYY-MM-DD HH:mm:ss" */
  timestamp: string;
  zone: string | null;
}

export interface Appearance {
  label: string;
  first_seen: string;
  last_seen: string;
  left_at: string | null;
  zone_first: string;
  zone_last: string;
  times_seen: number;
  avg_conf: number | null;
}

export interface Zone {
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface DetectionQuery {
  limit?: number;
  label?: string;
  since?: string;
}

export interface AppearanceQuery {
  limit?: number;
  label?: string;
  active?: boolean;
  merged?: boolean;
}

/** The data interface both the real HTTP backend and the local simulator implement. */
export interface Backend {
  health(): Promise<Health>;
  stats(): Promise<Stats>;
  detections(query?: DetectionQuery): Promise<Detection[]>;
  appearances(query?: AppearanceQuery): Promise<Appearance[]>;
  search(label: string): Promise<Detection[]>;
  zones(): Promise<Zone[]>;
  createZone(zone: Zone): Promise<void>;
  deleteZone(name: string): Promise<void>;
}
