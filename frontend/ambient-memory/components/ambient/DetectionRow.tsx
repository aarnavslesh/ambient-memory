import type { ReactNode } from "react";

import { formatTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Detection } from "@/ambient/types";

import { LabelChip } from "./LabelChip";

export function DetectionRow({
  d,
  highlight,
  className,
}: {
  d: Detection;
  highlight?: ReactNode;
  className?: string;
}) {
  const conf = d.confidence;

  return (
    <div
      className={cn(
        "flex items-center gap-3 border-b-2 border-black/50 px-4 py-2.5 last:border-b-0",
        className,
      )}
    >
      <LabelChip label={d.label} />
      {highlight}
      <div className="ml-auto flex shrink-0 items-center gap-3">
        {d.zone && (
          <span className="hidden max-w-[110px] truncate text-[11px] font-medium text-ash sm:inline">
            {d.zone}
          </span>
        )}
        {conf != null && (
          <span
            className="flex items-center gap-1.5"
            title={`confidence ${Math.round(conf * 100)}%`}
          >
            <span className="h-2 w-10 border border-black bg-black/50">
              <span
                className="block h-full bg-signal"
                style={{ width: `${Math.min(100, Math.round(conf * 100))}%` }}
              />
            </span>
            <span className="tnum w-6 text-right text-[11px] text-ash">
              {Math.round(conf * 100)}
            </span>
          </span>
        )}
        <span className="tnum w-[80px] shrink-0 text-right font-mono text-[11px] text-ash">
          {formatTime(d.timestamp)}
        </span>
      </div>
    </div>
  );
}
