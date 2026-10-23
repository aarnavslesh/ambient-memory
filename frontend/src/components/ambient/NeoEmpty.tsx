import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export function NeoEmpty({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-3 px-6 py-12 text-center",
        className,
      )}
    >
      {icon && (
        <div className="flex size-12 items-center justify-center border-2 border-black bg-coal text-ash shadow-[3px_3px_0_0_rgba(0,0,0,0.55)] [&_svg]:size-5">
          {icon}
        </div>
      )}
      <div>
        <p className="text-base font-bold tracking-tight text-bone">{title}</p>
        {description && (
          <p className="mx-auto mt-1.5 max-w-sm text-sm leading-relaxed text-ash">
            {description}
          </p>
        )}
      </div>
      {action}
    </div>
  );
}
