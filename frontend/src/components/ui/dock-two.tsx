import { motion, useReducedMotion } from "framer-motion";
import { Search, Boxes, Activity, ScrollText, MapPin, Sparkles, Pencil } from "lucide-react";
import { cn } from "@/lib/utils";

type NavItem = {
  to: string;
  label: string;
  icon: React.ElementType;
};

const NAV_ITEMS: NavItem[] = [
  { to: "/", label: "Find", icon: Search },
  { to: "/objects", label: "My objects", icon: Boxes },
  { to: "/live", label: "Live", icon: Activity },
  { to: "/catalog", label: "Catalog", icon: Boxes },
  { to: "/appearances", label: "Diary", icon: ScrollText },
  { to: "/zones", label: "Zones", icon: MapPin },
  { to: "/hotzones", label: "Where is it?", icon: Sparkles },
  { to: "/corrections", label: "Corrections", icon: Pencil },
];

function getActiveItem(pathname: string): string {
  const pathMap: Record<string, string> = {
    "/": "/",
    "/objects": "/objects",
    "/live": "/live",
    "/catalog": "/catalog",
    "/appearances": "/appearances",
    "/zones": "/zones",
    "/hotzones": "/hotzones",
    "/corrections": "/corrections",
  };
  return pathMap[pathname] || "/";
}

export function Dock() {
  const reducedMotion = useReducedMotion();
  const location = typeof window !== "undefined" ? window.location.pathname : "/";
  const active = getActiveItem(location);

  return (
    <div
      className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 w-fit"
    >
      <motion.div
        className="relative flex items-center gap-0.5 p-1.5 sm:gap-1 sm:p-2 rounded-full dock-pill glass"
        animate={reducedMotion ? false : { y: [-1.5, 1.5, -1.5] }}
        transition={{
          duration: 5,
          repeat: Infinity,
          type: "vertical",
        }}
      >
        {NAV_ITEMS.map((item) => (
          <motion.button
            key={item.to}
            className={cn(
              "relative group p-2.5 sm:p-3 rounded-full",
              "text-white/70 hover:text-white hover:bg-white/10",
              "transition-none"
            )}
            aria-label={item.label}
            aria-current={active === item.to ? "page" : undefined}
            type="button"
            onClick={() => {
              window.location.href = item.to;
            }}
            style={{
              WebkitTapHighlightColor: "transparent",
            }}
            whileHover={{ y: -2 }}
            whileTap={{ scale: 0.96 }}
            transition={{ duration: 0.2 }}
          >
            <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 dock-tooltip text-xs rounded-lg bg-rgba(18,24,36,0.85) border border-rgba(255,255,255,0.12) whitespace-nowrap pointer-events-none opacity-0 transition-opacity-150">
              {item.label}
            </span>
            <item.icon className="w-5 h-5" />
          </motion.button>
        ))}

        {/* Active highlight - glides between items */}
        {active && (
          <motion.span
            className="dock-active pointer-events-none absolute inset-0 rounded-full bg-white/10 z-10"
            layoutId="dock-active"
            animate={{ opacity: [1, 0.5, 1] }}
            transition={{ duration: 0.3 }}
          />
        )}

        {/* Lime dot - centered 2px below active icon */}
        {/* Positioned via CSS based on active state */}
      </motion.div>
    </div>
  );
}