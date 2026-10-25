import { Power, RefreshCw } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { useBackend } from "@/ambient/use-backend";
import { cn } from "@/lib/utils";

interface StatusPillProps {
  className?: string;
}

export function StatusPill({ className }: StatusPillProps) {
  const {
    connected,
    probing,
    detectorStatus,
    probe,
    startBackend,
  } = useBackend();
  const [starting, setStarting] = useState(false);

  const handlePress = () => {
    if (connected && detectorStatus?.is_active) {
      void probe();
      return;
    }
    setStarting(true);
    void startBackend().catch((e: Error) => toast.error("Could not start detector", { description: e.message })).finally(() => setStarting(false));
  };

  const busy = starting || probing;
  const detectorActive = !!detectorStatus?.is_active;

  return (
    <button
      type="button"
      onClick={handlePress}
      disabled={busy}
      title={
        connected
          ? detectorActive
            ? "Detector active — click to re-check health"
            : "History API connected — click to start the camera"
          : "Detector offline — click to start it on this machine"
      }
      className={cn(
        "flex shrink-0 items-center gap-2 border-2 border-black px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.14em] transition-all active:translate-y-px rounded-md",
        connected
          ? detectorActive
            ? "bg-[#13210f] text-[#a3e635] shadow-[2px_2px_0_0_rgba(0,0,0,0.55)] hover:bg-[#182b13]"
            : "bg-[#1e3a24] text-[#84cc16] shadow-[2px_2px_0_0_rgba(0,0,0,0.55)] hover:bg-[#2a452e]"
          : "bg-[#26200a] text-acid shadow-[2px_2px_0_0_rgba(0,0,0,0.55)] hover:bg-[#2e250d]",
        className,
      )}
    >
      <span className="relative flex size-2">
        {connected && (
          <span className="absolute inline-flex h-full w-full animate-pulse rounded-full bg-[#a3e635] opacity-70" />
        )}
        <span
          className={cn(
            "relative inline-flex size-2 rounded-full",
            connected
              ? detectorActive
                ? "bg-[#a3e635]"
                : "bg-coal"
              : "bg-acid",
          )}
        />
      </span>
      {busy ? "…" : connected
        ? detectorActive
          ? "LIVE"
          : "START CAMERA"
        : "DEMO · START"}
      {connected && detectorActive && (
        <span className="text-[8px] opacity-60 ml-1">ac</span>
      )}
      {!busy && !connected && <Power className="size-3" />}
      {busy && <RefreshCw className="size-3 animate-spin" />}
    </button>
  );
}
