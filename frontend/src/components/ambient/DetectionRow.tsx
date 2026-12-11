import { formatTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Detection } from "@/ambient/types";

export function DetectionRow({
  d,
  className,
}: {
  d: Detection;
  className?: string;
}) {
  const conf = d.confidence;
  const percent = conf != null ? Math.round(conf * 100) : null;

  // Capitalize the first letter of the label for display
  const capitalizedLabel = d.label.charAt(0).toUpperCase() + d.label.slice(1);

  return (
    <div
      className={cn(
        "data-row",
        className,
      )}
    >
      <span className="class-dot" />
      <span className="label text-[var(--text)]">{capitalizedLabel}</span>
      <div className="confidence-bar">
        <span
          className="track"
          style={{ width: "64px", height: "4px", background: "rgba(255,255,255,0.18)" }}
        />
        <span
          className="fill"
          style={{ width: `${Math.min(100, percent ?? 0)}%`, height: "4px", background: `rgba(255,255,255,0.85)` }}
        />
      </div>
      <span className="percent tnum" style={{ whiteSpace: "nowrap" }}>
        {percent != null ? `${percent}%` : "--"}
      </span>
      <span className="time tnum" style={{ whiteSpace: "nowrap" }}>
        {formatTime(d.timestamp)}
      </span>
    </div>
  );
}
