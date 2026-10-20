import { cn } from "@/lib/utils";

import { labelColor } from "./neo";

export function LabelChip({
  label,
  live = false,
  className,
}: {
  label: string;
  /** Show a tiny dot indicating the object is currently visible. */
  live?: boolean;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap border-2 border-black px-2 py-0.5 text-xs font-bold uppercase tracking-wide",
        labelColor(label),
        className,
      )}
    >
      {live && <span className="size-1.5 rounded-full bg-black/60" />}
      {label}
    </span>
  );
}
