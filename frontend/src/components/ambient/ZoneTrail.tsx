import { ArrowRight, MapPin } from "lucide-react";

import { cn } from "@/lib/utils";

const chip =
  "inline-flex items-center gap-1 whitespace-nowrap border-2 border-black bg-coal px-1.5 py-0.5 text-[11px] font-semibold text-bone/90";

export function ZoneTrail({
  from,
  to,
  className,
}: {
  from: string;
  to: string;
  className?: string;
}) {
  if (from === to) {
    return (
      <span className={cn("inline-flex items-center gap-1.5", className)}>
        <span className={chip}>
          <MapPin className="size-3 text-acid" />
          {from}
        </span>
        <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-ash">
          stayed
        </span>
      </span>
    );
  }
  return (
    <span className={cn("inline-flex flex-wrap items-center gap-1.5", className)}>
      <span className={chip}>
        <MapPin className="size-3 text-acid" />
        {from}
      </span>
      <ArrowRight className="size-3.5 shrink-0 text-signal" />
      <span className={chip}>{to}</span>
    </span>
  );
}
