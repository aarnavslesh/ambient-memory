import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export function Panel({
  title,
  icon,
  action,
  children,
  className,
  bodyClassName,
}: {
  title: string;
  icon?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section className={cn("neo-panel", className)}>
      <header className="flex items-center justify-between gap-3 border-b-2 border-black px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          {icon && <span className="shrink-0 text-signal [&_svg]:size-4">{icon}</span>}
          <h2 className="truncate text-xs font-bold uppercase tracking-[0.16em] text-bone">
            {title}
          </h2>
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </header>
      <div className={cn("p-4", bodyClassName)}>{children}</div>
    </section>
  );
}
