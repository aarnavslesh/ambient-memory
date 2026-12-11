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

/** Pixel bounding box, in the detector's frame space (with its size). */
export interface Bbox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  frame_w: number;
  frame_h: number;
}

export interface Detection {
  id: string;
  label: string;
  confidence: number | null;
  /** UTC string, "YYYY-MM-DD HH:mm:ss". */
  timestamp: string;
  zone: string | null;
  /** Saved photo path relative to the API root, e.g. "snapshots/phone_x.jpg". */
  image_path?: string | null;
  /** Present when the backend row carried coordinates; the sim omits it. */
  box?: Bbox;
}

export interface Appearance {
  id?: string;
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
  photo_path?: string | null;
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

/** Where an object is usually seen, per (label, zone) pair. */
export interface Hotzone {
  label: string;
  zone: string;
  sightings: number;
  weighted_sightings: number;
  last_seen: string | null;
  first_seen: string | null;
  avg_conf: number | null;
  typical_box: [number, number, number, number] | null;
  zone_x: number;
  zone_y: number;
  zone_w: number;
  zone_h: number;
}

/** Active objects currently in the frame, with present zone. */
export interface ActiveObject {
  label: string;
  first_seen: string;
  last_seen: string;
  left_at: string | null;
  zone: string;
  times_seen: number;
  avg_conf: number | null;
}

/** A softly-worded 'where is this object likely to be?' prediction. */
export interface RoomHotzone {
  label: string;
  current_room: string | null;
  likely_zone: string;
  likely_room: string | null;
  likely_location: string;
  not_visible_now: boolean;
  confidence_class: "high" | "medium" | "low";
  evidence: string[];
  top_hotzone: Hotzone;
}

/** Common room vocabulary for the current-room control. */
export interface RoomsResponse {
  rooms: string[];
}

export interface SearchQuery {
  label?: string;
  zone?: string;
  /** UTC, inclusive lower bound and exclusive upper bound. */
  since?: string;
  until?: string;
  limit?: number;
}

export interface Sighting {
  id: string;
  kind: "detection" | "appearance";
  label: string;
  original_label: string;
  zone: string;
  original_zone: string;
  timestamp: string;
  confidence: number | null;
  active: boolean;
  box?: Bbox;
  corrected: boolean;
  dismissed: boolean;
}

export interface SearchResults {
  sightings: Sighting[];
  has_more: boolean;
}

export interface SightingCorrection {
  label?: string | null;
  zone?: string | null;
  dismissed?: boolean;
}

/** The data interface both the real HTTP backend and the local simulator implement. */
export interface Backend {
  health(): Promise<Health>;
  stats(): Promise<Stats>;
  detections(query?: DetectionQuery): Promise<Detection[]>;
  appearances(query?: AppearanceQuery): Promise<Appearance[]>;
  search(label: string): Promise<Detection[]>;
  find(query: SearchQuery): Promise<SearchResults>;
  correctSighting(kind: Sighting["kind"], id: string, correction: SightingCorrection): Promise<void>;
  undoCorrection(kind: Sighting["kind"], id: string): Promise<void>;
  corrections(): Promise<Sighting[]>;
  zones(): Promise<Zone[]>;
  createZone(zone: Zone): Promise<void>;
  deleteZone(name: string): Promise<void>;
  hotzones(label?: string, useAppearances?: boolean): Promise<Hotzone[]>;
  /** Newest saved photo path per label. Empty when the source has no photos. */
  latestImages(): Promise<Record<string, string>>;
  activeNow(): Promise<ActiveObject[]>;
  roomHotzone(label: string, currentRoom?: string | null, useAppearances?: boolean): Promise<RoomHotzone | null>;
  rooms(): Promise<RoomsResponse>;
}
