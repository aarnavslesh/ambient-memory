import type { Zone } from "@/ambient/types";

/** Camera-space canvas the Find UI draws in (same as ZoneCanvas). */
export const CAM_W = 640;
export const CAM_H = 480;

export interface BboxInput {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  frame_w: number;
  frame_h: number;
}

function gridZone(fx: number, fy: number): string {
  const col = fx < 1 / 3 ? "left" : fx < 2 / 3 ? "center" : "right";
  const row = fy < 1 / 3 ? "top" : fy < 1 / 3 ? "middle" : "bottom";
  return `${row}-${col}`;
}

/**
 * Mirrors the backend's zone_for_box: the smallest named zone containing the
 * box center wins, else the automatic top-left…bottom-right grid name.
 * `box` is in detector-frame pixels; zones are camera-space rects.
 */
export function zoneForBox(box: BboxInput, zones: Zone[] = []): string {
  const fx = (box.x1 + box.x2) / (2 * (box.frame_w || 1280));
  const fy = (box.y1 + box.y2) / (2 * (box.frame_h || 720));

  let best: { name: string; area: number } | null = null;
  for (const z of zones) {
    const nx1 = z.x / CAM_W;
    const ny1 = z.y / CAM_H;
    const nx2 = (z.x + z.w) / CAM_W;
    const ny2 = (z.y + z.h) / CAM_H;
    if (fx >= nx1 && fx <= nx2 && fy >= ny1 && fy <= ny2) {
      const area = (nx2 - nx1) * (ny2 - ny1);
      if (!best || area < best.area) best = { name: z.name, area };
    }
  }
  return best?.name ?? gridZone(fx, fy);
}

/** Plain-language spot phrase: "on my desk", "near the couch", "top-left of the frame". */
export function locationPhrase(zone: string): string {
  const n = zone.trim().toLowerCase();
  if (!n || n === "unknown") return "somewhere in the frame";
  const isGrid = /^(top|middle|bottom)-(left|center|right)$/.test(n);
  if (isGrid) return `the ${n.replace("-", " ")} of the frame`;
  return `the ${n}`;
}

/** Warm, non-alarming phrasing for the search result. */
export function seenPhrase(zone: string, rel: string): string {
  return `Last seen ${rel} in ${locationPhrase(zone)}.`;
}
