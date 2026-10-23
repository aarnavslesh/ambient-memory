import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

import { AnimatedNumber } from "./AnimatedNumber";

const ACCENTS = {
  signal: { chip: "bg-signal text-[#161009]", tick: "bg-signal" },
  acid: { chip: "bg-acid text-[#161009]", tick: "bg-acid" },
  teal: { chip: "bg-[#6ee7d9] text-[#0c1512]", tick: "bg-[#6ee7d9]" },
  bone: { chip: "bg-bone text-[#161009]", tick: "bg-bone" },
} as const;

export function StatCard({
  label,
  value,
  sub,
  icon,
  accent = "bone",
  animate = true,
  className,
}: {
  label: string;
  value: number | string;
  sub?: string;
  icon?: ReactNode;
  accent?: keyof typeof ACCENTS;
  animate?: boolean;
  className?: string;
}) {
  const tone = ACCENTS[accent];
  return (
    <div
      className={cn(
        "relative overflow-hidden border-2 border-black bg-card p-4 shadow-[4px_4px_0_0_rgba(0,0,0,0.55)] lg:p-5",
        className,
      )}
    >
      <span className={cn("absolute left-0 top-0 h-1 w-10", tone.tick)} aria-hidden />
      <div className="flex items-center justify-between gap-2">
        <p className="eyebrow">{label}</p>
        {icon && (
          <span
            className={cn(
              "flex size-7 shrink-0 items-center justify-center border-2 border-black [&_svg]:size-3.5",
              tone.chip,
            )}
          >
            {icon}
          </span>
        )}
      </div>
      <div className="tnum mt-4 text-3xl font-bold leading-none tracking-tight text-bone lg:text-4xl">
        {typeof value === "number" && animate ? <AnimatedNumber value={value} /> : value}
      </div>
      {sub && <p className="mt-2 text-xs font-medium text-ash">{sub}</p>}
    </div>
  );
}
