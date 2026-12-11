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
        {/* Header: transparent, no bar */}
        <header className="sticky top-0 z-10 flex w-full items-center justify-between gap-4 px-32 py-20 border-0 bg-transparent backdrop-blur-none">
          {/* Left: "Find" wordmark + tagline */}
          <div className="flex items-center gap-3 min-w-0">
            <Link
              to="/"
              className="text-lg font-bold leading-none text-[var(--text-accent)] hover:opacity-80 transition-opacity"
              aria-label="Ambient Memory — home"
            >
              Find
            </Link>
            <span className="text-[11px] leading-none text-[var(--text-muted)] whitespace-nowrap">
              local · private · no cloud
            </span>
          </div>

          {/* Right: room status, export, clock, start camera */}
          <div className="flex items-center gap-3 shrink-0">
            {/* Room status */}
            <span className="text-[12px] leading-none text-[var(--text)] opacity-65 whitespace-nowrap">
              Room:{" "}
              <NavLink
                to="/hotzones"
                className="hover:text-[var(--text-accent)] transition-colors"
              >
                {readCurrentRoom() ?? "not set"}
              </NavLink>
            </span>

            {/* Export source: small frosted icon-only button with tooltip */}
            <button
              type="button"
              className="flex size-8 items-center justify-center rounded-full border border-[rgba(255,255,255,0.22)] bg-[rgba(255,255,255,0.10)] text-[var(--text)] backdrop-blur-xl saturate-150 transition-colors hover:bg-[rgba(255,255,255,0.16)]"
              aria-label="Export source"
              title="Export source"
            >
              <Download className="size-4 shrink-0" />
            </button>

            {/* Clock */}
            <span className="hidden tabular-nums text-[12px] leading-none text-[var(--text-muted)] sm:inline">
              {formatClock(new Date(now))}
            </span>

            {/* Start camera pill: show on every page EXCEPT Find.
                On Live only, use the amber-ring copy (start-camera-live). */}
            {!isFindPage(location.pathname) &&
              (location.pathname === "/live" ? (
                <button
                  type="button"
                  className="start-camera-live"
                  title="Start camera"
                  onClick={() => void window.dispatchEvent(new Event("start-camera"))}
                >
                  <Power className="size-3 shrink-0" /> Start camera
                </button>
              ) : (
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
              ))}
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
              <span className="text-[12px]">api · 127.0.0.1:8000</span>
            </div>
          </div>
        </footer>

        <Dock />
      </div>
    </div>
  );
}
