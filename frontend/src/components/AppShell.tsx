import {
  Activity,
  Boxes,
  Download,
  MapPin,
  Search,
  ScrollText,
  Sparkles,
  Flame,
  Pencil,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router";
import { toast } from "sonner";

import { exportProjectZip } from "@/ambient/export-project";
import { btnGhost } from "@/components/ambient/neo";
import { StatusPill } from "@/components/ambient/StatusPill";
import { DemoBanner } from "@/components/ambient/DemoBanner";
import { useNow } from "@/hooks/use-poll";
import { formatClock } from "@/lib/format";
import { cn } from "@/lib/utils";
import { API_BASE, readCurrentRoom } from "@/ambient/api";
import { useBackend } from "@/ambient/use-backend";

const NAV = [
  { to: "/", label: "Find", hint: "search", icon: Search, end: true },
  { to: "/objects", label: "My objects", hint: "things", icon: Boxes, end: false },
  { to: "/live", label: "Live", hint: "now", icon: Activity, end: false },
  { to: "/catalog", label: "Catalog", hint: "objects", icon: Boxes, end: false },
  { to: "/appearances", label: "Diary", hint: "movement", icon: ScrollText, end: false },
  { to: "/zones", label: "Zones", hint: "places", icon: MapPin, end: false },
  { to: "/hotzones", label: "Where is it?", hint: "heatzones", icon: Sparkles, end: false },
  { to: "/corrections", label: "Corrections", hint: "review", icon: Pencil, end: false },
];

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

async function handleExport() {
  const result = await exportProjectZip();
  if (result.ok) {
    toast.success("Project exported", {
      description: `ambient-memory.zip downloaded — ${result.count} files.`,
    });
  } else {
    toast.error("Export failed", {
      description: result.error ?? "Unknown error. Check the console.",
    });
  }
}

function ExportButton({ className }: { className?: string }) {
  return (
    <button
      type="button"
      onClick={() => void handleExport()}
      title="Download the frontend source as ambient-memory.zip"
      className={cn(
        btnGhost,
        "flex items-center justify-center gap-2 px-3 py-2 text-[11px] font-bold uppercase tracking-[0.14em]",
        className,
      )}
    >
      <Download className="size-3.5 shrink-0" />
      Export source
    </button>
  );
}

function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <Link
      to="/"
      className="flex items-center gap-3"
      aria-label="Ambient Memory — home"
    >
      <span className="flex size-10 shrink-0 items-center justify-center border-2 border-black bg-acid text-sm font-bold text-[#161009] shadow-[3px_3px_0_0_rgba(0,0,0,0.55)]">
        AM
      </span>
      {!compact && (
        <span className="leading-none">
          <span className="block text-[15px] font-bold tracking-tight text-bone">
            AMBIENT
          </span>
          <span className="block text-[15px] font-bold tracking-tight text-signal">
            MEMORY
          </span>
          <span className="mt-1 block text-[9px] font-semibold uppercase tracking-[0.22em] text-ash">
            remember where everything is
          </span>
        </span>
      )}
    </Link>
  );
}

function CurrentRoomChip() {
  const [room, setRoom] = useState(readCurrentRoom);
  useEffect(() => {
    const id = window.setInterval(() => setRoom(readCurrentRoom), 1500);
    return () => window.clearInterval(id);
  }, []);
  return (
    <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-[0.18em]">
      <Flame className={cn("size-3", room ? "text-acid" : "text-ash/60")} />
      <NavLink
        to="/hotzones"
        className="border-2 border-black px-2 py-0.5 rounded-md transition-all hover:border-acid hover:text-acid"
      >
        {room ?? "room · not set"}
      </NavLink>
    </div>
  );
}

export function AppShell() {
  const { source } = useBackend();
  const location = useLocation();
  const now = useNow(1000);

  useEffect(() => {
    const title = TITLES[location.pathname] ?? "Ambient Memory";
    document.title = `${title} · Ambient Memory`;
  }, [location.pathname]);

  const pageTitle = TITLES[location.pathname] ?? "Ambient Memory";

  return (
    <div className="flex min-h-screen bg-ink text-bone">
      {/* Sidebar (desktop) */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 flex-col border-r-2 border-black bg-sidebar lg:flex">
        <div className="border-b-2 border-black px-5 py-5">
          <Brand />
        </div>
        <nav className="flex-1 space-y-2 px-4 py-6">
          {NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                cn(
                  "flex items-center gap-3 border-2 px-3 py-2.5 text-sm font-bold transition-all",
                  isActive
                    ? "border-black bg-signal text-[#161009] shadow-[3px_3px_0_0_rgba(0,0,0,0.55)]"
                    : "border-transparent text-bone/70 hover:border-black hover:bg-coal hover:text-bone",
                )
              }
            >
              <item.icon className="size-4 shrink-0" />
              {item.label}
              <span
                className={cn(
                  "ml-auto text-[10px] font-semibold uppercase tracking-[0.18em]",
                  location.pathname === item.to ? "opacity-60" : "opacity-40",
                )}
              >
                {item.hint}
              </span>
            </NavLink>
          ))}
        </nav>
        <footer className="space-y-3 border-t-2 border-black px-5 py-4">
          <div className="flex items-center justify-between gap-2">
            <StatusPill className="w-full justify-center" />
            <CurrentRoomChip />
          </div>
          <ExportButton className="w-full" />
          <p className="text-center font-mono text-[10px] text-ash">
            api · {API_BASE.replace(/^https?:\/\//, "")}
          </p>
        </footer>
      </aside>

      {/* Main column */}
      <div className="flex min-h-screen w-full flex-col lg:pl-64">
        <header className="sticky top-0 z-30 border-b-2 border-black bg-ink/95 backdrop-blur">
          <div className="flex items-center justify-between gap-3 px-4 py-3 lg:px-8">
            <div className="lg:hidden">
              <Brand compact />
            </div>
            <div className="hidden items-baseline gap-3 lg:flex">
              <h1 className="text-lg font-bold tracking-tight">{pageTitle}</h1>
              <span className="font-mono text-[11px] uppercase tracking-[0.18em] text-ash">
                local · private · no cloud
              </span>
            </div>
            <div className="flex items-center gap-3">
              <span className="tnum hidden font-mono text-[11px] text-ash sm:inline">
                {formatClock(new Date(now))}
              </span>
              <StatusPill className="lg:hidden" />
            </div>
          </div>
          {/* Mobile nav */}
          <nav className="flex gap-2 overflow-x-auto border-t-2 border-black px-4 py-2 lg:hidden">
            {NAV.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  cn(
                    "flex shrink-0 items-center gap-1.5 border-2 px-3 py-1.5 text-xs font-bold uppercase tracking-wide transition-all",
                    isActive
                      ? "border-black bg-signal text-[#161009]"
                      : "border-transparent text-bone/70 hover:border-black hover:bg-coal",
                  )
                }
              >
                <item.icon className="size-3.5" />
                {item.label}
              </NavLink>
            ))}
          </nav>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 lg:px-8 lg:py-8">
          <div className="mb-6"><DemoBanner /></div>
          <Outlet key={source} />
        </main>

        <footer className="border-t-2 border-black px-4 py-4 lg:px-8">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-ash">
            <span>
              Ambient Memory runs entirely on this device — nothing is uploaded.
            </span>
            <div className="flex items-center gap-3">
              <ExportButton className="lg:hidden" />
              <span className="font-mono">127.0.0.1 · localhost</span>
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
}
