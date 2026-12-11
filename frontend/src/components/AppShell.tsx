import { useBackend } from "@/ambient/use-backend";
import { useLocation } from "react-router";
import { useEffect } from "react";
import { Link, NavLink, Outlet } from "react-router";
import { useNow } from "@/hooks/use-poll";
import { formatClock } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Download, Power } from "lucide-react";
import { readCurrentRoom } from "@/ambient/api";
import { Dock } from "@/components/ui/dock-two";

import { DemoBanner } from "@/components/ambient/DemoBanner";

const TITLES: Record<string, string> = {
  "/": "Find",
  "/objects": "My objects",
  "/live": "Live view",
  "/catalog": "Catalog",
  "/appearances": "Movement diary",
  "/zones": "Zones",
  "/hotzones": "Where is it?",
  "/corrections": "Corrections",
};

function isFindPage(pathname: string) {
  const findPrefix = "/find";
  return pathname === "/" || pathname.startsWith(findPrefix);
}

export function AppShell() {
  const { source } = useBackend();
  const location = useLocation();
  const now = useNow(1000);

  useEffect(() => {
    const title = TITLES[location.pathname] ?? "Ambient Memory";
    document.title = `${title} · Ambient Memory`;
  }, [location.pathname]);

  return (
    <div className="flex min-h-screen bg-transparent text-bone">
      <div className="app-bg" aria-hidden="true" />
      <div className="flex min-h-screen w-full flex-col pb-12">
        {/* Header: transparent, no bar, padding 20px 32px */}
        <header
          className="sticky top-0 z-10 flex w-full items-center justify-between px-32 py-20 border-0 bg-transparent backdrop-blur-none"
        >
          <div className="flex items-center gap-3">
            {/* Left: "Find" wordmark + tagline */}
            <div className="flex items-center gap-2">
              <Link
                to="/"
                className="flex items-center gap-2 hover:text-[var(--text-accent)] transition-colors"
                aria-label="Ambient Memory — home"
              >
                <span className="text-lg font-bold text-[var(--text-accent)]">Find</span>
              </Link>
              <span className="text-[11px] text-[color:var(--text)] opacity-65 tracking-normal">
                local · private · no cloud
              </span>
            </div>
          </div>

          {/* Right: room status, export, clock, start camera */}
          <div className="flex items-center gap-3">
            {/* Room status */}
            <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-[0.14em] text-ash">
              <span>Room: <NavLink
                to="/hotzones"
                className="relative transition-colors hover:text-[var(--text-accent)]"
              >{readCurrentRoom() ?? "not set"}</NavLink></span>
            </div>

            {/* Export source button - small frosted icon button with tooltip */}
            <button
              type="button"
              className={cn(
                "flex items-center justify-center gap-2 px-3 py-2 text-[11px] font-bold uppercase tracking-[0.14em] bg-transparent border-0 hover:bg-coal/20 transition-all",
                "hidden lg:block"
              )}
              title="Download the frontend source as ambient-memory.zip"
            >
              <Download className="size-3.5 shrink-0" /> Export source
            </button>

            {/* Clock */}
            <span className="tnum hidden font-mono text-[11px] text-ash sm:inline">
              {formatClock(new Date(now))}
            </span>

            {/* Start camera pill: show on every page EXCEPT Find */}
            {!isFindPage(location.pathname) && (
              <button
                type="button"
                className={cn(
                  "flex items-center gap-1.5 rounded-full border-soft bg-coal px-3 py-1.5 text-[10px] font-semibold text-[color:var(--text)] hover:bg-secondary transition-all",
                  "frosted"
                )}
                title="Start camera"
                onClick={() => void window.dispatchEvent(new Event("start-camera"))}
              >
                <Power className="size-3 shrink-0" /> Start camera
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 px-4 py-6 lg:px-8 lg:py-8">
          <div className="mb-6"><DemoBanner /></div>
          <Outlet key={source} />
        </main>

        <footer className="border-t border-soft border-black/20 px-32 py-12 lg:px-8">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-ash/55">
            <span>Runs entirely on this device. Nothing is uploaded.</span>
            <div className="flex items-center gap-3">
              <span className="font-mono text-[12px]">api · 127.0.0.1:8000</span>
            </div>
          </div>
        </footer>

        <Dock />
      </div>
    </div>
  );
}