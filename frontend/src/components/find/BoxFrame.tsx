import { useEffect, useRef } from "react";

import type { Bbox, Zone } from "@/ambient/types";
import { CAM_H, CAM_W } from "@/lib/zones";
import { cn } from "@/lib/utils";

/** Grid cell size on the 640×480 camera canvas. */
const CELL = 80;

function toCamRect(box: Bbox): { x: number; y: number; w: number; h: number } | null {
  const fw = box.frame_w > 0 ? box.frame_w : 1280;
  const fh = box.frame_h > 0 ? box.frame_h : 720;
  const x1 = Math.min(box.x1, box.x2);
  const y1 = Math.min(box.y1, box.y2);
  const x2 = Math.max(box.x1, box.x2);
  const y2 = Math.max(box.y1, box.y2);
  const x = (x1 / fw) * CAM_W;
  const y = (y1 / fh) * CAM_H;
  const w = ((x2 - x1) / fw) * CAM_W;
  const h = ((y2 - y1) / fh) * CAM_H;
  if (w <= 0 || h <= 0) return null;
  return { x, y, w, h };
}

function draw(canvas: HTMLCanvasElement, zones: Zone[], rect: ReturnType<typeof toCamRect>, highlight: Zone | null) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  ctx.fillStyle = "#16130e";
  ctx.fillRect(0, 0, CAM_W, CAM_H);

  // Frame grid
  ctx.strokeStyle = "#2b261d";
  ctx.lineWidth = 1;
  for (let x = CELL; x < CAM_W; x += CELL) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, CAM_H);
    ctx.stroke();
  }
  for (let y = CELL; y < CAM_H; y += CELL) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(CAM_W, y);
    ctx.stroke();
  }

  // Named zones
  ctx.font = "bold 12px 'JetBrains Mono', monospace";
  for (const z of zones) {
    if (z.w <= 0 || z.h <= 0) continue;
    const isHighlight = highlight != null && z.name === highlight.name;
    if (isHighlight) {
      ctx.fillStyle = "rgba(214,255,62,0.16)";
      ctx.fillRect(z.x, z.y, z.w, z.h);
      ctx.strokeStyle = "#d6ff3e";
      ctx.lineWidth = 2;
    } else {
      ctx.strokeStyle = "#3a3226";
      ctx.lineWidth = 1;
    }
    ctx.strokeRect(z.x, z.y, z.w, z.h);
    if (z.x > 4 && z.y > 16) {
      ctx.fillStyle = isHighlight ? "#d6ff3e" : "#8b8376";
      ctx.fillText(z.name.toUpperCase(), z.x + 6, z.y + 14);
    }
  }

  // Object bbox + center pin
  if (rect) {
    ctx.fillStyle = "rgba(214,255,62,0.20)";
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
    ctx.strokeStyle = "#d6ff3e";
    ctx.lineWidth = 3;
    ctx.strokeRect(rect.x, rect.y, rect.w, rect.h);

    const cx = rect.x + rect.w / 2;
    const cy = rect.y + rect.h / 2;
    ctx.strokeStyle = "#ffb454";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx - 10, cy);
    ctx.lineTo(cx + 10, cy);
    ctx.moveTo(cx, cy - 10);
    ctx.lineTo(cx, cy + 10);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, 5, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Frame border
  ctx.strokeStyle = "#000";
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, CAM_W - 4, CAM_H - 4);
}

export interface BoxFrameProps {
  /** Named zones in camera space (from GET /zones via the backend layer). */
  zones?: Zone[];
  /** Pixel box in detector-frame space; null → zone-highlight fallback. */
  box?: Bbox | null;
  /** Zone name to highlight when there is no box (or alongside it). */
  highlightZone?: string | null;
  className?: string;
  ariaLabel?: string;
}

/** The Find flow's "photo": the camera frame with zones and the last box. */
export function BoxFrame({ zones, box, highlightZone, className, ariaLabel }: BoxFrameProps) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    let highlight = (zones ?? []).find((z) => z.name === highlightZone) ?? null;
    const grid = /^(top|middle|bottom)-(left|center|right)$/.exec(highlightZone ?? "");
    if (!highlight && grid) {
      highlight = { name: highlightZone!, x: ["left", "center", "right"].indexOf(grid[2]) * CAM_W / 3,
        y: ["top", "middle", "bottom"].indexOf(grid[1]) * CAM_H / 3, w: CAM_W / 3, h: CAM_H / 3 };
    }
    const displayedZones = highlight && !(zones ?? []).includes(highlight) ? [...(zones ?? []), highlight] : zones ?? [];
    draw(canvas, displayedZones, box ? toCamRect(box) : null, highlight);
  }, [zones, box, highlightZone]);

  return (
    <canvas
      ref={ref}
      width={CAM_W}
      height={CAM_H}
      role="img"
      aria-label={ariaLabel ?? "Camera frame with the object's last known position"}
      className={cn("h-auto w-full border-2 border-black rounded-md bg-coal", className)}
    />
  );
}

/** Small inline variant for cards/timeline rows. */
export function BoxFrameSmall({ zoneName, className }: { zoneName: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex items-center justify-center border-2 border-black bg-coal px-2 py-1 text-[10px] font-bold uppercase tracking-[0.14em] text-acid rounded-md",
        className,
      )}
    >
      {zoneName}
    </span>
  );
}
