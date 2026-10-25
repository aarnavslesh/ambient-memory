import { useEffect, useRef } from "react";

import { cn } from "@/lib/utils";
import type { Zone } from "@/ambient/types";

const W = 640;
const H = 480;
const CELL = 80;

function drawZoneCanvas(canvas: HTMLCanvasElement, rect: Zone | null) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  ctx.fillStyle = "#16130e";
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = "#2b261d";
  ctx.lineWidth = 1;
  for (let x = 0; x <= W; x += CELL) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
    ctx.stroke();
  }
  for (let y = 0; y <= H; y += CELL) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }

  ctx.strokeStyle = "#000";
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, W - 4, H - 4);

  if (rect && rect.w > 0 && rect.h > 0) {
    ctx.fillStyle = "rgba(214,255,62,0.18)";
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
    ctx.strokeStyle = "#d6ff3e";
    ctx.lineWidth = 3;
    ctx.strokeRect(rect.x, rect.y, rect.w, rect.h);
    ctx.fillStyle = "#d6ff3e";
    ctx.font = "bold 16px 'JetBrains Mono', monospace";
    ctx.fillText(`${rect.w}×${rect.h}`, rect.x + 6, rect.y + 20);
  }
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** Static preview of a zone box on the camera grid. */
export function ZonePreview({ zone, className }: { zone: Zone; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (ref.current) drawZoneCanvas(ref.current, zone);
  }, [zone]);

  return (
    <canvas
      ref={ref}
      width={W}
      height={H}
      className={cn("h-auto w-full", className)}
      aria-hidden
    />
  );
}

/** Interactive zone picker: click-drag to draw a box in 640×480 camera space. */
export function ZoneDrawer({
  value,
  onChange,
  className,
}: {
  value: Zone | null;
  onChange: (zone: Zone) => void;
  className?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ sx: number; sy: number } | null>(null);

  useEffect(() => {
    if (ref.current) drawZoneCanvas(ref.current, value);
  }, [value]);

  const toZoneCoords = (clientX: number, clientY: number) => {
    const canvas = ref.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: clamp(Math.round(((clientX - rect.left) / rect.width) * W), 0, W),
      y: clamp(Math.round(((clientY - rect.top) / rect.height) * H), 0, H),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = toZoneCoords(e.clientX, e.clientY);
    drag.current = { sx: p.x, sy: p.y };
    onChange({ name: "", x: p.x, y: p.y, w: 1, h: 1 });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drag.current) return;
    const p = toZoneCoords(e.clientX, e.clientY);
    onChange({
      name: "",
      x: Math.min(drag.current.sx, p.x),
      y: Math.min(drag.current.sy, p.y),
      w: Math.max(1, Math.abs(p.x - drag.current.sx)),
      h: Math.max(1, Math.abs(p.y - drag.current.sy)),
    });
  };

  const handlePointerUp = () => {
    drag.current = null;
  };

  return (
    <canvas
      ref={ref}
      width={W}
      height={H}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onPointerLeave={handlePointerUp}
      className={cn(
        "h-auto w-full cursor-crosshair touch-none border-2 border-black",
        className,
      )}
      aria-label="Draw a zone box on the camera view"
    />
  );
}
